import { describe, expect, it } from 'vitest'
import { assembleMosaic, sampleBilinear } from './mosaic'

/** 2×2 tile with distinct rows — row 0 = v, row 1 = v + 0.5 — so a row-flipped copy fails. */
const tile = (v: number) => new Float32Array([v, v, v + 0.5, v + 0.5])

describe('assembleMosaic', () => {
  it('stitches tiles row-major and fills missing tiles with 0', () => {
    const tiles = new Map([['10/20', tile(1)], ['11/20', tile(2)], ['10/21', tile(3)]])
    const { mosaic, missing } = assembleMosaic(tiles, { x0: 10, y0: 20, x1: 11, y1: 21 }, 12, 2)
    expect(missing).toBe(1)
    expect(mosaic.width).toBe(4)
    expect(mosaic.height).toBe(4)
    expect(Array.from(mosaic.data)).toEqual([
      1, 1, 2, 2,
      1.5, 1.5, 2.5, 2.5,
      3, 3, 0, 0,
      3.5, 3.5, 0, 0,
    ])
    expect(mosaic).toMatchObject({ x0: 10, y0: 20, z: 12 })
  })
})

describe('sampleBilinear', () => {
  const r = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
  it('returns exact values at pixel centres', () => {
    expect(sampleBilinear(r, 0, 0)).toBe(0)
    expect(sampleBilinear(r, 1, 1)).toBe(30)
  })
  it('interpolates between pixels', () => {
    expect(sampleBilinear(r, 0.5, 0)).toBe(5)
    expect(sampleBilinear(r, 0.5, 0.5)).toBe(15)
  })
  it('clamps outside the raster', () => {
    expect(sampleBilinear(r, -3, -3)).toBe(0)
    expect(sampleBilinear(r, 9, 9)).toBe(30)
  })
})
