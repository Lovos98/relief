import { describe, expect, it } from 'vitest'
import { NOMINATIM_URL, parsePlaces, throttle } from './nominatim'

describe('[§4.4] nominatim', () => {
  it('builds the documented query', () => {
    expect(NOMINATIM_URL('Leuven, BE')).toBe('https://nominatim.openstreetmap.org/search?q=Leuven%2C%20BE&format=json&limit=5')
  })
  it('keeps well-formed rows, drops the rest, caps at five', () => {
    const rows = [
      { lat: '50.879', lon: '4.7011', display_name: 'Leuven, Vlaams-Brabant, België' },
      { lat: 'x', lon: '4.7', display_name: 'bad lat' },
      { lat: '50.9', lon: '4.6' },
      { lat: '95', lon: '4.6', display_name: 'off the map' },
      'not an object',
      ...Array.from({ length: 6 }, (_, k) => ({ lat: String(50 + k), lon: '4', display_name: `p${k}` })),
    ]
    const p = parsePlaces(rows)
    expect(p[0]).toEqual({ lat: 50.879, lon: 4.7011, name: 'Leuven, Vlaams-Brabant, België' })
    expect(p).toHaveLength(5)
    expect(parsePlaces({ not: 'an array' })).toEqual([])
  })
  it('rejects coordinates that are not a number or a numeric string', () => {
    // Number(''), Number(null), Number([]), Number(false) are all 0 — finite and inside
    // LIMITS — so raw coercion turns a junk row into a clickable result at Null Island.
    for (const bad of ['', '   ', null, [], false, undefined, {}]) {
      expect(parsePlaces([{ lat: bad, lon: bad, display_name: 'Null Island' }])).toEqual([])
      expect(parsePlaces([{ lat: 50.879, lon: bad, display_name: 'half bad' }])).toEqual([])
      expect(parsePlaces([{ lat: bad, lon: 4.7011, display_name: 'half bad' }])).toEqual([])
    }
    expect(parsePlaces([{ lat: 50.879, lon: 4.7011, display_name: 'numbers pass' }])).toEqual([{ lat: 50.879, lon: 4.7011, name: 'numbers pass' }])
    expect(parsePlaces([{ lat: '50.879', lon: '4.7011', display_name: 'numeric strings pass' }])).toEqual([{ lat: 50.879, lon: 4.7011, name: 'numeric strings pass' }])
  })
  it('[Ruling 2] spaces requests by at least the gap', async () => {
    const gate = throttle(40)
    const t0 = Date.now()
    await gate(); await gate(); await gate()
    expect(Date.now() - t0).toBeGreaterThanOrEqual(80)
  })
  it('[Ruling 2] concurrent callers queue instead of firing together', async () => {
    const gate = throttle(40)
    const t0 = Date.now()
    await Promise.all([gate(), gate(), gate()])
    expect(Date.now() - t0).toBeGreaterThanOrEqual(80)
  })
})
