import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isClosed, parseStl } from '../../test/stl-utils'
import { DEFAULTS } from '../core/settings'
import type { Raster } from '../core/types'
import { handle, type WorkerMessage, type WorkerRequest, type WorkerResponse } from '../worker/handle'
import { useSettings } from './settings'
import { useTerrain } from './terrain'
import { parseSettings } from './url'

/**
 * `rebuild()` and `exportFile()` against the real `handle()`, reached through a `Worker` stub —
 * the platform global node does not have. `worker-client.ts` builds its worker on the first `ask`
 * precisely so this is possible; nothing of ours is doubled, and the geometry that comes back is
 * the geometry the worker would really compute.
 *
 * Replies are held until `flush()`, because when `building` goes false and how `exporting` moves
 * are the parts of these actions that only exist between dispatch and reply.
 */
class StubWorker {
  static current: StubWorker | null = null
  /** Constructions during the current test. `current` cannot be nulled in `beforeEach` — the
   *  client caches its worker for the whole file, so the constructor would never run again. */
  static made = 0
  onmessage: ((e: { data: WorkerMessage }) => void) | null = null
  onerror: ((e: { message: string }) => void) | null = null
  onmessageerror: (() => void) | null = null
  readonly sent: WorkerRequest[] = []
  terminated = false
  private readonly queued: WorkerRequest[] = []
  /** Set to make the next post throw this value — the only way a rejection reaches `ask`'s caller
   *  as something other than an `Error`, since `failAll` always constructs one. */
  throwOnPost: unknown = null
  constructor() { StubWorker.made += 1; StubWorker.current = this }
  postMessage(req: WorkerRequest) {
    if (this.throwOnPost !== null) { const thrown = this.throwOnPost; this.throwOnPost = null; throw thrown }
    this.sent.push(req); this.queued.push(req)
  }

  /** Runs the real `handle()` for the oldest pending request, progress messages and all. */
  flush(): WorkerResponse {
    const req = this.queued.shift()!
    const res = handle(req, (done, total) => this.deliver({ type: 'progress', id: req.id, done, total }))
    this.deliver(res)
    return res
  }
  deliver(msg: WorkerMessage) { this.onmessage!({ data: msg }) }
  /** A worker-level failure kills everything in flight: nothing still queued will ever be answered. */
  fail(message: string) { this.queued.length = 0; this.onerror!({ message }) }
  terminate() { this.terminated = true }
  /** One worker serves the whole file — `worker-client` caches it — so each test starts from an
   *  empty log and empty queue and its request counts are its own. */
  reset() { this.sent.length = 0; this.queued.length = 0; this.throwOnPost = null }
}

/** The reply travels through a promise, so the store has not moved yet when `flush()` returns. */
const settle = () => new Promise((r) => setImmediate(r))

const w = () => StubWorker.current ?? expect.fail('no worker was constructed')

/** 4 × 4 ramp rising east and north: 0…150 m in steps of 10, so stepM 10 gives 16 plateaus. */
function ramp(): Raster {
  const r: Raster = { data: new Float32Array(16), width: 4, height: 4 }
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) r.data[y * 4 + x] = 10 * x + 40 * (3 - y)
  return r
}

function readyWith(raster: Raster) {
  useTerrain.setState({
    terrain: { status: 'ready', mosaic: { data: new Float32Array(0), width: 0, height: 0, x0: 0, y0: 0, z: 12 }, raster, hMin: 0, hMax: 150, tileCount: 1, bytes: 0, missing: 0, partial: false },
    geometry: null, building: false, buildError: null, exporting: null,
  })
  return raster
}

beforeAll(() => vi.stubGlobal('Worker', StubWorker))
afterAll(() => vi.unstubAllGlobals())

beforeEach(() => {
  /** smoothSigma 0 so the plateau count is the raster's own, not the blur's. */
  useSettings.setState({ ...parseSettings(''), relief: { ...DEFAULTS.relief, smoothSigma: 0 } })
  StubWorker.made = 0
  StubWorker.current?.reset()
})

describe('useTerrain.rebuild', () => {
  it('[§3.6] sends the current raster with the real print cell and keeps the geometry that comes back', async () => {
    const raster = readyWith(ramp())
    useTerrain.getState().rebuild()

    expect(useTerrain.getState().building).toBe(true)
    expect(useTerrain.getState().geometry).toBeNull()
    const req = w().sent.at(-1)!
    expect(req.type).toBe('build')
    /** The raster goes by identity — the store keeps it for the next rebuild. */
    expect(req.raster).toBe(raster)
    /** cellMM is footprint / gridN = 297 / 594, so the model comes out exactly footprintMM wide. */
    expect(req.params).toEqual({ stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 0, cellMM: 0.5 })

    w().flush()
    await settle()
    expect(useTerrain.getState().geometry?.plateauCount).toBe(16)
    expect(useTerrain.getState().buildError).toBeNull()
    expect(useTerrain.getState().building).toBe(false)
  })

  /** A footprint change flushes the resample and the rebuild effect in the same pass, and
   *  StrictMode doubles every effect on top of that: without the guard the same build runs twice. */
  it('does not rebuild the same raster with the same settings twice', async () => {
    readyWith(ramp())
    useTerrain.getState().rebuild()
    w().flush()
    await settle()
    const first = useTerrain.getState().geometry

    useTerrain.getState().rebuild()
    expect(w().sent).toHaveLength(1)
    expect(useTerrain.getState().geometry).toBe(first)
    expect(useTerrain.getState().building).toBe(false)
  })

  /** The other half of the guard: a dedupe that never lets anything through is also a dedupe. */
  it('rebuilds when a setting changes', async () => {
    readyWith(ramp())
    useTerrain.getState().rebuild()
    w().flush()
    await settle()
    const first = useTerrain.getState().geometry!

    useSettings.getState().set({ relief: { stepM: 20 } })
    useTerrain.getState().rebuild()
    w().flush()
    await settle()
    const second = useTerrain.getState().geometry!
    expect(second).not.toBe(first)
    /** Twice the step over the same 150 m range is half the plateaus, near enough. */
    expect(second.plateauCount).toBeLessThan(first.plateauCount)
  })

  it('does nothing before there is a terrain to build from', () => {
    useTerrain.setState({ terrain: { status: 'idle' }, geometry: null, building: false })
    useTerrain.getState().rebuild()
    /** Asserted without `w()`, which needs a worker to exist: run alone this test builds none, and
     *  a test that only passes after an earlier one has warmed a static reads as a flake later. */
    expect(StubWorker.made).toBe(0)
    expect(StubWorker.current?.sent ?? []).toHaveLength(0)
    expect(useTerrain.getState().geometry).toBeNull()
    expect(useTerrain.getState().building).toBe(false)
  })

  /** Discarding the terrain on a build failure would strand the raster and disable rebuild and
   *  export for good; clearing the dedupe key is what lets the user try the same thing again. */
  it('reports a failed build beside the still-usable terrain, and lets the same inputs be retried', async () => {
    const raster = readyWith(ramp())
    useTerrain.getState().rebuild()
    const failed = w()
    failed.fail('the relief worker failed')
    await settle()

    expect(useTerrain.getState().building).toBe(false)
    expect(useTerrain.getState().buildError).toBe('the relief worker failed')
    expect(useTerrain.getState().geometry).toBeNull()
    const t = useTerrain.getState().terrain
    expect(t.status).toBe('ready')
    if (t.status === 'ready') expect(t.raster).toBe(raster)

    useTerrain.getState().rebuild()
    /** The failed worker was retired, so the retry goes to a fresh one carrying only this build. */
    expect(failed.terminated).toBe(true)
    expect(w()).not.toBe(failed)
    expect(w().sent).toHaveLength(1)
    w().flush()
    await settle()
    expect(useTerrain.getState().geometry?.plateauCount).toBe(16)
    expect(useTerrain.getState().buildError).toBeNull()
  })

  /** `finally` is the only place `building` goes false, and that is the reason: a reply of the
   *  wrong type is dropped, and dropping it must not leave the canvas dimmed for good. */
  it('does not leave the build button stuck on a reply that is not a build', async () => {
    readyWith(ramp())
    useTerrain.getState().rebuild()
    const id = w().sent.at(-1)!.id
    w().deliver({ type: 'exported', id, file: new ArrayBuffer(8), filename: 'wrong.stl' })
    await settle()

    expect(useTerrain.getState().building).toBe(false)
    expect(useTerrain.getState().geometry).toBeNull()
    expect(useTerrain.getState().buildError).toBeNull()
  })

  /** The panel prints `buildError` verbatim. A rejection that is not an `Error` has no `.message`,
   *  and reading one off it would put "undefined" under the canvas instead of the reason. */
  it('reports a non-Error failure as its own text and still clears building', async () => {
    readyWith(ramp())
    w().throwOnPost = 'worker refused the request'
    useTerrain.getState().rebuild()
    await settle()

    expect(useTerrain.getState().buildError).toBe('worker refused the request')
    expect(useTerrain.getState().building).toBe(false)
    const t = useTerrain.getState().terrain
    expect(t.status).toBe('ready')
  })

  /** Builds queue in the worker's FIFO, so `building` has to follow the last one home — not the
   *  first, which would un-dim the canvas while a newer relief is still coming. */
  it('stays busy until the last of two builds lands', async () => {
    readyWith(ramp())
    useTerrain.getState().rebuild()
    useSettings.getState().set({ relief: { stepM: 30 } })
    useTerrain.getState().rebuild()
    expect(useTerrain.getState().building).toBe(true)

    w().flush()
    await settle()
    expect(useTerrain.getState().building).toBe(true)
    w().flush()
    await settle()
    expect(useTerrain.getState().building).toBe(false)
  })
})

describe('[§5 UC9] useTerrain.exportFile', () => {
  it('refuses to export before there is a terrain', async () => {
    useTerrain.setState({ terrain: { status: 'idle' }, exporting: null })
    await expect(useTerrain.getState().exportFile('leuven')).rejects.toThrow('No terrain loaded')
    expect(useTerrain.getState().exporting).toBeNull()
  })

  it('exports the 2 × 2 plan as a zip and mirrors the worker progress into the store', async () => {
    readyWith(ramp())
    const seen: (string | null)[] = []
    const stop = useTerrain.subscribe((s) => seen.push(s.exporting && `${s.exporting.done}/${s.exporting.total}`))

    const p = useTerrain.getState().exportFile('leuven')
    /** The default A3-on-an-X1 print is a 2 × 2 plan, so the bar starts at 0 of 4 before the
     *  worker has said anything. */
    expect(useTerrain.getState().exporting).toEqual({ done: 0, total: 4 })
    const res = w().flush()
    const { blob, filename } = await p
    stop()

    expect(filename).toBe('leuven.zip')
    expect(blob.type).toBe('application/zip')
    if (res.type !== 'exported') throw new Error(res.type)
    expect(blob.size).toBe(res.file.byteLength)
    expect(seen).toEqual(['0/4', '1/4', '2/4', '3/4', '4/4', null])
    expect(useTerrain.getState().exporting).toBeNull()
  })

  it('exports a one-tile plan as a single closed .stl', async () => {
    readyWith(ramp())
    /** 200 mm fits the X1 bed whole, so the plan is 1 × 1 and there is nothing to zip. */
    useSettings.getState().set({ print: { footprintMM: 200 } })

    const p = useTerrain.getState().exportFile('leuven')
    expect(useTerrain.getState().exporting).toEqual({ done: 0, total: 1 })
    w().flush()
    const { blob, filename } = await p

    expect(filename).toBe('leuven.stl')
    expect(blob.type).toBe('model/stl')
    const g = parseStl(await blob.arrayBuffer())
    expect(g.count).toBeGreaterThan(0)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expect(useTerrain.getState().exporting).toBeNull()
  })

  /** A reply of the wrong type would otherwise be handed to the caller as a download; the guard
   *  turns it into an error, and the progress must still be cleared on the way out. */
  it('rejects a reply that is not an export and still clears the progress', async () => {
    const raster = readyWith(ramp())
    const p = useTerrain.getState().exportFile('leuven')
    const id = w().sent.at(-1)!.id
    w().deliver(handle({ type: 'build', id, raster, params: { stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 0, cellMM: 0.5 } }))

    await expect(p).rejects.toThrow('Unexpected worker reply')
    expect(useTerrain.getState().exporting).toBeNull()
  })
})
