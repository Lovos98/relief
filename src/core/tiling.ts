import type { PrintSettings } from './settings'
import type { Prepared } from './types'

export type TilePlan = { cols: number; rows: number; tileWidthMM: number; tileDepthMM: number }
/** col 0 = west; row 0 = south (print convention: §5 UC9 "row 1 at the south"). */
export type TileIndex = { col: number; row: number }

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
export const lcm = (a: number, b: number) => (a * b) / gcd(a, b)

/** Whole tiles along one axis. The epsilon keeps an exact fit that floats render as 3.0000000000000004 from becoming a fourth tile; it is far below the 1e-3 mm any real overflow would show. */
const tilesAlong = (footprintMM: number, usableMM: number) => Math.ceil(footprintMM / usableMM - 1e-9)

/** §4.2: usable bed per axis, ceil to whole tiles. An override applies only when it does not go below the derived plan — fewer tiles than fit is a print that does not fit. */
export function tilePlan(p: PrintSettings): TilePlan {
  const usableW = p.bed.widthMM - 2 * p.marginMM
  const usableD = p.bed.depthMM - 2 * p.marginMM
  if (usableW <= 0 || usableD <= 0) throw new Error(`tilePlan: a ${p.marginMM} mm margin leaves no usable bed on ${p.bed.widthMM}×${p.bed.depthMM}`)
  const derived = { cols: tilesAlong(p.footprintMM, usableW), rows: tilesAlong(p.footprintMM, usableD) }
  const o = p.tilesOverride
  const { cols, rows } = o && o.cols >= derived.cols && o.rows >= derived.rows ? o : derived
  return { cols, rows, tileWidthMM: p.footprintMM / cols, tileDepthMM: p.footprintMM / rows }
}

/** §3.6: grid side in cells — the multiple of lcm(cols, rows) nearest to footprint / cell, so every tile edge lies on a cell edge. */
export function gridSize(footprintMM: number, cellMM: number, plan: TilePlan): number {
  const unit = lcm(plan.cols, plan.rows)
  return Math.max(unit, Math.round(footprintMM / cellMM / unit) * unit)
}

/** One tile's share of a Prepared. The raster's row 0 is north, so tile row 0 (south) takes the last raster rows. hMin, hMax and plateauCount stay global — that is what makes the tiles line up. */
export function cropPrepared(prep: Prepared, plan: TilePlan, t: TileIndex): Prepared {
  const { width: W, height: H } = prep.raster
  if (W % plan.cols !== 0 || H % plan.rows !== 0) throw new Error(`cropPrepared: ${W}×${H} does not split into ${plan.cols}×${plan.rows}`)
  const w = W / plan.cols, h = H / plan.rows
  const x0 = t.col * w
  const y0 = (plan.rows - 1 - t.row) * h
  const data = new Float32Array(w * h)
  const plateaus = new Uint16Array(w * h)
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * W + x0
    data.set(prep.raster.data.subarray(from, from + w), y * w)
    plateaus.set(prep.plateaus.subarray(from, from + w), y * w)
  }
  return { raster: { data, width: w, height: h }, plateaus, hMin: prep.hMin, hMax: prep.hMax, plateauCount: prep.plateauCount }
}

const COMPASS = [['sw', 'se'], ['nw', 'ne']] as const

/** §5 UC9 file-name suffix. */
export function tileSuffix(plan: TilePlan, t: TileIndex): string {
  if (plan.cols === 1 && plan.rows === 1) return ''
  if (plan.cols === 2 && plan.rows === 2) return COMPASS[t.row]![t.col]!
  return `r${t.row + 1}c${t.col + 1}`
}
