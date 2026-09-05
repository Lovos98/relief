import { describe, expect, it } from 'vitest'
import { parseStl } from '../../test/stl-utils'
import { handle, transferables } from './handle'

const raster = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
const params = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('worker handle()', () => {
  it('builds geometry and echoes the request id', () => {
    const res = handle({ type: 'build', id: 7, raster, params })
    expect(res.type).toBe('built')
    if (res.type !== 'built') return
    expect(res.id).toBe(7)
    expect(res.geometry.plateauCount).toBe(4)
    expect(res.geometry.positions.length % 3).toBe(0)
    const t = transferables(res)
    expect(t).toHaveLength(3)
    expect(t[0]).toBe(res.geometry.positions.buffer)
    expect(t[1]).toBe(res.geometry.indices.buffer)
    expect(t[2]).toBe(res.geometry.uvs.buffer)
  })
  it('exports an STL buffer named after the request', () => {
    const res = handle({ type: 'export', id: 8, raster, params, name: 'leuven' })
    expect(res.type).toBe('exported')
    if (res.type !== 'exported') return
    expect(parseStl(res.stl).count).toBeGreaterThan(0)
    const t = transferables(res)
    expect(t).toHaveLength(1)
    expect(t[0]).toBe(res.stl)
  })
  it('two builds in a row both return, in order', () => {
    const a = handle({ type: 'build', id: 1, raster, params })
    const b = handle({ type: 'build', id: 2, raster, params: { ...params, stepM: 20 } })
    expect([a.id, b.id]).toEqual([1, 2])
    if (a.type === 'built' && b.type === 'built') expect(b.geometry.plateauCount).toBeLessThan(a.geometry.plateauCount)
  })
})
