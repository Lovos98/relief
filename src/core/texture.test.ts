import { describe, expect, it } from 'vitest'
import { tileToLonLat } from './geo'
import { resampleRgba, textureZoom, type RgbaMosaic } from './texture'

/** Two z12 tiles side by side: left red, right blue. */
function twoTiles(): RgbaMosaic {
  const data = new Uint8ClampedArray(512 * 256 * 4)
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 512; x++) {
      const o = (y * 512 + x) * 4
      data[o] = x < 256 ? 255 : 0
      data[o + 2] = x < 256 ? 0 : 255
      data[o + 3] = 255
    }
  }
  return { data, width: 512, height: 256, x0: 2101, y0: 1373, z: 12 }
}

describe('[Ruling 7] resampleRgba', () => {
  it('splits a region straddling the tile seam left/right at 0° and top/bottom at 90°', () => {
    const seam = tileToLonLat(2102, 1373.5, 12)
    const region = { lat: seam.lat, lon: seam.lon, sizeKm: 2, rotationDeg: 0 }
    const a = resampleRgba(twoTiles(), region, 4)
    expect(Array.from(a.subarray(0, 4))).toEqual([255, 0, 0, 255]) // row 0, col 0 → west → red
    expect(Array.from(a.subarray(12, 16))).toEqual([0, 0, 255, 255]) // row 0, col 3 → east → blue
    const b = resampleRgba(twoTiles(), { ...region, rotationDeg: 90 }, 4)
    // Row 0 samples north = +half; rotating +90° sends that to east' = -half, i.e. west of the
    // seam → red. Pins the rotation sign together with row 0 = north: negating theta yields blue.
    expect(Array.from(b.subarray(0, 4))).toEqual([255, 0, 0, 255])
    expect(Array.from(b.subarray(0, 4))).toEqual(Array.from(b.subarray(12, 16))) // one colour per row now
    expect(Array.from(b.subarray(0, 4))).not.toEqual(Array.from(b.subarray(48, 52)))
  })

  it('[Ruling 7] picks the deepest zoom whose 45° box needs at most 36 tiles', () => {
    const z = textureZoom({ lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 })
    expect(z).toBe(13)
    expect(textureZoom({ lat: 50.883073, lon: 4.70106, sizeKm: 25, rotationDeg: 0 })).toBe(11)
  })

  /** No zoom can need ≤ 0 tiles — a box is at least 1×1 — so the loop runs out at z = 1 and the
   *  caller gets zoom 0, the whole world in one tile, rather than an undefined. */
  it('[Ruling 7] returns zoom 0 when no zoom fits the tile budget', () => {
    expect(textureZoom({ lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 }, 0)).toBe(0)
  })
})
