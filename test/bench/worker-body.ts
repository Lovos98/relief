import { toStl } from '../../src/core/export/stl'
import { columns, prepare } from '../../src/core/relief'
import { contourSegments } from '../../src/core/contours'
import type { Prepared, Raster, ReliefParams } from '../../src/core/types'
import { columnsFanBottom } from './variants'

export type Job =
  | { kind: 'build'; tag: number; raster: Raster; params: ReliefParams; fan: boolean }
  | { kind: 'buildPrepared'; tag: number; prep: Prepared; params: ReliefParams; fan: boolean }
  | { kind: 'stlTile'; tag: number; prep: Prepared; params: ReliefParams; name: string; fan: boolean }

/** Distributive, like `Unsent` in store/worker-client.ts: a plain Omit over a union keeps only the shared keys. */
export type Untagged<T> = T extends Job ? Omit<T, 'tag'> : never

export type Reply =
  | { kind: 'built'; tag: number; positions: Float32Array; indices: Uint32Array; uvs: Float32Array; contours: Float32Array }
  | { kind: 'stl'; tag: number; name: string; data: ArrayBuffer }

type Port = { postMessage: (value: unknown, transfer?: readonly unknown[]) => void; on: (e: 'message', cb: (v: Job) => void) => void }

/** The worker half of the bench: the same core calls `src/worker/handle.ts` makes, replies transferred. */
export function serve(port: Port) {
  port.on('message', (job) => {
    const cols = job.fan ? columnsFanBottom : columns
    if (job.kind === 'stlTile') {
      const data = toStl(cols(job.prep, job.params), job.name)
      port.postMessage({ kind: 'stl', tag: job.tag, name: job.name, data } satisfies Reply, [data])
      return
    }
    const prep = job.kind === 'build' ? prepare(job.raster, job.params) : job.prep
    const g = cols(prep, job.params)
    const contours = contourSegments(prep, job.params)
    const reply: Reply = { kind: 'built', tag: job.tag, positions: g.positions, indices: g.indices, uvs: g.uvs, contours }
    port.postMessage(reply, [g.positions.buffer, g.indices.buffer, g.uvs.buffer, contours.buffer])
  })
}
