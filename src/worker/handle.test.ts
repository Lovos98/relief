import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { expectOriginsAgree, isClosed, parseStl, signedVolume, volumeBelowBase } from '../../test/stl-utils'
import { buildRelief } from '../core/relief'
import type { Raster } from '../core/types'
import { handle, transferables } from './handle'

const raster = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
const params = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }
const one = { cols: 1, rows: 1, tileWidthMM: 2, tileDepthMM: 2 }
const asBuffer = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer

describe('worker handle()', () => {
  it('builds geometry with contours and echoes the request id', () => {
    const res = handle({ type: 'build', id: 7, raster, params })
    expect(res.type).toBe('built')
    if (res.type !== 'built') return
    expect(res.id).toBe(7)
    expect(res.geometry.plateauCount).toBe(4)
    expect(res.geometry.positions.length % 3).toBe(0)
    expect(res.geometry.contours).toBeInstanceOf(Float32Array)
    const t = transferables(res)
    expect(t).toHaveLength(4)
    expect(t[0]).toBe(res.geometry.positions.buffer)
    expect(t[1]).toBe(res.geometry.indices.buffer)
    expect(t[2]).toBe(res.geometry.uvs.buffer)
    expect(t[3]).toBe(res.geometry.contours.buffer)
  })
  it('[§5 UC9] a one-tile plan exports a single .stl named after the request', () => {
    const res = handle({ type: 'export', id: 8, raster, params, name: 'leuven', plan: one })
    expect(res.type).toBe('exported')
    if (res.type !== 'exported') return
    expect(res.filename).toBe('leuven.stl')
    expect(parseStl(res.file).count).toBeGreaterThan(0)
    const t = transferables(res)
    expect(t).toHaveLength(1)
    expect(t[0]).toBe(res.file)
  })
  it('[§5 UC9] a 2 × 2 plan exports a zip of compass-named tiles that are closed and sum to the whole volume', () => {
    // 4×4 ramp rising east and north; every tile shares the global hMin (Task 3), so the tiles line up
    const r: Raster = { data: new Float32Array(16), width: 4, height: 4 }
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) r.data[y * 4 + x] = 10 * x + 40 * (3 - y)
    const plan = { cols: 2, rows: 2, tileWidthMM: 2, tileDepthMM: 2 }
    const progress: [number, number][] = []
    const res = handle({ type: 'export', id: 9, raster: r, params, name: 'leuven', plan }, (done, total) => progress.push([done, total]))
    if (res.type !== 'exported') throw new Error(res.type)
    expect(res.filename).toBe('leuven.zip')
    expect(progress).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]])
    const files = unzipSync(new Uint8Array(res.file))
    expect(Object.keys(files).sort()).toEqual(['leuven-ne.stl', 'leuven-nw.stl', 'leuven-se.stl', 'leuven-sw.stl'])
    let sum = 0, sumBelow = 0
    for (const name of Object.keys(files)) {
      const g = parseStl(asBuffer(files[name]!))
      expect(isClosed(g.positions, g.indices), name).toBe(true)
      // Per tile, not just on the total: each tile carries its own bottom, and a sum can hide one
      // tile too heavy against another too light.
      expectOriginsAgree(g, name)
      sum += signedVolume(g.positions, g.indices)
      sumBelow += volumeBelowBase(g.positions, g.indices)
    }
    const whole = buildRelief(r, params).volumeMM3
    expect(sum).toBeCloseTo(whole, 3)
    expect(sumBelow).toBeCloseTo(whole, 3)
  })
  it('two builds in a row both return, in order', () => {
    const a = handle({ type: 'build', id: 1, raster, params })
    const b = handle({ type: 'build', id: 2, raster, params: { ...params, stepM: 20 } })
    expect([a.id, b.id]).toEqual([1, 2])
    if (a.type === 'built' && b.type === 'built') expect(b.geometry.plateauCount).toBeLessThan(a.geometry.plateauCount)
  })
})
