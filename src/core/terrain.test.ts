import { describe, expect, it } from 'vitest'
import { decodeTerrarium } from './terrain'

function pixels(...px: [number, number, number][]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length * 4)
  px.forEach(([r, g, b], i) => { out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = 255 })
  return out
}

describe('decodeTerrarium', () => {
  it('decodes h = R*256 + G + B/256 - 32768', () => {
    const h = decodeTerrarium(pixels([0, 0, 0], [128, 0, 0], [128, 1, 0], [128, 0, 128], [129, 44, 64]), 5, 1)
    expect(Array.from(h)).toEqual([-32768, 0, 1, 0.5, 300.25])
  })
  it('keeps row-major order and size', () => {
    const h = decodeTerrarium(pixels([128, 0, 0], [128, 1, 0], [128, 2, 0], [128, 3, 0]), 2, 2)
    expect(h.length).toBe(4)
    expect(h[3]).toBe(3)
  })
  it('throws on a buffer one pixel short instead of decoding NaN', () => {
    const short = pixels([128, 0, 0], [128, 1, 0], [128, 2, 0], [128, 3, 0])
    expect(() => decodeTerrarium(short, 5, 1)).toThrow(/expected 20 bytes.*got 16/)
  })
  it('sizes the output from width*height, not from the buffer length', () => {
    const long = pixels([128, 0, 0], [128, 1, 0], [128, 2, 0], [128, 3, 0])
    const h = decodeTerrarium(long, 2, 1)
    expect(Array.from(h)).toEqual([0, 1])
  })
})
