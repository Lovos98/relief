import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseStl, triangleCount } from '../../../test/stl-utils'
import { buildRelief } from '../relief'
import type { Raster, ReliefParams } from '../types'
import { toStl } from './stl'
import { zipStls } from './zip'

const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }
const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const asBuffer = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer

describe('zipStls', () => {
  const a = buildRelief(raster(3, 3, (x) => 10 * x), P)
  const b = buildRelief(raster(2, 2, (x, y) => 10 * (x + y)), P)
  const stlA = toStl(a, 'x-sw'), stlB = toStl(b, 'x-se')

  it('[§5 UC9] a stored zip that unpacks to the same STL bytes under the given names', () => {
    const zip = zipStls([{ name: 'x-sw.stl', data: stlA }, { name: 'x-se.stl', data: stlB }])
    const view = new DataView(zip)
    expect(view.getUint32(0, true)).toBe(0x04034b50)   // local file header signature "PK\3\4"
    expect(view.getUint16(8, true)).toBe(0)            // compression method 0 = stored
    const files = unzipSync(new Uint8Array(zip))
    expect(Object.keys(files).sort()).toEqual(['x-se.stl', 'x-sw.stl'])
    expect(files['x-sw.stl']).toEqual(new Uint8Array(stlA))
    expect(parseStl(asBuffer(files['x-se.stl']!)).count).toBe(triangleCount(b))
  })
  it('refuses an empty list and duplicate names', () => {
    expect(() => zipStls([])).toThrow(/nothing/)
    expect(() => zipStls([{ name: 'a.stl', data: stlA }, { name: 'a.stl', data: stlB }])).toThrow(/duplicate/)
  })
})
