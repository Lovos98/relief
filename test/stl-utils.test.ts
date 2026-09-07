import { describe, expect, it } from 'vitest'
import { buildRelief } from '../src/core/relief'
import type { Raster, ReliefParams } from '../src/core/types'
import { isClosed, signedVolume, triangleCount, volumeBelowBase } from './stl-utils'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('volumeBelowBase', () => {
  it('sees a missing bottom face that signedVolume cannot', () => {
    const g = buildRelief(raster(1, 1, () => 50), P)   // one 1 mm × 1 mm × 3 mm box, 6 quads
    // Tops come first and end at `topIndexCount`; then, per cell, the bottom quad, then that cell's walls.
    const holed = new Uint32Array([...g.indices.slice(0, g.topIndexCount), ...g.indices.slice(g.topIndexCount + 6)])
    expect(triangleCount({ indices: holed })).toBe(10)
    expect(isClosed(g.positions, holed)).toBe(false)

    // Every bottom vertex has y = 0, so all three terms of its triple product vanish: the sum is
    // bit-for-bit the same with the face and without it. This is the blindness the second origin fixes.
    expect(signedVolume(g.positions, holed)).toBe(signedVolume(g.positions, g.indices))
    expect(signedVolume(g.positions, holed)).toBeCloseTo(P.baseMM, 6)

    // About a point dy = 1 below the base the bottom is a 1 mm² face with outward normal −y at height 1,
    // contributing (1/3)·(r·n)·A = −1/3 to the integral. Closed, both origins agree; holed, it is 1/3 high.
    expect(volumeBelowBase(g.positions, g.indices)).toBeCloseTo(P.baseMM, 6)
    expect(volumeBelowBase(g.positions, holed)).toBeCloseTo(P.baseMM + 1 / 3, 6)
  })
})
