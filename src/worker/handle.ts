import { toStl } from '../core/export/stl'
import { buildRelief } from '../core/relief'
import type { Raster, ReliefGeometry, ReliefParams } from '../core/types'

export type BuildRequest = { type: 'build'; id: number; raster: Raster; params: ReliefParams }
export type ExportRequest = { type: 'export'; id: number; raster: Raster; params: ReliefParams; name: string }
export type WorkerRequest = BuildRequest | ExportRequest
export type BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry }
export type ExportResponse = { type: 'exported'; id: number; stl: ArrayBuffer }
export type WorkerResponse = BuildResponse | ExportResponse

/** Pure: no postMessage, no globals. The worker file is a two-line shell around this. */
export function handle(req: WorkerRequest): WorkerResponse {
  switch (req.type) {
    case 'build':
      return { type: 'built', id: req.id, geometry: buildRelief(req.raster, req.params) }
    case 'export':
      return { type: 'exported', id: req.id, stl: toStl(buildRelief(req.raster, req.params), req.name) }
  }
}

/** Buffers to hand over zero-copy. */
export function transferables(res: WorkerResponse): ArrayBuffer[] {
  return res.type === 'built'
    ? [res.geometry.positions.buffer as ArrayBuffer, res.geometry.indices.buffer as ArrayBuffer, res.geometry.uvs.buffer as ArrayBuffer]
    : [res.stl]
}
