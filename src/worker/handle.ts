import { toStl } from '../core/export/stl'
import { zipStls, type ZipEntry } from '../core/export/zip'
import { buildRelief, columns, prepare } from '../core/relief'
import { cropPrepared, tileSuffix, type TilePlan } from '../core/tiling'
import type { Raster, ReliefGeometry, ReliefParams } from '../core/types'

export type BuildRequest = { type: 'build'; id: number; raster: Raster; params: ReliefParams }
export type ExportRequest = { type: 'export'; id: number; raster: Raster; params: ReliefParams; name: string; plan: TilePlan }
export type WorkerRequest = BuildRequest | ExportRequest
export type BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry }
/** One `.stl` for a single tile; a stored `.zip` of `<name>-<suffix>.stl` files otherwise (§5 UC9). */
export type ExportResponse = { type: 'exported'; id: number; file: ArrayBuffer; filename: string }
export type ProgressMessage = { type: 'progress'; id: number; done: number; total: number }
export type WorkerResponse = BuildResponse | ExportResponse
export type WorkerMessage = WorkerResponse | ProgressMessage
export type Progress = (done: number, total: number) => void

/** Pure: no postMessage, no globals. The worker file is a shell around this; `onProgress` is how it reports finished tiles. */
export function handle(req: WorkerRequest, onProgress: Progress = () => {}): WorkerResponse {
  switch (req.type) {
    case 'build':
      return { type: 'built', id: req.id, geometry: buildRelief(req.raster, req.params) }
    case 'export': {
      /** Smoothed and quantised once, so every tile shares hMin and the plateau count (§3.5: tiles are sub-rasters, never cut meshes). */
      const prep = prepare(req.raster, req.params)
      const { cols, rows } = req.plan
      const total = cols * rows
      const entries: ZipEntry[] = []
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const suffix = tileSuffix(req.plan, { col, row })
          const name = suffix ? `${req.name}-${suffix}` : req.name
          const tile = total === 1 ? prep : cropPrepared(prep, req.plan, { col, row })
          entries.push({ name: `${name}.stl`, data: toStl(columns(tile, req.params), name) })
          onProgress(entries.length, total)
        }
      }
      return total === 1
        ? { type: 'exported', id: req.id, file: entries[0]!.data, filename: entries[0]!.name }
        : { type: 'exported', id: req.id, file: zipStls(entries), filename: `${req.name}.zip` }
    }
  }
}

/** Buffers to hand over zero-copy. */
export function transferables(res: WorkerResponse): ArrayBuffer[] {
  if (res.type === 'built') {
    const g = res.geometry
    return [g.positions.buffer, g.indices.buffer, g.uvs.buffer, g.contours.buffer] as ArrayBuffer[]
  }
  return [res.file]
}
