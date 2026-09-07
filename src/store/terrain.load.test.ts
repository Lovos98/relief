import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakePng, fakePngBytes, installImageStubs } from '../../test/browser-stubs'
import type { Mosaic } from '../core/types'
import { useSettings } from './settings'
import { TILE_URL } from './tiles'
import { useTerrain } from './terrain'
import { parseSettings } from './url'

/**
 * `load()` end to end against the real `fetchTile`, `decodeTerrarium` and `assembleMosaic`. Only
 * `fetch`, `createImageBitmap` and `OffscreenCanvas` are stubbed — platform, not domain.
 *
 * lon 0 / lat 0 sits exactly on a tile corner and `chooseZoom(0)` is 13, so the 45° box of a 1 km
 * region straddles that corner: tiles x 4095–4096, y 4095–4096. Four tiles, hand-checkable.
 */
const CENTRE = { lat: 0, lon: 0, sizeKm: 1 }
const REGION = { ...CENTRE, rotationDeg: 0 }
const Z = 13, X0 = 4095, Y0 = 4095, N = 4
const BYTES = fakePngBytes(256, 256) // 8 + 256*256*4 = 262152

/** Terrarium is `h = R*256 + G + B/256 − 32768`, so `R = 128, B = 0` leaves the height in G. */
const pngCache = new Map<number, ArrayBuffer>()
function heightPng(h: number): ArrayBuffer {
  const hit = pngCache.get(h)
  if (hit) return hit
  const made = fakePng(256, 256, () => [128, h, 0, 255])
  pngCache.set(h, made)
  return made
}

/** A distinct height per tile, so a height read back names the tile it came from. */
const heightOf = (x: number, y: number) => 100 + (x - X0) * 10 + (y - Y0)

/** The mosaic sample at the centre of the tile that was fetched as (x, y). */
const heightAt = (m: Mosaic, x: number, y: number) => m.data[((y - Y0) * 256 + 128) * m.width + (x - X0) * 256 + 128]

/** `reply` returns a constant tile height, or a `Response` to fail with. */
function stubFetch(reply: (z: number, x: number, y: number, attempt: number) => number | Response): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url)
    const m = /terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url)!
    const z = Number(m[1]), x = Number(m[2]), y = Number(m[3])
    const before = urls.filter((u) => u === url).length - 1
    const r = reply(z, x, y, before)
    return Promise.resolve(typeof r === 'number' ? new Response(heightPng(r), { status: 200 }) : r)
  })
  return urls
}

function ready() {
  const t = useTerrain.getState().terrain
  if (t.status !== 'ready') throw new Error(`terrain is ${t.status}, expected ready`)
  return t
}

describe('[§4.4] useTerrain.load', () => {
  beforeEach(() => {
    useSettings.setState({ ...parseSettings(''), region: REGION })
    useTerrain.setState({ terrain: { status: 'idle' }, dragOffsetMM: { x: 9, z: 9 }, buildError: 'stale' })
    installImageStubs()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('assembles the fetched tiles into the kept mosaic and reports what the load cost', async () => {
    const urls = stubFetch((_z, x, y) => heightOf(x, y))
    await useTerrain.getState().load(CENTRE)

    expect(urls).toHaveLength(N)
    expect(urls[0]).toBe(TILE_URL(Z, X0, Y0))
    const t = ready()
    expect({ tileCount: t.tileCount, bytes: t.bytes, missing: t.missing, partial: t.partial })
      .toEqual({ tileCount: N, bytes: N * BYTES, missing: 0, partial: false })
    expect({ width: t.mosaic.width, height: t.mosaic.height, x0: t.mosaic.x0, y0: t.mosaic.y0, z: t.mosaic.z })
      .toEqual({ width: 512, height: 512, x0: X0, y0: Y0, z: Z })
    /** Each tile's own height at its own place: a mosaic that transposed the tiles, or wrote them
     *  all to one corner, still has the right dimensions. */
    expect(heightAt(t.mosaic, X0, Y0)).toBeCloseTo(100, 3)
    expect(heightAt(t.mosaic, X0 + 1, Y0)).toBeCloseTo(110, 3)
    expect(heightAt(t.mosaic, X0, Y0 + 1)).toBeCloseTo(101, 3)
    expect(heightAt(t.mosaic, X0 + 1, Y0 + 1)).toBeCloseTo(111, 3)
    /** §4.3: the new relief is drawn at the origin, so the drag preview offset has done its job. */
    expect(useTerrain.getState().dragOffsetMM).toBeNull()
    /** A build error from the previous region is not news about this one. */
    expect(useTerrain.getState().buildError).toBeNull()
  })

  it('[§3.6] samples the mosaic onto the print grid and reports its extremes', async () => {
    stubFetch(() => 250)
    await useTerrain.getState().load(CENTRE)
    const t = ready()
    expect(t.raster.width).toBe(594)
    expect(t.raster.height).toBe(594)
    /** Every tile is 250 m, so every sample is 250 m: the decode, the assembly and the resample
     *  all preserved the value, and hMin and hMax are its extremes. */
    expect(t.hMin).toBeCloseTo(250, 3)
    expect(t.hMax).toBeCloseTo(250, 3)
    expect(Array.from(t.raster.data.subarray(0, 3))).toEqual([250, 250, 250])
  })

  it('counts progress up to the tile count while the load runs', async () => {
    stubFetch(() => 100)
    const seen: string[] = []
    /** The leading 'idle' is the buildError reset: clearing the previous region's build failure
     *  is the first thing a load does, before it knows anything about tiles. */
    const stop = useTerrain.subscribe((s) => {
      const t = s.terrain
      seen.push(t.status === 'loading' ? `loading ${t.done}/${t.total}` : t.status)
    })
    await useTerrain.getState().load(CENTRE)
    stop()
    expect(seen).toEqual(['idle', 'loading 0/4', 'loading 1/4', 'loading 2/4', 'loading 3/4', 'loading 4/4', 'ready'])
  })

  /** §4.4: sea and everything outside coverage answer 404. That is partial data — a hole in an
   *  otherwise usable relief — and the app says so instead of failing. */
  it('keeps a 404 tile as a counted hole and stays ready', async () => {
    const urls = stubFetch((_z, x, y) => (x === X0 + 1 && y === Y0 ? new Response('', { status: 404 }) : heightOf(x, y)))
    await useTerrain.getState().load(CENTRE)

    const t = ready()
    expect({ missing: t.missing, partial: t.partial, bytes: t.bytes, tileCount: t.tileCount })
      .toEqual({ missing: 1, partial: true, bytes: 3 * BYTES, tileCount: N })
    expect(heightAt(t.mosaic, X0 + 1, Y0)).toBe(0)
    expect(heightAt(t.mosaic, X0, Y0)).toBeCloseTo(100, 3)
    expect(urls).toHaveLength(N)
  })

  /** A tile that fails never reaches the map, so `assembleMosaic` already counts it as missing.
   *  Adding the caught failures on top would report two holes where there is one. */
  it('counts a tile that failed after retries once, not twice', async () => {
    vi.useFakeTimers()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const urls = stubFetch((_z, x, y) => (x === X0 && y === Y0 + 1 ? new Response('', { status: 500 }) : heightOf(x, y)))
    const p = useTerrain.getState().load(CENTRE)
    await vi.runAllTimersAsync()
    await p

    const t = ready()
    expect({ missing: t.missing, partial: t.partial, bytes: t.bytes }).toEqual({ missing: 1, partial: true, bytes: 3 * BYTES })
    expect(urls).toHaveLength(N + 2) // three good tiles once, the bad one three times
    expect(logged).toHaveBeenCalledTimes(1)
    expect(logged.mock.calls[0]?.[0]).toBe(`tile ${Z}/${X0}/${Y0 + 1} failed after retries`)
  })

  it('reports an error only when every tile is unreachable', async () => {
    vi.useFakeTimers()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const urls = stubFetch(() => new Response('', { status: 500 }))
    const p = useTerrain.getState().load(CENTRE)
    await vi.runAllTimersAsync()
    await p

    expect(useTerrain.getState().terrain).toEqual({ status: 'error', message: 'Could not reach the elevation service.' })
    expect(urls).toHaveLength(N * 3)
    expect(logged).toHaveBeenCalledTimes(N)
  })

  /** StrictMode double-invokes the mount effect and a second centre does not cancel the first, so
   *  a slower older load would otherwise land last and overwrite the newer mosaic for good. */
  it('lets only the newest load write, however late the older one finishes', async () => {
    const gates: ((r: Response) => void)[] = []
    const urls: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      urls.push(url)
      return new Promise<Response>((resolve) => gates.push(resolve))
    })

    const older = useTerrain.getState().load(CENTRE)
    const newer = useTerrain.getState().load(CENTRE)
    expect(gates).toHaveLength(2 * N)

    for (let i = N; i < 2 * N; i++) gates[i]!(new Response(heightPng(200), { status: 200 }))
    await newer
    expect(ready().hMin).toBeCloseTo(200, 3)

    for (let i = 0; i < N; i++) gates[i]!(new Response(heightPng(100), { status: 200 }))
    await older
    /** The older load's tiles arrived last and were dropped: 100 m never lands. */
    expect(ready().hMin).toBeCloseTo(200, 3)
    expect(useTerrain.getState().terrain.status).toBe('ready')
  })
})

describe('useTerrain.retry', () => {
  beforeEach(() => {
    useSettings.setState({ ...parseSettings(''), region: REGION })
    useTerrain.setState({ terrain: { status: 'idle' } })
    installImageStubs()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** Retry re-reads the settings, it does not replay the centre the last load was given: after a
   *  failure the user's next move is usually to change the region, and a retry pinned to the old
   *  one would re-run the impossible load. */
  it('[§4.4] loads the region the settings hold now, not the one that failed', async () => {
    const urls = stubFetch(() => 100)
    await useTerrain.getState().load(CENTRE)
    expect(urls.every((u) => u.includes(`/terrarium/${Z}/`))).toBe(true)

    /** lat 60 needs one zoom less for the same ground resolution, so the new tiles are z12. */
    useSettings.setState({ region: { lat: 60, lon: 0, sizeKm: 1, rotationDeg: 0 } })
    const before = urls.length
    useTerrain.getState().retry()
    await vi.waitFor(() => expect(urls.length).toBeGreaterThan(before))
    await vi.waitFor(() => expect(useTerrain.getState().terrain.status).toBe('ready'))
    expect(urls.slice(before).every((u) => u.includes('/terrarium/12/'))).toBe(true)
  })
})
