import { CELL_MM, type Settings } from './settings'
import { gridSize, tilePlan, type TilePlan } from './tiling'

export const PLA_G_PER_CM3 = 1.24

/** §4.2 — shown grey, never editable, never stored. */
export type Derived = {
  mmPerMeterXY: number
  mmPerMeterZ: number
  exaggeration: number
  scale: number              // 1 : scale
  plan: TilePlan
  usableBedMM: { w: number; d: number }
  gridN: number              // cells per side of the print grid
  cellMM: number             // footprint / gridN
}

export function derive(s: Settings): Derived {
  const mmPerMeterXY = s.print.footprintMM / (s.region.sizeKm * 1000)
  const mmPerMeterZ = s.relief.plateMM / s.relief.stepM
  const plan = tilePlan(s.print)
  const gridN = gridSize(s.print.footprintMM, CELL_MM, plan)
  return {
    mmPerMeterXY, mmPerMeterZ,
    exaggeration: mmPerMeterZ / mmPerMeterXY,
    scale: Math.round(1000 / mmPerMeterXY),
    plan,
    usableBedMM: { w: s.print.bed.widthMM - 2 * s.print.marginMM, d: s.print.bed.depthMM - 2 * s.print.marginMM },
    gridN,
    cellMM: s.print.footprintMM / gridN,
  }
}

/** The numbers that need a built geometry: height of the print and the PLA estimate. */
export function deriveFromGeometry(s: Settings, g: { plateauCount: number; volumeMM3: number }): { totalHeightMM: number; volumeCM3: number; weightG: number } {
  const volumeCM3 = g.volumeMM3 / 1000
  return {
    totalHeightMM: s.relief.baseMM + (g.plateauCount - 1) * s.relief.plateMM,
    volumeCM3,
    weightG: volumeCM3 * PLA_G_PER_CM3,
  }
}
