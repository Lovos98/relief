import { describe, expect, it } from 'vitest'
import { lonLatToTile } from './geo'
import { resampleRegion } from './resample'
import type { Mosaic } from './types'

/** A mosaic whose value equals its pixel x or y coordinate: a pure ramp along that axis. */
function rampMosaic(x0: number, y0: number, z: number, size: number, axis: 'x' | 'y'): Mosaic {
  const data = new Float32Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data[y * size + x] = axis === 'x' ? x : y
  return { data, width: size, height: size, x0, y0, z }
}

const LAT = 50.883073, LON = 4.70106, Z = 12
const centre = lonLatToTile(LON, LAT, Z)
// Origin one tile north-west of the centre tile so the whole region sits inside the mosaic.
const ORIGIN_X = Math.floor(centre.x) - 1, ORIGIN_Y = Math.floor(centre.y) - 1
const mosaic = rampMosaic(ORIGIN_X, ORIGIN_Y, Z, 1024, 'x')
const mosaicNS = rampMosaic(ORIGIN_X, ORIGIN_Y, Z, 1024, 'y')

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
    // Counter-clockwise: e = −north, so the east-west ramp rises going south (i increasing).
    // A clockwise implementation gives e = +north and fails here.
    expect(r.data[8]! - r.data[0]!).toBeGreaterThan(0)
  })
  it('row 0 is the north edge', () => {
    const r = resampleRegion(mosaicNS, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 8)
    // Row 1 sits south of row 0, so its mercator tile-y — and the ramp value — is larger.
    expect(r.data[8]! - r.data[0]!).toBeGreaterThan(0)
    expect(Math.abs(r.data[1]! - r.data[0]!)).toBeLessThan(1e-6)
  })
  it('the centre cell sits on the region centre', () => {
    const r = resampleRegion(mosaic, { lat: LAT, lon: LON, sizeKm: 2, rotationDeg: 0 }, 9)
    const px = (centre.x - mosaic.x0) * 256 - 0.5   // pixel centres sit at +0.5
    expect(r.data[4 * 9 + 4]).toBeCloseTo(px, 1)
  })
})
