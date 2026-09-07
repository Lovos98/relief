import type { PrintSettings } from '../../src/core/settings'
import { gridSize, tilePlan, type TilePlan } from '../../src/core/tiling'
import type { Raster, ReliefParams } from '../../src/core/types'

/**
 * Synthetic hills, the same formula `test/relief.bench.ts` uses — literal, never random
 * (`.claude/rules/testing.md`). The value range does not depend on n, so both sizes quantise
 * into the same ~18 plateaus and only the cell count changes.
 */
export function hills(n: number): Raster {
  const data = new Float32Array(n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      data[y * n + x] = 20 + 60 * Math.sin(x / 40) * Math.cos(y / 55) + 30 * Math.sin((x + y) / 90)
    }
  }
  return { data, width: n, height: n }
}

export type Size = {
  key: string
  label: string
  gridN: number
  params: ReliefParams
  plan: TilePlan
}

/** Both sizes are derived with the app's own `tilePlan` / `gridSize`, never with a hand-typed gridN. */
function size(key: string, label: string, print: PrintSettings, relief: Omit<ReliefParams, 'cellMM'>): Size {
  const plan = tilePlan(print)
  const gridN = gridSize(print.footprintMM, 0.5, plan)
  return { key, label, gridN, plan, params: { ...relief, cellMM: print.footprintMM / gridN } }
}

const RELIEF = { stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 1.5 }

/** §4.1 defaults: A3 297 mm on a 256 mm X1 bed with a 5 mm margin → 2×2 plan, gridN 594. */
export const A3 = size('a3', 'A3 default (297 mm, 2x2)', {
  footprintMM: 297, bed: { preset: 'x1', widthMM: 256, depthMM: 256 }, marginMM: 5,
}, RELIEF)

/**
 * The cliff the scout report names: footprint 1000 mm at cell 0.5 mm → gridN 2000, ~8 M quads.
 * A 500 mm bed keeps the 2×2 plan so the zip path is still exercised at this size.
 */
export const CLIFF = size('cliff', 'Cliff (1000 mm, 2x2)', {
  footprintMM: 1000, bed: { preset: 'custom', widthMM: 500, depthMM: 500 }, marginMM: 0,
}, RELIEF)

export const SIZES: Size[] = [A3, CLIFF]

/** Small enough for the O(edges) closedness check to run in seconds. */
export const SMALL: Size = { key: 'small', label: 'small (200)', gridN: 200, plan: { cols: 2, rows: 2, tileWidthMM: 50, tileDepthMM: 50 }, params: { ...RELIEF, cellMM: 0.5 } }
