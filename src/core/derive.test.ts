import { describe, expect, it } from 'vitest'
import { derive, deriveFromGeometry } from './derive'
import { DEFAULTS, type Settings } from './settings'

const withPrint = (print: Partial<Settings['print']>): Settings => ({ ...DEFAULTS, print: { ...DEFAULTS.print, ...print } })

describe('derive', () => {
  it('[§4.2] Leuven defaults: 0.037125 mm/m, 1 : 26936, ×13.47, 2 × 2 on the X1, 594 cells of 0.5 mm', () => {
    const d = derive(DEFAULTS)
    expect(d.mmPerMeterXY).toBeCloseTo(0.037125, 9)
    expect(d.mmPerMeterZ).toBeCloseTo(0.5, 9)
    expect(d.exaggeration).toBeCloseTo(13.468, 3)
    expect(d.scale).toBe(26936)
    expect(d.plan).toEqual({ cols: 2, rows: 2, tileWidthMM: 148.5, tileDepthMM: 148.5 })
    expect(d.usableBedMM).toEqual({ w: 246, d: 246 })
    expect(d.gridN).toBe(594)
    expect(d.cellMM).toBeCloseTo(0.5, 9)
  })
  it('[§4.2] A4 is one tile of 420 cells', () => {
    const d = derive(withPrint({ footprintMM: 210 }))
    expect(d.plan.cols).toBe(1)
    expect(d.gridN).toBe(420)
    expect(d.scale).toBe(38095)   // 8000 m / 210 mm
  })
  it('[§3.6] a 4 × 2 override makes 596 cells of 0.4983 mm', () => {
    const d = derive(withPrint({ tilesOverride: { cols: 4, rows: 2 } }))
    expect(d.plan).toMatchObject({ cols: 4, rows: 2 })
    expect(d.gridN).toBe(596)
    expect(d.cellMM).toBeCloseTo(297 / 596, 9)
  })
})

describe('deriveFromGeometry', () => {
  it('[§4.2] total height = base + (plateaus − 1) · plate; PLA at 1.24 g/cm³', () => {
    const g = deriveFromGeometry(DEFAULTS, { plateauCount: 18, volumeMM3: 250_000 })
    expect(g.totalHeightMM).toBe(3 + 17 * 5)
    expect(g.volumeCM3).toBeCloseTo(250, 9)
    expect(g.weightG).toBeCloseTo(310, 9)
  })
})
