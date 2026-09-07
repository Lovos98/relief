import { afterEach, describe, expect, it, vi } from 'vitest'
import { NOMINATIM_URL, parsePlaces, search, throttle } from './nominatim'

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

/** `fetch` is a platform global; `search` itself is the real function, gate included. */
describe('[§4.4] nominatim search', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function stubFetch(reply: (q: string) => Response): { url: string; init: RequestInit }[] {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return Promise.resolve(reply(new URL(url).searchParams.get('q') ?? ''))
    })
    return calls
  }

  it('asks for JSON at the documented URL and returns the parsed rows', async () => {
    vi.useFakeTimers()
    const calls = stubFetch(() => new Response(JSON.stringify([
      { lat: '50.879', lon: '4.7011', display_name: 'Leuven, Vlaams-Brabant, België' },
      { lat: '95', lon: '4.6', display_name: 'off the map' },
    ]), { status: 200 }))
    const p = search('Leuven, BE')
    await vi.runAllTimersAsync()
    /** Parsed, not passed through: the out-of-range row is dropped on the way out of `search`. */
    await expect(p).resolves.toEqual([{ lat: 50.879, lon: 4.7011, name: 'Leuven, Vlaams-Brabant, België' }])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(NOMINATIM_URL('Leuven, BE'))
    expect(calls[0]!.init).toEqual({ headers: { Accept: 'application/json' } })
  })

  it('turns a non-2xx into an error carrying the status', async () => {
    vi.useFakeTimers()
    stubFetch(() => new Response('', { status: 429 }))
    const p = search('Leuven')
    const settled = expect(p).rejects.toThrow('Search failed (429)')
    await vi.runAllTimersAsync()
    await settled
  })

  /** Nominatim's policy is at most one request per second and the gate is page-wide, so a second
   *  search must not leave for the network in the same breath as the first. Exceeding the policy
   *  gets the whole app blocked, which no UI state would ever reveal.
   *
   *  Held-versus-sent, not the exact millisecond: the module-level gate captured the real
   *  `Date.now` when it was created at import, so its clock is not the fake one and the boundary
   *  would drift. The gap itself is pinned above, on `throttle`. */
  it('[Ruling 2] holds a second search behind the gate instead of firing it at once', async () => {
    vi.useFakeTimers()
    const calls = stubFetch(() => new Response('[]', { status: 200 }))
    const first = search('a')
    await vi.runAllTimersAsync()
    await first
    expect(calls).toHaveLength(1)

    const second = search('b')
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    await second
    expect(calls).toHaveLength(2)
  })
})
