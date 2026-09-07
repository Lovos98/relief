import { describe, expect, it } from 'vitest'
import { buildRelief } from '../src/core/relief'
import type { Raster, ReliefParams } from '../src/core/types'
import { isClosed, signedVolume, triangleCount, volumeOffOrigin } from './stl-utils'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

/** Drop every triangle whose three vertices all sit at `value` on `axis` (0 = x, 1 = y, 2 = z). */
const stripPlane = (g: { positions: Float32Array; indices: Uint32Array }, axis: 0 | 1 | 2, value = 0): Uint32Array => {
  const keep: number[] = []
  for (let t = 0; t < g.indices.length; t += 3) {
    const inPlane = [0, 1, 2].every((k) => g.positions[g.indices[t + k]! * 3 + axis] === value)
    if (!inPlane) keep.push(g.indices[t]!, g.indices[t + 1]!, g.indices[t + 2]!)
  }
  return new Uint32Array(keep)
}

/**
 * A 1×1 raster is one 1 mm × 1 mm × 3 mm box: 6 quads, 12 triangles. `columns` starts its
 * coordinates at zero, so this box has a face in each of the three coordinate planes through the
 * origin — the bottom in y = 0, the west wall in x = 0, the north wall in z = 0 — and each is
 * invisible to `signedVolume` for the same reason.
 */
describe('volumeOffOrigin', () => {
  const g = buildRelief(raster(1, 1, () => 50), P)

  it('sees a missing bottom face (y = 0), which signedVolume cannot', () => {
    const holed = stripPlane(g, 1)
    expect(triangleCount({ indices: holed })).toBe(10)
    expect(isClosed(g.positions, holed)).toBe(false)

    // Every bottom vertex has y = 0, so all three terms of its triple product vanish: the sum is
    // bit-for-bit the same with the face and without it.
    expect(signedVolume(g.positions, holed)).toBe(signedVolume(g.positions, g.indices))
    expect(signedVolume(g.positions, holed)).toBeCloseTo(P.baseMM, 6)

    // Offset, the bottom is a 1 mm² face with outward normal −y at height dy = 2, contributing
    // (1/3)·(r·n)·A = −2/3. Closed, both origins agree; holed, the integral is 2/3 high.
    expect(volumeOffOrigin(g.positions, g.indices)).toBeCloseTo(P.baseMM, 6)
    expect(volumeOffOrigin(g.positions, holed)).toBeCloseTo(P.baseMM + 2 / 3, 6)
  })

  it('sees a missing west wall (x = 0), which a y-only offset also cannot', () => {
    const holed = stripPlane(g, 0)
    expect(triangleCount({ indices: holed })).toBe(10)
    expect(isClosed(g.positions, holed)).toBe(false)

    expect(signedVolume(g.positions, holed)).toBe(signedVolume(g.positions, g.indices))

    // A face in x = 0 has ax = bx = cx = 0, which zeroes all three terms whatever dy is: shifting
    // along y alone leaves this wall exactly as invisible as the origin did.
    expect(volumeOffOrigin(g.positions, holed, 0, 2, 0)).toBeCloseTo(P.baseMM, 6)

    // With dx = 1 it is a 1 × 3 mm face with outward normal −x at distance 1, contributing
    // (1/3)·(−1)·3 = −1.
    expect(volumeOffOrigin(g.positions, g.indices)).toBeCloseTo(P.baseMM, 6)
    expect(volumeOffOrigin(g.positions, holed)).toBeCloseTo(P.baseMM + 1, 6)
  })
})
