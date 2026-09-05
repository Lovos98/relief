import { describe, expect, it } from 'vitest'
import { CONTOUR_LIFT_MM, contourSegments } from './contours'
import { buildRelief, prepare } from './relief'
import type { Raster, ReliefParams } from './types'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }
type Line = { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }
const lines = (s: Float32Array): Line[] =>
  Array.from({ length: s.length / 6 }, (_, k) => ({ x0: s[k * 6]!, y0: s[k * 6 + 1]!, z0: s[k * 6 + 2]!, x1: s[k * 6 + 3]!, y1: s[k * 6 + 4]!, z1: s[k * 6 + 5]! }))
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

describe('contourSegments', () => {
  it('a flat raster has no contours', () => {
    expect(contourSegments(prepare(raster(3, 3, () => 50), P), P).length).toBe(0)
  })
  it('[§7.1] a ramp yields one vertical line per plateau boundary, at the interpolated crossing, lifted above the upper plateau', () => {
    // 0 7 14 21 across; hMin 0, three plateaus, boundaries at 10 m (between columns 1 and 2) and 20 m (between 2 and 3)
    const seg = lines(contourSegments(prepare(raster(4, 3, (x) => 7 * x), P), P))
    expect(seg).toHaveLength(4)   // two block rows × two boundaries
    const at10 = seg.filter((l) => near(l.y0, P.baseMM + 1 * P.plateMM + CONTOUR_LIFT_MM))
    const at20 = seg.filter((l) => near(l.y0, P.baseMM + 2 * P.plateMM + CONTOUR_LIFT_MM))
    expect(at10).toHaveLength(2)
    expect(at20).toHaveLength(2)
    for (const l of at10) { expect(l.x0).toBeCloseTo(1.5 + 3 / 7, 6); expect(l.x1).toBeCloseTo(1.5 + 3 / 7, 6); expect(l.y1).toBe(l.y0) }
    for (const l of at20) { expect(l.x0).toBeCloseTo(2.5 + 6 / 7, 6); expect(l.x1).toBeCloseTo(2.5 + 6 / 7, 6) }
    expect(at10.map((l) => [l.z0, l.z1].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!)).toEqual([[0.5, 1.5], [1.5, 2.5]])
  })
  it('a single peak gives one closed diamond per level, shrinking with the level', () => {
    const seg = lines(contourSegments(prepare(raster(5, 5, (x, y) => (x === 2 && y === 2 ? 25 : 0)), P), P))
    expect(seg).toHaveLength(8)   // levels 10 and 20, four blocks around the peak each
    for (const [k, radius] of [[1, 0.6], [2, 0.2]] as const) {
      const level = seg.filter((l) => near(l.y0, P.baseMM + k * P.plateMM + CONTOUR_LIFT_MM))
      expect(level).toHaveLength(4)
      const ends = new Map<string, number>()
      for (const l of level) {
        for (const [x, z] of [[l.x0, l.z0], [l.x1, l.z1]]) {
          expect(Math.abs(x! - 2.5) + Math.abs(z! - 2.5)).toBeCloseTo(radius, 6)   // a diamond of that Manhattan radius
          const key = `${x!.toFixed(6)},${z!.toFixed(6)}`
          ends.set(key, (ends.get(key) ?? 0) + 1)
        }
      }
      expect([...ends.values()]).toEqual([2, 2, 2, 2])   // closed: every corner shared by exactly two segments
    }
  })
  it('buildRelief carries the contours of its own Prepared', () => {
    const r = raster(6, 6, (x, y) => 3 * x + 2 * y)
    expect(Array.from(buildRelief(r, P).contours)).toEqual(Array.from(contourSegments(prepare(r, P), P)))
  })
})
