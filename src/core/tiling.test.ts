import { describe, expect, it } from 'vitest'
import { DEFAULTS, type PrintSettings } from './settings'
import { prepare } from './relief'
import { cropPrepared, gridSize, lcm, tilePlan, tileSuffix } from './tiling'
import type { Raster } from './types'

const print = (over: Partial<PrintSettings> = {}): PrintSettings => ({ ...DEFAULTS.print, ...over })
const bed = (widthMM: number, depthMM: number) => ({ preset: 'custom' as const, widthMM, depthMM })
const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('tilePlan', () => {
  it('[§4.2] A3 on every preset bed with a 5 mm margin is 2 × 2', () => {
    for (const [w, d] of [[180, 180], [256, 256], [256, 256], [250, 210]]) {   // a1mini, a1, x1, mk4
      expect(tilePlan(print({ bed: bed(w!, d!) })), `${w}×${d}`).toEqual({ cols: 2, rows: 2, tileWidthMM: 148.5, tileDepthMM: 148.5 })
    }
  })
  it('[§4.2] A4 on the X1 is one tile', () => {
    expect(tilePlan(print({ footprintMM: 210 }))).toEqual({ cols: 1, rows: 1, tileWidthMM: 210, tileDepthMM: 210 })
  })
  it('[§4.2] a non-square bed gives a non-square plan', () => {
    expect(tilePlan(print({ footprintMM: 420, bed: bed(250, 210) }))).toEqual({ cols: 2, rows: 3, tileWidthMM: 210, tileDepthMM: 140 })
  })
  it('[§4.2] an override is honoured only at or above the derived plan', () => {
    expect(tilePlan(print({ tilesOverride: { cols: 3, rows: 3 } })).cols).toBe(3)
    expect(tilePlan(print({ tilesOverride: { cols: 3, rows: 3 } })).tileWidthMM).toBe(99)
    expect(tilePlan(print({ tilesOverride: { cols: 1, rows: 1 } }))).toEqual(tilePlan(print()))
    expect(tilePlan(print({ tilesOverride: { cols: 3, rows: 1 } }))).toEqual(tilePlan(print()))
  })
  it('[§4.2] an exact fit in decimals is not one tile too many', () => {
    const plan = tilePlan(print({ footprintMM: 298.8, bed: bed(100, 100), marginMM: 0.2 }))   // 298.8 / 99.6 = 3, in float 3.0000000000000004
    expect(plan).toMatchObject({ cols: 3, rows: 3 })
    expect(plan.tileWidthMM).toBeCloseTo(99.6, 9)
  })
  it('refuses a margin that leaves no bed', () => {
    expect(() => tilePlan(print({ bed: bed(100, 100), marginMM: 50 }))).toThrow(/usable/)
  })
})

describe('gridSize', () => {
  it('[§3.6] stays 594 for 1×1, 2×2 and 3×2; rounds to the nearest multiple otherwise', () => {
    const plan = (cols: number, rows: number) => ({ cols, rows, tileWidthMM: 297 / cols, tileDepthMM: 297 / rows })
    expect(gridSize(297, 0.5, plan(1, 1))).toBe(594)
    expect(gridSize(297, 0.5, plan(2, 2))).toBe(594)
    expect(gridSize(297, 0.5, plan(3, 2))).toBe(594)   // lcm 6
    expect(gridSize(297, 0.5, plan(4, 1))).toBe(596)   // 148.5 → 149 per tile
    expect(gridSize(297, 0.5, plan(5, 3))).toBe(600)   // lcm 15, 39.6 → 40
    expect(gridSize(210, 0.5, plan(1, 1))).toBe(420)
  })
  it('never drops below one lcm unit', () => {
    expect(gridSize(1, 0.5, { cols: 7, rows: 3, tileWidthMM: 1, tileDepthMM: 1 })).toBe(21)
  })
  it('lcm', () => {
    expect(lcm(2, 2)).toBe(2); expect(lcm(3, 2)).toBe(6); expect(lcm(4, 6)).toBe(12); expect(lcm(1, 5)).toBe(5)
  })
})

describe('cropPrepared', () => {
  // 4×4 ramp rising eastwards and northwards: value = 10·x + 40·(3 − y) → plateaus 0..15
  const prep = prepare(raster(4, 4, (x, y) => 10 * x + 40 * (3 - y)), P)
  const plan = { cols: 2, rows: 2, tileWidthMM: 2, tileDepthMM: 2 }

  it('[§5 UC9] row 0 is the south: the sw tile holds the raster’s bottom-left cells', () => {
    const sw = cropPrepared(prep, plan, { col: 0, row: 0 })
    expect(sw.raster).toMatchObject({ width: 2, height: 2 })
    expect(Array.from(sw.raster.data)).toEqual([40, 50, 0, 10])           // raster rows 2–3, cols 0–1
    expect(Array.from(sw.plateaus)).toEqual([4, 5, 0, 1])
  })
  it('the ne tile keeps the global hMin, hMax and plateau count', () => {
    const ne = cropPrepared(prep, plan, { col: 1, row: 1 })
    expect(Array.from(ne.raster.data)).toEqual([140, 150, 100, 110])
    expect(Array.from(ne.plateaus)).toEqual([14, 15, 10, 11])
    expect(ne).toMatchObject({ hMin: prep.hMin, hMax: prep.hMax, plateauCount: 16 })
  })
  it('[§5 UC9] the se tile is east and south: col 1, row 0', () => {
    const se = cropPrepared(prep, plan, { col: 1, row: 0 })
    expect(Array.from(se.raster.data)).toEqual([60, 70, 20, 30])           // raster rows 2–3, cols 2–3
    expect(Array.from(se.plateaus)).toEqual([6, 7, 2, 3])
  })
  it('tiles partition the raster: every cell appears in exactly one tile', () => {
    const seen = new Float32Array(16)
    let n = 0
    for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
      const t = cropPrepared(prep, plan, { col, row })
      for (const v of t.raster.data) seen[n++] = v
    }
    expect(Array.from(seen).sort((a, b) => a - b)).toEqual(Array.from(prep.raster.data).sort((a, b) => a - b))
  })
  it('refuses a plan that does not divide the raster', () => {
    expect(() => cropPrepared(prep, { cols: 3, rows: 1, tileWidthMM: 1, tileDepthMM: 4 }, { col: 0, row: 0 })).toThrow(/split/)
  })
})

describe('tileSuffix', () => {
  const plan = (cols: number, rows: number) => ({ cols, rows, tileWidthMM: 1, tileDepthMM: 1 })
  it('[§5 UC9] 1×1 has no suffix', () => expect(tileSuffix(plan(1, 1), { col: 0, row: 0 })).toBe(''))
  it('[§5 UC9] 2×2 uses compass names, row 0 south', () => {
    expect(tileSuffix(plan(2, 2), { col: 0, row: 0 })).toBe('sw')
    expect(tileSuffix(plan(2, 2), { col: 1, row: 0 })).toBe('se')
    expect(tileSuffix(plan(2, 2), { col: 0, row: 1 })).toBe('nw')
    expect(tileSuffix(plan(2, 2), { col: 1, row: 1 })).toBe('ne')
  })
  it('[§5 UC9] larger plans use r{row}c{col}, 1-based, row 1 south', () => {
    expect(tileSuffix(plan(3, 2), { col: 0, row: 0 })).toBe('r1c1')
    expect(tileSuffix(plan(3, 2), { col: 2, row: 1 })).toBe('r2c3')
    expect(tileSuffix(plan(2, 1), { col: 1, row: 0 })).toBe('r1c2')
  })
})
