import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULTS, LIMITS } from '../core/settings'
import { useSettings, useSettingsValue } from './settings'
import { parseSettings, serializeSettings } from './url'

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

/** The mini-map drag and the 3D drag both write a delta with no bound of their own, and the clamped steppers
 *  they replaced are gone. Past the ends of LIMITS every elevation tile 404s and Retry re-runs the same
 *  impossible region, so the store is the last place that can stop it. */
describe('settings store region clamp', () => {
  beforeEach(() => useSettings.setState(parseSettings('')))

  it('a latitude past the pole lands on the LIMITS bound', () => {
    useSettings.getState().set({ region: { lat: 89.5 } })
    expect(useSettings.getState().region.lat).toBe(LIMITS.lat[1])
    useSettings.getState().set({ region: { lat: -89.5 } })
    expect(useSettings.getState().region.lat).toBe(LIMITS.lat[0])
  })

  it('a longitude past the antimeridian lands on the LIMITS bound', () => {
    useSettings.getState().set({ region: { lon: 181.5 } })
    expect(useSettings.getState().region.lon).toBe(LIMITS.lon[1])
    useSettings.getState().set({ region: { lon: -181.5 } })
    expect(useSettings.getState().region.lon).toBe(LIMITS.lon[0])
  })

  it('an unclamped field of the same patch is still merged', () => {
    useSettings.getState().set({ region: { lat: 89.5, sizeKm: 12 } })
    expect(useSettings.getState().region).toEqual({ ...DEFAULTS.region, lat: LIMITS.lat[1], sizeKm: 12 })
  })

  /** §3.4: the URL is the whole state. `serializeSettings` writes the value the store kept and `parseSettings`
   *  clamps what it reads, so an unclamped write means a shared link reloads somewhere else than it was made. */
  it('[§3.4] a clamped write round-trips through the URL unchanged', () => {
    useSettings.getState().set({ region: { lat: 89.5, lon: 181.5 } })
    const kept = useSettings.getState()
    expect(parseSettings(serializeSettings(kept)).region).toEqual(kept.region)
  })
})

/** `window` is a platform global node does not have, so the two lines that own §3.4's write-back —
 *  the debounced `replaceState` and the one on load — are unreachable in the node environment
 *  until it is stubbed. The store itself is the real one. */
async function loadWithWindow(search: string) {
  const written: string[] = []
  vi.stubGlobal('window', {
    location: { search },
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: number) => clearTimeout(id),
    history: { replaceState: (_state: unknown, _title: string, url: string) => written.push(url) },
  })
  vi.resetModules()
  const mod = await import('./settings')
  return { written, store: mod.useSettings }
}

describe('settings store URL write-back', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** UC1: the URL is populated on load, not only after the first change — a link with two keys in
   *  it comes back as the whole state, so what the user copies is complete. */
  it('[§3.4] hydrates from the query string and writes the full state back on load', async () => {
    vi.useFakeTimers()
    const { written, store } = await loadWithWindow('?step=25&cuts=1')
    expect(store.getState().relief.stepM).toBe(25)
    expect(store.getState().view.cuts).toBe(true)
    expect(written).toEqual([serializeSettings(parseSettings('?step=25&cuts=1'))])
  })

  /** A stepper held down writes once, not once per keypress: `replaceState` per step would make the
   *  back button useless and thrash the history API. */
  it('[§3.4] debounces two rapid changes into one write carrying the last value', async () => {
    vi.useFakeTimers()
    const { written, store } = await loadWithWindow('')
    store.getState().set({ relief: { stepM: 20 } })
    store.getState().set({ relief: { stepM: 30 } })

    await vi.advanceTimersByTimeAsync(299)
    expect(written).toHaveLength(1) // still only the on-load write
    await vi.advanceTimersByTimeAsync(1)
    expect(written).toEqual([serializeSettings(parseSettings('')), serializeSettings(parseSettings('?step=30'))])
  })
})

/** `useSettingsValue` is what a component passes to `derive(settings)`. Rendered on the server there
 *  is one pass and no store subscription, which is all this line needs: what it selects, and what it
 *  leaves out. `renderToStaticMarkup` is React's own node renderer, not a double. */
describe('useSettingsValue', () => {
  it('[§4.2] selects the four settings slices and nothing else', () => {
    let seen: unknown
    const Probe = () => { seen = useSettingsValue(); return null }
    renderToStaticMarkup(createElement(Probe))
    expect(seen).toEqual({ region: DEFAULTS.region, relief: DEFAULTS.relief, print: DEFAULTS.print, view: DEFAULTS.view })
    /** `set` must not ride along: `derive` takes a Settings, and an action in that object turns
     *  every settings-shaped comparison in the panel into a mismatch. */
    expect(Object.keys(seen as object).sort()).toEqual(['print', 'region', 'relief', 'view'])
  })
})
