import { handle, transferables, type WorkerRequest } from './handle'

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const res = handle(e.data)
  self.postMessage(res, transferables(res))
}
