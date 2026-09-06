import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULTS } from '../core/settings'
import { useSettings } from './settings'
import { parseSettings } from './url'

// Node environment: no window, so the debounced replaceState write-back never runs here. It is covered by E2E.
describe('settings store merge', () => {
  beforeEach(() => useSettings.setState(parseSettings('')))

  it('patching one relief field leaves the others alone', () => {
    useSettings.getState().set({ relief: { stepM: 20 } })
    const { relief } = useSettings.getState()
    expect(relief).toEqual({ ...DEFAULTS.relief, stepM: 20 })
  })
  it('patching the region size keeps the coordinates', () => {
    useSettings.getState().set({ region: { sizeKm: 12 } })
    expect(useSettings.getState().region).toEqual({ ...DEFAULTS.region, sizeKm: 12 })
  })
  it('patching the margin keeps footprint and bed; clearing the override removes it', () => {
    useSettings.getState().set({ print: { tilesOverride: { cols: 3, rows: 3 } } })
    useSettings.getState().set({ print: { marginMM: 8 } })
    expect(useSettings.getState().print).toEqual({ ...DEFAULTS.print, marginMM: 8, tilesOverride: { cols: 3, rows: 3 } })
    useSettings.getState().set({ print: { tilesOverride: undefined } })
    expect(useSettings.getState().print.tilesOverride).toBeUndefined()
  })
  it('patching one view flag keeps the other', () => {
    useSettings.getState().set({ view: { cuts: true } })
    expect(useSettings.getState().view).toEqual({ ...DEFAULTS.view, cuts: true })
  })

  // App.tsx refetches on region identity and resamples on print-derived values. A new object here means every step change redownloads the tiles.
  it('[§5 UC6] a relief patch keeps the region, print and view object identities', () => {
    const { region, print, view } = useSettings.getState()
    useSettings.getState().set({ relief: { stepM: 20 } })
    const s = useSettings.getState()
    expect(s.region).toBe(region)
    expect(s.print).toBe(print)
    expect(s.view).toBe(view)
  })
  it('a print patch keeps the relief object identity', () => {
    const before = useSettings.getState().relief
    useSettings.getState().set({ print: { marginMM: 8 } })
    expect(useSettings.getState().relief).toBe(before)
  })
})
