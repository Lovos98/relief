import type { Progress, WorkerMessage, WorkerRequest, WorkerResponse } from '../worker/handle'

/** Distributive: a plain `Omit<WorkerRequest, 'id'>` keeps only the keys both variants share, which drops `name` and `plan`. */
export type Unsent<T> = T extends WorkerRequest ? Omit<T, 'id'> : never

type Pending = { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void; onProgress?: Progress }

const worker = new Worker(new URL('../worker/relief.worker.ts', import.meta.url), { type: 'module' })
let nextId = 1
const pending = new Map<number, Pending>()

worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
  const p = pending.get(e.data.id)
  if (!p) return
  /** Progress shares the id with its request and must not settle it. */
  if (e.data.type === 'progress') { p.onProgress?.(e.data.done, e.data.total); return }
  pending.delete(e.data.id)
  p.resolve(e.data)
}
/** A worker-level failure never reaches onmessage, so every in-flight ask must be rejected here or it hangs forever. */
function failAll(message: string) {
  for (const { reject } of pending.values()) reject(new Error(message))
  pending.clear()
}
worker.onerror = (e) => failAll(e.message || 'The relief worker failed.')
worker.onmessageerror = () => failAll('The relief worker sent a message that could not be read.')

/** Requests are structured-cloned on purpose: the store keeps the raster for the next rebuild. Replies are transferred. */
export function ask(req: Unsent<WorkerRequest>, onProgress?: Progress): Promise<WorkerResponse> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress })
    worker.postMessage({ ...req, id })
  })
}
