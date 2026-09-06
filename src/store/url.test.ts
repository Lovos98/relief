import { describe, expect, it } from 'vitest'
import { DEFAULTS } from '../core/settings'
import { parseSettings, serializeSettings } from './url'

describe('settings ↔ URL', () => {
  it('[§4.1] empty search yields the Leuven defaults', () => {
    expect(parseSettings('')).toEqual(DEFAULTS)
    expect(parseSettings('?')).toEqual(DEFAULTS)
  })
  it('[§5 UC10] round-trips every field, custom bed and override included', () => {
    const s = {
      region: { lat: 46.5, lon: 7.75, sizeKm: 12, rotationDeg: 30 },
      relief: { stepM: 25, plateMM: 4, baseMM: 2, smoothSigma: 1 },
      print: { footprintMM: 210, bed: { preset: 'custom' as const, widthMM: 300, depthMM: 200 }, marginMM: 8, tilesOverride: { cols: 3, rows: 2 } },
      view: { texture: 'plain' as const, contours: false, cuts: true },
    }
    expect(parseSettings(serializeSettings(s))).toEqual(s)
  })
  it('round-trips a preset bed without writing its dimensions', () => {
    const url = serializeSettings(DEFAULTS)
    expect(url).toContain('bed=x1')
    expect(url).not.toContain('bedw')
    expect(url).not.toContain('tiles=')
    expect(parseSettings(url)).toEqual(DEFAULTS)
  })
  it('[§5 UC12] clamps size to 1–25 and ignores garbage', () => {
    expect(parseSettings('?size=99').region.sizeKm).toBe(25)
    expect(parseSettings('?size=0.2').region.sizeKm).toBe(1)
    expect(parseSettings('?step=banana').relief.stepM).toBe(DEFAULTS.relief.stepM)
  })
  it('clamps the print values', () => {
    const p = parseSettings('?bed=custom&bedw=10&bedd=5000&margin=50&tiles=99x0').print
    expect(p.bed).toEqual({ preset: 'custom', widthMM: 100, depthMM: 1000 })
    expect(p.marginMM).toBe(20)
    expect(p.tilesOverride).toEqual({ cols: 20, rows: 1 })
  })
  it('a preset bed ignores bedw/bedd; an unknown preset falls back to the default', () => {
    expect(parseSettings('?bed=mk4&bedw=999').print.bed).toEqual({ preset: 'mk4', widthMM: 250, depthMM: 210 })
    expect(parseSettings('?bed=banana').print.bed).toEqual(DEFAULTS.print.bed)
    // `'constructor' in BED_PRESETS` is true — a prototype key must not pass as a preset and leave the bed without dimensions.
    expect(parseSettings('?bed=constructor').print.bed).toEqual(DEFAULTS.print.bed)
  })
  it('a malformed tiles value is no override', () => {
    expect(parseSettings('?tiles=3x').print.tilesOverride).toBeUndefined()
    expect(parseSettings('?tiles=axb').print.tilesOverride).toBeUndefined()
  })
  it('view flags read 1/0 and fall back on anything else', () => {
    expect(parseSettings('?contours=0&cuts=1').view).toEqual({ texture: 'map', contours: false, cuts: true })
    expect(parseSettings('?contours=yes').view.contours).toBe(DEFAULTS.view.contours)
  })
  it('empty values fall back to defaults', () => {
    expect(parseSettings('?lat=&lon=&size=&step=&bed=&margin=')).toEqual(DEFAULTS)
  })
  it('serialises coordinates to 6 decimals', () => {
    expect(serializeSettings(DEFAULTS)).toContain('lat=50.883073')
    expect(serializeSettings(DEFAULTS)).toContain('lon=4.701060')
  })
})

describe('[§4.1] tex', () => {
  it('defaults to map, round-trips plain, and ignores junk', () => {
    expect(parseSettings('').view.texture).toBe('map')
    expect(parseSettings('?tex=plain').view.texture).toBe('plain')
    expect(parseSettings('?tex=shiny').view.texture).toBe('map')
    const s = parseSettings('?tex=plain')
    expect(serializeSettings(s)).toContain('&contours=1&cuts=0&tex=plain')
    expect(parseSettings(serializeSettings(s)).view.texture).toBe('plain')
  })
})
