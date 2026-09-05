import type { Prepared, ReliefParams } from './types'

/** Lines sit this far above the plateau top they belong to, so they do not fight the face they lie on. */
export const CONTOUR_LIFT_MM = 0.1

/** Marching-squares segments per case, as edge pairs. Edges: 0 top (tl–tr), 1 right (tr–br), 2 bottom (bl–br), 3 left (tl–bl).
 *  Case bits: tl 8, tr 4, br 2, bl 1 (corner ≥ level). Saddles 5 and 10 are resolved at run time by the block centre. */
const SEGS: ReadonlyArray<ReadonlyArray<number>> = [
  [], [3, 2], [2, 1], [3, 1], [0, 1], [], [0, 2], [0, 3],
  [0, 3], [0, 2], [], [0, 1], [3, 1], [1, 2], [3, 2], [],
]

/**
 * Marching squares on the smoothed field (§7.1 step 6) at every plateau boundary hMin + k·stepM,
 * k = 1 … plateauCount − 1. Samples sit at cell centres. The k-th line is drawn at the top of plateau k
 * (baseMM + k·plateMM) plus the lift, so it runs along the upper edge of the step it marks. Display only —
 * nothing here reaches the STL. Output: xyz pairs per segment, mm, the columns' frame (X east, Y up, Z south).
 * Each 2×2 block is visited once and only the levels between its min and max are traced, so the cost is
 * one pass over the raster, not one pass per level.
 */
export function contourSegments(prep: Prepared, p: ReliefParams): Float32Array {
  const { data, width: w, height: h } = prep.raster
  const { hMin, plateauCount } = prep
  const c = p.cellMM
  const out: number[] = []   // ponytail: plain array — contours are ~1 % of the mesh, the counted Sink is not worth it here
  for (let i = 0; i + 1 < h; i++) {
    for (let j = 0; j + 1 < w; j++) {
      const tl = data[i * w + j]!, tr = data[i * w + j + 1]!, bl = data[(i + 1) * w + j]!, br = data[(i + 1) * w + j + 1]!
      const lo = Math.min(tl, tr, bl, br), hi = Math.max(tl, tr, bl, br)
      const kLo = Math.max(1, Math.ceil((lo - hMin) / p.stepM))
      const kHi = Math.min(plateauCount - 1, Math.floor((hi - hMin) / p.stepM))
      for (let k = kLo; k <= kHi; k++) {
        const level = hMin + k * p.stepM
        const idx = (tl >= level ? 8 : 0) | (tr >= level ? 4 : 0) | (br >= level ? 2 : 0) | (bl >= level ? 1 : 0)
        let segs = SEGS[idx]!
        if (idx === 5) segs = (tl + tr + br + bl) / 4 >= level ? [0, 3, 1, 2] : [0, 1, 3, 2]
        else if (idx === 10) segs = (tl + tr + br + bl) / 4 >= level ? [0, 1, 3, 2] : [0, 3, 1, 2]
        if (segs.length === 0) continue
        const y = p.baseMM + k * p.plateMM + CONTOUR_LIFT_MM
        for (let s = 0; s < segs.length; s += 2) {
          pushEdge(out, segs[s]!, i, j, tl, tr, br, bl, level, c, y)
          pushEdge(out, segs[s + 1]!, i, j, tl, tr, br, bl, level, c, y)
        }
      }
    }
  }
  return Float32Array.from(out)
}

/** The crossing point on one block edge, linear between the two cell centres. Only called on an edge that crosses, so a ≠ b. */
function pushEdge(out: number[], e: number, i: number, j: number, tl: number, tr: number, br: number, bl: number, level: number, c: number, y: number) {
  const t = (a: number, b: number) => (level - a) / (b - a)
  switch (e) {
    case 0: out.push((j + 0.5 + t(tl, tr)) * c, y, (i + 0.5) * c); break
    case 1: out.push((j + 1.5) * c, y, (i + 0.5 + t(tr, br)) * c); break
    case 2: out.push((j + 0.5 + t(bl, br)) * c, y, (i + 1.5) * c); break
    default: out.push((j + 0.5) * c, y, (i + 0.5 + t(tl, bl)) * c)
  }
}
