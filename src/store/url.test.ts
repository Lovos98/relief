import { describe, expect, it } from 'vitest'
import { DEFAULTS, parseSettings, serializeSettings } from './url'

describe('settings ↔ URL', () => {
  it('empty search yields the Leuven defaults', () => {
    expect(parseSettings('')).toEqual(DEFAULTS)
    expect(parseSettings('?')).toEqual(DEFAULTS)
  })
  it('round-trips every field', () => {
    const s = { region: { lat: 46.5, lon: 7.75, sizeKm: 12, rotationDeg: 30 }, relief: { stepM: 25, plateMM: 4, baseMM: 2, smoothSigma: 1 }, footprintMM: 210 }
    expect(parseSettings(serializeSettings(s))).toEqual(s)
  })
  it('clamps size to 1–25 and ignores garbage', () => {
    expect(parseSettings('?size=99').region.sizeKm).toBe(25)
    expect(parseSettings('?size=0.2').region.sizeKm).toBe(1)
    expect(parseSettings('?step=banana').relief.stepM).toBe(DEFAULTS.relief.stepM)
  })
  it('empty values fall back to defaults', () => {
    expect(parseSettings('?lat=&lon=&size=&step=')).toEqual(DEFAULTS)
  })
  it('serialises coordinates to 6 decimals', () => {
    expect(serializeSettings(DEFAULTS)).toContain('lat=50.883073')
    expect(serializeSettings(DEFAULTS)).toContain('lon=4.701060')
  })
})
