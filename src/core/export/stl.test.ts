import { describe, expect, it } from 'vitest'
import { expectVolume, isClosed, parseStl, signedVolume } from '../../../test/stl-utils'
import { buildRelief } from '../relief'
import { toStl } from './stl'

const raster = (w: number, h: number, f: (x: number, y: number) => number) => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}

describe('toStl', () => {
  const g = buildRelief(raster(5, 5, (x, y) => 10 * Math.min(x, y, 4 - x, 4 - y)), { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 })
  const buf = toStl(g, 'relief')

  it('writes an 80-byte header, a count and 50 bytes per triangle', () => {
    expect(buf.byteLength).toBe(84 + (g.indices.length / 3) * 50)
    expect(new TextDecoder().decode(new Uint8Array(buf, 0, 6))).toBe('relief')
  })
  it('round-trips into a closed mesh with the same volume', () => {
    const back = parseStl(buf)
    expect(back.count).toBe(g.indices.length / 3)
    expect(isClosed(back.positions, back.indices)).toBe(true)
    expectVolume(back, signedVolume(g.positions, g.indices), 3)
  })
  it('writes unit normals that agree with the winding', () => {
    const view = new DataView(buf)
    const ny = view.getFloat32(84 + 4, true)   // first triangle is a top face → normal +Y
    expect(ny).toBeCloseTo(1, 5)
    const lengths = new Set<string>()
    for (let t = 0; t < g.indices.length / 3; t++) {
      const o = 84 + t * 50
      const n = Math.hypot(view.getFloat32(o, true), view.getFloat32(o + 4, true), view.getFloat32(o + 8, true))
      lengths.add(n.toFixed(5))
    }
    expect([...lengths]).toEqual(['1.00000'])
  })
  it('writes a zero normal, never NaN, for a degenerate triangle', () => {
    // Two zero-area triangles: three collinear vertices, then three coincident ones. Both have a
    // (0,0,0) cross product, and dividing by its length would write NaN into the normal — a slicer
    // reads that as a corrupt facet. The `|| 1` makes it 0/1 instead.
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 3, 3, 3, 3, 3, 3, 3, 3])
    const indices = new Uint32Array([0, 1, 2, 3, 4, 5])
    const view = new DataView(toStl({ positions, indices }))
    expect(view.getUint32(80, true)).toBe(2)
    for (const t of [0, 1]) {
      const o = 84 + t * 50
      const n = [view.getFloat32(o, true), view.getFloat32(o + 4, true), view.getFloat32(o + 8, true)]
      expect(n.every(Number.isFinite)).toBe(true)
      expect(n).toEqual([0, 0, 0])
    }
  })
  it('truncates the header to 80 bytes, not 80 code units', () => {
    const wide = toStl(g, 'é'.repeat(50))   // 100 bytes encoded; slicing code units would overrun the header
    expect(wide.byteLength).toBe(84 + (g.indices.length / 3) * 50)
    expect(new TextDecoder().decode(new Uint8Array(wide, 0, 80))).toBe('é'.repeat(40))
    expect(new DataView(wide).getUint32(80, true)).toBe(g.indices.length / 3)
  })
})
