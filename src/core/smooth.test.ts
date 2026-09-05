import { describe, expect, it } from 'vitest'
import { gaussianBlur } from './smooth'

const raster = (w: number, h: number, f: (x: number, y: number) => number) => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}

describe('gaussianBlur', () => {
  it('leaves a constant field unchanged', () => {
    const r = gaussianBlur(raster(9, 9, () => 42), 1.5)
    r.data.forEach((v) => expect(v).toBeCloseTo(42, 6))
  })
  it('sigma 0 returns an identical copy', () => {
    const src = raster(5, 5, (x, y) => x * y)
    const r = gaussianBlur(src, 0)
    expect(Array.from(r.data)).toEqual(Array.from(src.data))
    expect(r.data).not.toBe(src.data)
  })
  it('flattens a single spike and preserves its mass', () => {
    const src = raster(21, 21, (x, y) => (x === 10 && y === 10 ? 100 : 0))
    const r = gaussianBlur(src, 2)
    expect(r.data[10 * 21 + 10]!).toBeLessThan(10)
    const sum = r.data.reduce((a, b) => a + b, 0)
    expect(sum).toBeCloseTo(100, 0)
  })
})
