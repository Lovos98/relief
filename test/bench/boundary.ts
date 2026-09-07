import { MessageChannel, Worker } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { zipStls, type ZipEntry } from '../../src/core/export/zip'
import { prepare } from '../../src/core/relief'
import { cropPrepared, tileSuffix } from '../../src/core/tiling'
import type { ColumnGeometry, Raster } from '../../src/core/types'
import { hills, type Size } from './fixtures'
import { measureAsync, summarise, type Stat } from './measure'
import type { Job, Reply, Untagged } from './worker-body'

const WORKER = fileURLToPath(new URL('./run.mjs', import.meta.url))

// ── Variant 5: what the worker boundary costs in each direction ─────────────────────────────────

export type Direction = { name: string; bytes: number; serialiseMs: Stat; deliverMs: Stat }

/** One `postMessage` over a real `MessageChannel`: the synchronous serialise, then the delivery. */
function hop(port: MessageChannel, payload: unknown, transfer: readonly ArrayBuffer[] | undefined): Promise<{ serialise: number; deliver: number }> {
  let t0 = 0, serialise = 0
  return new Promise((resolve) => {
    port.port2.once('message', () => resolve({ serialise, deliver: performance.now() - t0 }))
    t0 = performance.now()
    if (transfer) port.port1.postMessage(payload, transfer as ArrayBuffer[])
    else port.port1.postMessage(payload)
    serialise = performance.now() - t0
  })
}

async function direction(name: string, make: () => { payload: unknown; transfer?: ArrayBuffer[]; bytes: number }, runs: number, warmup: number): Promise<Direction> {
  const ser: number[] = [], del: number[] = []
  let bytes = 0
  for (let i = 0; i < runs + warmup; i++) {
    const ch = new MessageChannel()
    const { payload, transfer, bytes: b } = make()
    bytes = b
    const r = await hop(ch, payload, transfer)
    ch.port1.close(); ch.port2.close()
    if (i >= warmup) { ser.push(r.serialise); del.push(r.deliver) }
  }
  return { name, bytes, serialiseMs: summarise(name, ser, 0), deliverMs: summarise(name, del, 0) }
}

/** Request = the raster the store keeps; reply = the four geometry buffers the scene uploads. */
export async function benchBoundary(size: Size, geometry: ColumnGeometry, contours: Float32Array, runs: number, warmup: number): Promise<Direction[]> {
  const raster = hills(size.gridN)
  const params = size.params
  const requestBytes = raster.data.byteLength
  const replyBytes = geometry.positions.byteLength + geometry.indices.byteLength + geometry.uvs.byteLength + contours.byteLength
  const copy = <T extends Float32Array | Uint32Array>(a: T): T => a.slice() as T

  return [
    await direction('request clone (as shipped)', () => ({
      payload: { type: 'build', id: 1, raster: { data: raster.data, width: raster.width, height: raster.height }, params },
      bytes: requestBytes,
    }), runs, warmup),
    await direction('request transfer', () => {
      const data = copy(raster.data)
      return {
        payload: { type: 'build', id: 1, raster: { data, width: raster.width, height: raster.height }, params },
        transfer: [data.buffer as ArrayBuffer], bytes: requestBytes,
      }
    }, runs, warmup),
    await direction('reply clone', () => ({
      payload: { type: 'built', id: 1, geometry: { positions: geometry.positions, indices: geometry.indices, uvs: geometry.uvs, contours } },
      bytes: replyBytes,
    }), runs, warmup),
    await direction('reply transfer (as shipped)', () => {
      const p = copy(geometry.positions), i = copy(geometry.indices), u = copy(geometry.uvs), c = copy(contours)
      return {
        payload: { type: 'built', id: 1, geometry: { positions: p, indices: i, uvs: u, contours: c } },
        transfer: [p.buffer, i.buffer, u.buffer, c.buffer] as ArrayBuffer[], bytes: replyBytes,
      }
    }, runs, warmup),
  ]
}

// ── A pool of real module workers ───────────────────────────────────────────────────────────────

export class Pool {
  private readonly workers: Worker[] = []
  private tag = 0
  private constructor(readonly size: number) {}

  static async open(size: number): Promise<Pool> {
    const pool = new Pool(size)
    await Promise.all(Array.from({ length: size }, async () => {
      const w = new Worker(WORKER)
      await new Promise<void>((resolve, reject) => {
        w.once('message', (m: { ready?: boolean }) => (m.ready ? resolve() : reject(new Error('worker did not report ready'))))
        w.once('error', reject)
      })
      pool.workers.push(w)
    }))
    return pool
  }

  /** Round-robin, one job in flight per worker — the shape a real pool would have. */
  async run(jobs: Untagged<Job>[], transfers: (ArrayBuffer[] | undefined)[] = []): Promise<Reply[]> {
    const replies: Reply[] = new Array<Reply>(jobs.length)
    let next = 0
    await Promise.all(this.workers.slice(0, Math.min(this.size, jobs.length)).map(async (w) => {
      for (;;) {
        const i = next++
        if (i >= jobs.length) return
        replies[i] = await this.one(w, jobs[i]!, transfers[i])
      }
    }))
    return replies
  }

  one(w: Worker, job: Untagged<Job>, transfer?: ArrayBuffer[]): Promise<Reply> {
    const tag = ++this.tag
    return new Promise<Reply>((resolve) => {
      const onMessage = (r: Reply) => { if (r.tag !== tag) return; w.off('message', onMessage); resolve(r) }
      w.on('message', onMessage)
      if (transfer) w.postMessage({ ...job, tag } as Job, transfer)
      else w.postMessage({ ...job, tag } as Job)
    })
  }

  get first() { return this.workers[0]! }
  async close() { await Promise.all(this.workers.map((w) => w.terminate())) }
}

// ── Variant 4: coalescing a held stepper ────────────────────────────────────────────────────────

export type StepperRun = { builds: number; totalMs: number; latencyMs: number; bytes: number }

/**
 * `steps` distinct parameter values arriving `intervalMs` apart, served by one real worker.
 * `coalesce` keeps at most one request pending instead of queueing every value (terrain.ts:157-172).
 * The number that matters is `latencyMs`: from the last input to the geometry that answers it.
 */
export async function stepperRun(pool: Pool, size: Size, coalesce: boolean, steps: number, intervalMs: number): Promise<StepperRun> {
  const raster = hills(size.gridN)
  const prep = prepare(raster, size.params)
  const w = pool.first
  const start = performance.now()
  let builds = 0, bytes = 0, lastInput = start, outstanding = 0
  let pending: number | null = null
  /** The queue draining mid-stream is not the end of the run: only the last input closes it. */
  let inputsDone = false
  let idle!: () => void
  const settled = new Promise<void>((r) => { idle = r })
  const maybeIdle = () => { if (inputsDone && outstanding === 0 && pending === null) idle() }

  const dispatch = (value: number) => {
    builds++
    outstanding++
    void pool.one(w, { kind: 'buildPrepared', prep, params: { ...size.params, plateMM: 5 + value * 1e-6 }, fan: false })
      .then((r) => {
        if (r.kind === 'built') bytes += r.positions.byteLength + r.indices.byteLength + r.uvs.byteLength + r.contours.byteLength
        outstanding--
        if (pending !== null) { const v = pending; pending = null; dispatch(v) }
        else maybeIdle()
      })
  }

  for (let s = 0; s < steps; s++) {
    if (s > 0) await new Promise((r) => setTimeout(r, intervalMs))
    lastInput = performance.now()
    if (!coalesce || outstanding === 0) dispatch(s)
    else pending = s
  }
  inputsDone = true
  maybeIdle()
  await settled
  return { builds, totalMs: performance.now() - start, latencyMs: performance.now() - lastInput, bytes }
}

// ── Does splitting the build across workers help? ────────────────────────────────────────────────

export type SplitResult = { workers: number; stat: Stat; mergeMs: number; triangles: number }

/** Concatenating k band geometries into the one BufferGeometry the scene uploads. */
function merge(parts: { positions: Float32Array; indices: Uint32Array; uvs: Float32Array }[]) {
  const nv = parts.reduce((a, p) => a + p.positions.length, 0)
  const ni = parts.reduce((a, p) => a + p.indices.length, 0)
  const positions = new Float32Array(nv)
  const uvs = new Float32Array((nv / 3) * 2)
  const indices = new Uint32Array(ni)
  let vo = 0, uo = 0, io = 0, base = 0
  for (const p of parts) {
    positions.set(p.positions, vo)
    uvs.set(p.uvs, uo)
    for (let i = 0; i < p.indices.length; i++) indices[io + i] = p.indices[i]! + base
    base += p.positions.length / 3
    vo += p.positions.length; uo += p.uvs.length; io += p.indices.length
  }
  return { positions, indices, uvs }
}

/** Horizontal bands of one shared `Prepared`. Not geometrically equal to one build — see the report. */
export async function benchBuildSplit(size: Size, k: number, runs: number, warmup: number): Promise<SplitResult> {
  const raster: Raster = hills(size.gridN)
  const prep = prepare(raster, size.params)
  const pool = await Pool.open(k)
  const rows = Math.floor(prep.raster.height / k)
  const bands = Array.from({ length: k }, (_, b) => {
    const h = b === k - 1 ? prep.raster.height - rows * b : rows
    const from = rows * b * prep.raster.width
    const n = h * prep.raster.width
    return {
      raster: { data: prep.raster.data.slice(from, from + n), width: prep.raster.width, height: h },
      plateaus: prep.plateaus.slice(from, from + n),
      hMin: prep.hMin, hMax: prep.hMax, plateauCount: prep.plateauCount,
    }
  })
  let mergeMs = 0, triangles = 0
  const { stat } = await measureAsync(`split-${k}`, async () => {
    const replies = await pool.run(bands.map((prepBand) => ({ kind: 'buildPrepared' as const, prep: prepBand, params: size.params, fan: false })))
    const parts = replies.map((r) => { if (r.kind !== 'built') throw new Error('bad reply'); return r })
    const t0 = performance.now()
    const m = merge(parts)
    mergeMs = performance.now() - t0
    triangles = m.indices.length / 3
    return m
  }, runs, warmup)
  await pool.close()
  return { workers: k, stat, mergeMs, triangles }
}

/** The export path already splits into independent tiles, so this split is geometrically exact. */
export async function benchExportSplit(size: Size, k: number, runs: number, warmup: number): Promise<SplitResult> {
  const raster = hills(size.gridN)
  const prep = prepare(raster, size.params)
  const total = size.plan.cols * size.plan.rows
  const tiles: { prep: typeof prep; name: string }[] = []
  for (let row = 0; row < size.plan.rows; row++) {
    for (let col = 0; col < size.plan.cols; col++) {
      const suffix = tileSuffix(size.plan, { col, row })
      tiles.push({ prep: total === 1 ? prep : cropPrepared(prep, size.plan, { col, row }), name: suffix ? `bench-${suffix}` : 'bench' })
    }
  }
  const pool = await Pool.open(k)
  let mergeMs = 0
  const { stat } = await measureAsync(`export-split-${k}`, async () => {
    const replies = await pool.run(tiles.map((t) => ({ kind: 'stlTile' as const, prep: t.prep, params: size.params, name: t.name, fan: false })))
    const entries: ZipEntry[] = replies.map((r) => { if (r.kind !== 'stl') throw new Error('bad reply'); return { name: `${r.name}.stl`, data: r.data } })
    const t0 = performance.now()
    const file = total === 1 ? entries[0]!.data : zipStls(entries)
    mergeMs = performance.now() - t0
    return file
  }, runs, warmup)
  await pool.close()
  return { workers: k, stat, mergeMs, triangles: 0 }
}
