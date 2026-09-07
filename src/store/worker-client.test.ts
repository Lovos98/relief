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
  terminated = false
  constructor(readonly url: unknown, readonly options: unknown) { StubWorker.made.push(this) }
  postMessage(req: Sent) { this.sent.push(req) }
  terminate() { this.terminated = true }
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

  /** `failAll` clears the map, so a reply arriving after the failure has nobody to settle, and the
   *  next ask must still get through — on a *fresh* worker, since the old one is retired. */
  it('accepts a new ask after a failure and ignores the late reply to the old one', async () => {
    const { ask } = await freshClient()
    const dead = ask(build)
    const first = StubWorker.made[0]!
    first.onerror!({ message: 'boom' })
    await expect(dead).rejects.toThrow('boom')

    expect(() => first.reply(exported(1))).not.toThrow()
    const next = ask(build)
    const fresh = StubWorker.made[1]!
    expect(fresh.sent.map((s) => s.id)).toEqual([2])
    const done = exported(2)
    fresh.reply(done)
    await expect(next).resolves.toBe(done)
  })

  /** The failure that matters is the worker script failing to load: that worker will never answer
   *  anything again. Reused, every later ask sits unresolved — no reply, no rejection, `building`
   *  stuck true and a dimmed canvas with nothing to report and nothing to retry. A hang is a worse
   *  failure than an error, so the dead worker is terminated and the next ask builds a new one. */
  it('retires the failed worker so the next ask settles instead of hanging', async () => {
    const { ask } = await freshClient()
    const dead = ask(build)
    const first = StubWorker.made[0]!
    first.onerror!({ message: 'script load failed' })
    await expect(dead).rejects.toThrow('script load failed')
    expect(first.terminated).toBe(true)

    const next = ask(build)
    expect(StubWorker.made).toHaveLength(2)
    expect(first.sent.map((s) => s.id)).toEqual([1])
    expect(StubWorker.made[1]!.sent.map((s) => s.id)).toEqual([2])

    /** The script is still broken, so the replacement fails too — and the caller is told, which is
     *  the whole point: failing repeatedly and loudly beats failing once and silently. */
    StubWorker.made[1]!.onerror!({ message: 'script load failed' })
    await expect(next).rejects.toThrow('script load failed')
  })

  /** An unreadable message does not kill the worker thread, but the same reasoning applies: the
   *  client cannot tell which kind of failure it got, and retiring costs one module load. */
  it('retires the worker after an unreadable message too', async () => {
    const { ask } = await freshClient()
    const dead = ask(build)
    const first = StubWorker.made[0]!
    first.onmessageerror!()
    await expect(dead).rejects.toThrow('could not be read')
    expect(first.terminated).toBe(true)
  })

  /** `terminate()` stops the events, but a stale one already queued still runs. It must be inert:
   *  not retire whoever holds the slot now, and — the half that matters more — not reject the asks
   *  in flight on the replacement. Those rejections would put "The relief worker failed" under the
   *  canvas for a build that was fine, and the reply that does arrive is dropped as an unknown id.
   *  The stale error therefore has to land while the replacement is mid-ask; fired after it
   *  settles, `pending` is empty and there is nothing left for the clear to destroy. */
  it('lets a retired worker fail again without disturbing its replacement', async () => {
    const { ask } = await freshClient()
    const dead = ask(build)
    const first = StubWorker.made[0]!
    first.onerror!({ message: 'boom' })
    await expect(dead).rejects.toThrow('boom')

    const settled = ask(build)
    const fresh = StubWorker.made[1]!
    fresh.reply(exported(2))
    await settled

    const after = ask(build)
    first.onerror!({ message: 'boom again' })
    expect(fresh.terminated).toBe(false)
    expect(StubWorker.made).toHaveLength(2)

    const done = exported(3)
    fresh.reply(done)
    await expect(after).resolves.toBe(done)
  })
})
