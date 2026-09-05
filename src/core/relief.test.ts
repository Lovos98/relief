import { describe, expect, it } from 'vitest'
import { isClosed, signedVolume, triangleCount } from '../../test/stl-utils'
import { buildRelief, quantise } from './relief'
import type { Raster, ReliefParams } from './types'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('quantise', () => {
  it('assigns floor((h - hMin) / step) and counts plateaus', () => {
    const q = quantise(raster(4, 1, (x) => x * 10), 10)
    expect(Array.from(q.plateaus)).toEqual([0, 1, 2, 3])
    expect(q).toMatchObject({ hMin: 0, hMax: 30, plateauCount: 4 })
  })
})

describe('buildRelief (columns)', () => {
  it('a flat 2×2 raster is one closed box: 32 triangles, base high', () => {
    const g = buildRelief(raster(2, 2, () => 100), P)
    expect(g.plateauCount).toBe(1)
    expect(triangleCount(g)).toBe(2 * (4 + 4 + 8))   // 4 tops, 4 bottoms, 8 boundary wall segments (2 per side)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expect(signedVolume(g.positions, g.indices)).toBeCloseTo(2 * 2 * (P.baseMM + 0), 6)
  })
  it('a two-level step adds one inner wall and the right volume', () => {
    const g = buildRelief(raster(2, 1, (x) => x * 10), P)   // plateaus 0 and 1
    expect(g.plateauCount).toBe(2)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    const expected = 1 * 1 * P.baseMM + 1 * 1 * (P.baseMM + P.plateMM)
    expect(signedVolume(g.positions, g.indices)).toBeCloseTo(expected, 6)
  })
  it('volume equals the sum of column volumes for a pyramid', () => {
    const size = 9
    const r = raster(size, size, (x, y) => 10 * Math.min(x, y, size - 1 - x, size - 1 - y))
    const g = buildRelief(r, P)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    let expected = 0
    for (let i = 0; i < size * size; i++) expected += P.cellMM * P.cellMM * (P.baseMM + Math.floor(r.data[i]! / P.stepM) * P.plateMM)
    expect(signedVolume(g.positions, g.indices)).toBeCloseTo(expected, 4)
  })
  it('diagonal plateau contact stays closed', () => {
    const g = buildRelief(raster(2, 2, (x, y) => ((x + y) % 2 === 0 ? 0 : 10)), P)   // plateaus 0/1 checkerboard
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expect(signedVolume(g.positions, g.indices)).toBeCloseTo(2 * P.baseMM + 2 * (P.baseMM + P.plateMM), 6)
    const holed = g.indices.slice(0, g.indices.length - 6)   // drop the last wall quad: 6 indices, 2 triangles
    expect(isClosed(g.positions, holed)).toBe(false)
  })
  it('positions are in millimetres with X east and Z south', () => {
    const g = buildRelief(raster(3, 2, () => 0), { ...P, cellMM: 0.5 })
    let maxX = 0, maxZ = 0
    for (let i = 0; i < g.positions.length; i += 3) { maxX = Math.max(maxX, g.positions[i]!); maxZ = Math.max(maxZ, g.positions[i + 2]!) }
    expect(maxX).toBeCloseTo(1.5, 6)
    expect(maxZ).toBeCloseTo(1.0, 6)
  })
  it('smoothing runs before quantising when sigma > 0', () => {
    const spike = raster(11, 11, (x, y) => (x === 5 && y === 5 ? 200 : 0))
    expect(buildRelief(spike, P).plateauCount).toBe(21)
    expect(buildRelief(spike, { ...P, smoothSigma: 2 }).plateauCount).toBeLessThan(5)
  })
})
