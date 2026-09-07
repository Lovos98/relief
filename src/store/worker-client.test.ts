import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkerMessage, WorkerRequest, WorkerResponse } from '../worker/handle'

/**
 * `Worker` is a platform global node does not have, and `worker-client.ts` says so itself: it
 * constructs one on the first `ask` rather than at import, "because a module-scope one would make
 * every importer of this module — the terrain store included — untestable there". A stub on
 * `globalThis` before the first `ask` is the seam the module documents.
 */

type Sent = WorkerRequest
class StubWorker {
  static made: StubWorker[] = []
  onmessage: ((e: { data: WorkerMessage }) => void) | null = null
  onerror: ((e: { message: string }) => void) | null = null
  onmessageerror: (() => void) | null = null
  readonly sent: Sent[] = []
  constructor(readonly url: unknown, readonly options: unknown) { StubWorker.made.push(this) }
  postMessage(req: Sent) { this.sent.push(req) }
  reply(msg: WorkerMessage) { this.onmessage!({ data: msg }) }
}

/** A fresh module instance per test: `nextId`, the pending map and the cached worker are module state. */
async function freshClient() {
  StubWorker.made = []
  vi.stubGlobal('Worker', StubWorker)
  vi.resetModules()
  return await import('./worker-client')
}

/** Drains the microtask queue, so "still pending" is a fact and not a race. */
const flush = () => new Promise((r) => setImmediate(r))

const raster = { data: new Float32Array([0, 1]), width: 2, height: 1 }
const params = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }
const build = { type: 'build', raster, params } as const
const exported = (id: number): WorkerResponse => ({ type: 'exported', id, file: new ArrayBuffer(4), filename: `f${id}.stl` })

/** `no` until the promise settles — a promise that must NOT settle needs a positive check. */
function watch(p: Promise<unknown>) {
  const seen = { state: 'no' as 'no' | 'ok' | 'err', value: undefined as unknown, error: undefined as unknown }
  p.then((v) => { seen.state = 'ok'; seen.value = v }, (e: unknown) => { seen.state = 'err'; seen.error = e })
  return seen
}

describe('worker-client ask()', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('constructs the module worker on the first ask, never at import, and reuses it', async () => {
    const { ask } = await freshClient()
    expect(StubWorker.made).toHaveLength(0)

    void ask(build)
    expect(StubWorker.made).toHaveLength(1)
    expect(StubWorker.made[0]!.options).toEqual({ type: 'module' })

    void ask(build)
    expect(StubWorker.made).toHaveLength(1)
    expect(StubWorker.made[0]!.sent).toHaveLength(2)
  })

  it('stamps an incrementing id on the request and resolves with the reply that carries it', async () => {
    const { ask } = await freshClient()
    const first = ask(build)
    const second = ask({ type: 'export', raster, params, name: 'leuven', plan: { cols: 1, rows: 1, tileWidthMM: 2, tileDepthMM: 2 } })
    const w = StubWorker.made[0]!
    expect(w.sent.map((s) => s.id)).toEqual([1, 2])
    expect(w.sent[0]).toEqual({ ...build, id: 1 })

    /** Out of order on purpose: the reply is matched by id, not by arrival. */
    const b = exported(2), a = exported(1)
    w.reply(b)
    w.reply(a)
    await expect(second).resolves.toBe(b)
    await expect(first).resolves.toBe(a)
  })

  it('reports progress under the same id without settling the ask', async () => {
    const { ask } = await freshClient()
    const steps: [number, number][] = []
    const p = ask(build, (done, total) => steps.push([done, total]))
    const w = StubWorker.made[0]!
    const seen = watch(p)

    w.reply({ type: 'progress', id: 1, done: 1, total: 4 })
    w.reply({ type: 'progress', id: 1, done: 2, total: 4 })
    await flush()
    expect(steps).toEqual([[1, 4], [2, 4]])
    /** A progress message that settled its ask would hand the caller a progress record as its result. */
    expect(seen.state).toBe('no')

    const done = exported(1)
    w.reply(done)
    await expect(p).resolves.toBe(done)
  })

  /** An ask with no `onProgress` still has to survive progress traffic — the optional call is the
   *  only thing that may happen. */
  it('ignores progress for an ask that asked for none', async () => {
    const { ask } = await freshClient()
    const p = ask(build)
    const w = StubWorker.made[0]!
    expect(() => w.reply({ type: 'progress', id: 1, done: 1, total: 2 })).not.toThrow()
    const done = exported(1)
    w.reply(done)
    await expect(p).resolves.toBe(done)
  })

  /** A reply for an id nobody is waiting on — a late message from a settled ask — must not throw
   *  and must not disturb the asks that are still open. */
  it('drops a reply for an unknown id', async () => {
    const { ask } = await freshClient()
    const p = ask(build)
    const w = StubWorker.made[0]!
    const seen = watch(p)

    w.reply(exported(99))
    w.reply({ type: 'progress', id: 99, done: 1, total: 2 })
    await flush()
    expect(seen.state).toBe('no')

    const mine = exported(1)
    w.reply(mine)
    await expect(p).resolves.toBe(mine)
  })

  /** A worker-level failure never reaches `onmessage`, so anything left in flight hangs forever
   *  unless every one of them is rejected — both, not just the newest. */
  it('rejects every in-flight ask when the worker errors', async () => {
    const { ask } = await freshClient()
    const a = ask(build), b = ask(build)
    const w = StubWorker.made[0]!
    w.onerror!({ message: 'script load failed' })
    await expect(a).rejects.toThrow('script load failed')
    await expect(b).rejects.toThrow('script load failed')
  })

  it('falls back to a readable message when the error carries none', async () => {
    const { ask } = await freshClient()
    const a = ask(build)
    StubWorker.made[0]!.onerror!({ message: '' })
    await expect(a).rejects.toThrow('The relief worker failed.')
  })

  it('rejects every in-flight ask when a message cannot be deserialised', async () => {
    const { ask } = await freshClient()
    const a = ask(build), b = ask(build)
    const w = StubWorker.made[0]!
    w.onmessageerror!()
    await expect(a).rejects.toThrow('The relief worker sent a message that could not be read.')
    await expect(b).rejects.toThrow('The relief worker sent a message that could not be read.')
  })

  /** `failAll` clears the map: a reply arriving after the failure has nobody to settle, and the
   *  next ask must still get through on the same worker. */
  it('accepts a new ask after a failure and ignores the late reply to the old one', async () => {
    const { ask } = await freshClient()
    const dead = ask(build)
    const w = StubWorker.made[0]!
    w.onerror!({ message: 'boom' })
    await expect(dead).rejects.toThrow('boom')

    expect(() => w.reply(exported(1))).not.toThrow()
    const next = ask(build)
    expect(w.sent.map((s) => s.id)).toEqual([1, 2])
    const done = exported(2)
    w.reply(done)
    await expect(next).resolves.toBe(done)
  })
})
