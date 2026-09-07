import type { Progress, WorkerMessage, WorkerRequest, WorkerResponse } from '../worker/handle'

/** Distributive: a plain `Omit<WorkerRequest, 'id'>` keeps only the keys both variants share, which drops `name` and `plan`. */
export type Unsent<T> = T extends WorkerRequest ? Omit<T, 'id'> : never

type Pending = { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void; onProgress?: Progress }

let nextId = 1
const pending = new Map<number, Pending>()

/** A worker-level failure never reaches onmessage, so every in-flight ask must be rejected here or it hangs forever. */
function failAll(message: string, dead: Worker) {
  for (const { reject } of pending.values()) reject(new Error(message))
  pending.clear()
  /** And the worker is retired, not reused. When the failure was the script failing to load, that
   *  worker will never answer anything again: kept as the cached instance it turns every later ask
   *  into the same silent hang — `building` stuck true, no error to show and nothing to retry.
   *  A replacement that fails too at least fails loudly, once per ask.
   *  Only if it still holds the slot: a late error from an already-replaced worker must not
   *  terminate its replacement, which would reintroduce the hang through a narrower door. */
  dead.terminate()
  if (worker === dead) worker = null
}

/** Constructed on the first `ask`, not at import: `Worker` does not exist in node, and a module-scope
 *  one would make every importer of this module — the terrain store included — untestable there. */
let worker: Worker | null = null
function getWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('../worker/relief.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    /** Progress shares the id with its request and must not settle it. */
    if (e.data.type === 'progress') { p.onProgress?.(e.data.done, e.data.total); return }
    pending.delete(e.data.id)
    p.resolve(e.data)
  }
  /** Each handler names its own worker, so a failure retires the one that failed and not whichever
   *  instance happens to be cached when the event lands. */
  w.onerror = (e) => failAll(e.message || 'The relief worker failed.', w)
  w.onmessageerror = () => failAll('The relief worker sent a message that could not be read.', w)
  worker = w
  return w
}

/** Requests are structured-cloned on purpose: the store keeps the raster for the next rebuild. Replies are transferred. */
export function ask(req: Unsent<WorkerRequest>, onProgress?: Progress): Promise<WorkerResponse> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress })
    getWorker().postMessage({ ...req, id })
  })
}
