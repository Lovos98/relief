import { beforeEach, describe, expect, it } from 'vitest'
import { useSettings } from './settings'
import { DEFAULTS, parseSettings } from './url'

// Node environment: no window, so the debounced replaceState write-back never runs here. It is covered by E2E.
describe('settings store merge', () => {
  beforeEach(() => useSettings.setState(parseSettings('')))

  it('patching one relief field leaves the others alone', () => {
    useSettings.getState().set({ relief: { stepM: 20 } })
    const { relief } = useSettings.getState()
    expect(relief.stepM).toBe(20)
    expect(relief.plateMM).toBe(DEFAULTS.relief.plateMM)
    expect(relief.baseMM).toBe(DEFAULTS.relief.baseMM)
    expect(relief.smoothSigma).toBe(DEFAULTS.relief.smoothSigma)
  })

  it('patching the region size keeps the coordinates', () => {
    useSettings.getState().set({ region: { sizeKm: 12 } })
    const { region } = useSettings.getState()
    expect(region.sizeKm).toBe(12)
    expect(region.lat).toBe(DEFAULTS.region.lat)
    expect(region.lon).toBe(DEFAULTS.region.lon)
    expect(region.rotationDeg).toBe(DEFAULTS.region.rotationDeg)
  })
})
