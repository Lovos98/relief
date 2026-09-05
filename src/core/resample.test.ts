import { describe, expect, it } from 'vitest'
import { lonLatToTile } from './geo'
import { resampleRegion } from './resample'
import type { Mosaic } from './types'

/** A mosaic whose value equals its pixel x coordinate: a pure east-west ramp. */
function rampMosaic(x0: number, y0: number, z: number, size = 64): Mosaic {
  const data = new Float32Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data[y * size + x] = x
  return { data, width: size, height: size, x0, y0, z }
}

const LAT = 50.883073, LON = 4.70106, Z = 12
const centre = lonLatToTile(LON, LAT, Z)
// Origin one tile north-west of the centre tile so the whole region sits inside the mosaic.
const mosaic = rampMosaic(Math.floor(centre.x) - 1, Math.floor(centre.y) - 1, Z, 1024)

describe('resampleRegion', () => {
  it('produces an n×n raster', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 8)
    expect(r.width).toBe(8)
    expect(r.height).toBe(8)
    expect(r.data.length).toBe(64)
  })
  it('an east-west ramp stays a ramp along columns, flat along rows', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 8)
    expect(r.data[1]! - r.data[0]!).toBeGreaterThan(0)
    expect(Math.abs(r.data[8]! - r.data[0]!)).toBeLessThan(1e-6)
  })
  it('rotating 90° turns the ramp north-south', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 90 }, 8)
    expect(Math.abs(r.data[1]! - r.data[0]!)).toBeLessThan(1e-6)
    expect(Math.abs(r.data[8]! - r.data[0]!)).toBeGreaterThan(0)
  })
  it('the centre cell sits on the region centre', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 9)
    const px = (centre.x - mosaic.x0) * 256 - 0.5   // pixel centres sit at +0.5
    expect(r.data[4 * 9 + 4]).toBeCloseTo(px, 1)
  })
})
