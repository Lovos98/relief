import { handle, transferables, type ProgressMessage, type WorkerRequest } from './handle'

/** Shell only — everything testable lives in handle(). Progress goes out as its own message stream, keyed by the request id.
 *  An exception thrown here surfaces through the worker's `onerror`, which the client turns into a rejected ask. */
self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const progress = (done: number, total: number) => {
    const msg: ProgressMessage = { type: 'progress', id: e.data.id, done, total }
    self.postMessage(msg)
  }
  const res = handle(e.data, progress)
  self.postMessage(res, transferables(res))
}
