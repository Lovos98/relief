import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakePng, installImageStubs } from '../../test/browser-stubs'
import { PLAIN_TINT } from '../core/texture'
import { loadMosaic, OSM_URL } from './texture'

/** `textureZoom` picks the deepest zoom whose 45° box needs ≤ 36 tiles. For this region that is
 *  z12 and tiles x 2046–2049, y 2046–2049: a 4 × 4 box, so the mosaic is 1024 × 1024. */
const REGION = { lat: 0, lon: 0, sizeKm: 25, rotationDeg: 0 }
const Z = 12, X0 = 2046, Y0 = 2046, COLS = 4, ROWS = 4, N = COLS * ROWS

/** `#d9d4c3` — what an unmapped patch is painted, and what a hole must still read as. */
const TINT = [217, 212, 195, 255]

/** One flat colour per tile, so a texel's colour names the tile it came from and the stitch
 *  offsets are what the assertions are reading. */
const colourOf = (x: number, y: number) => [(x - X0) * 10, (y - Y0) * 10, 7, 255] as const
const PNG = new Map<string, ArrayBuffer>()
for (let y = Y0; y < Y0 + ROWS; y++) {
  for (let x = X0; x < X0 + COLS; x++) PNG.set(`${x}/${y}`, fakePng(256, 256, () => colourOf(x, y)))
}

/** The texel at the centre of the tile that was fetched as (x, y). */
function texelAt(m: { data: Uint8ClampedArray; width: number }, x: number, y: number): number[] {
  const px = (x - X0) * 256 + 128, py = (y - Y0) * 256 + 128
  const o = (py * m.width + px) * 4
  return Array.from(m.data.subarray(o, o + 4))
}

/** `reply` decides per tile and per attempt; the returned array records every request. */
function stubFetch(reply: (x: number, y: number, attempt: number) => Response | 'png'): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    urls.push(url)
    const m = /\/\d+\/(\d+)\/(\d+)\.png$/.exec(url)!
    const tx = Number(m[1]), ty = Number(m[2])
    const before = urls.filter((u) => u === url).length - 1
    const r = reply(tx, ty, before)
    return Promise.resolve(r === 'png' ? new Response(PNG.get(`${tx}/${ty}`)!, { status: 200 }) : r)
  })
  return urls
}

describe('[§5 UC7] loadMosaic', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('builds the documented OSM URL', () => {
    expect(OSM_URL(12, 2101, 1373)).toBe('https://tile.openstreetmap.org/12/2101/1373.png')
  })

  it('stitches every tile at its own offset and reports the box it fetched', async () => {
    installImageStubs()
    const urls = stubFetch(() => 'png')
    const m = await loadMosaic(REGION)
    expect({ width: m.width, height: m.height, x0: m.x0, y0: m.y0, z: m.z }).toEqual({ width: 1024, height: 1024, x0: X0, y0: Y0, z: Z })
    expect(urls).toHaveLength(N)
    /** All four corners of the box: an offset that swapped x and y, or dropped the tile origin,
     *  survives a single-tile check but not this one. */
    expect(texelAt(m, X0, Y0)).toEqual([0, 0, 7, 255])
    expect(texelAt(m, X0 + 3, Y0)).toEqual([30, 0, 7, 255])
    expect(texelAt(m, X0, Y0 + 3)).toEqual([0, 30, 7, 255])
    expect(texelAt(m, X0 + 3, Y0 + 3)).toEqual([30, 30, 7, 255])
  })

  /** A hole stays a hole: the tint is the honest "no map data here", and it must not cost retries. */
  it('paints a 404 tile with the plain tint and keeps the rest of the map', async () => {
    installImageStubs()
    const urls = stubFetch((x, y) => (x === X0 + 1 && y === Y0 + 2 ? new Response('', { status: 404 }) : 'png'))
    const m = await loadMosaic(REGION)
    expect(texelAt(m, X0 + 1, Y0 + 2)).toEqual(TINT)
    expect(texelAt(m, X0 + 1, Y0 + 1)).toEqual([10, 10, 7, 255])
    expect(urls).toHaveLength(N)
    expect(PLAIN_TINT).toBe('#d9d4c3')
  })

  /** Every tile missing is not a map with holes, it is no map at all — uploaded, it renders as a
   *  convincing blank sheet the user cannot tell from a dead tile server. */
  it('throws when every tile is missing rather than returning a blank sheet', async () => {
    installImageStubs()
    stubFetch(() => new Response('', { status: 404 }))
    await expect(loadMosaic(REGION)).rejects.toThrow(`osm: all ${N} texture tiles missing at z${Z}`)
  })

  it('retries a failing tile twice, then leaves a tinted hole and names it once', async () => {
    vi.useFakeTimers()
    installImageStubs()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const urls = stubFetch((x, y) => (x === X0 + 2 && y === Y0 + 1 ? new Response('', { status: 500 }) : 'png'))
    const p = loadMosaic(REGION)
    await vi.runAllTimersAsync()
    const m = await p
    expect(texelAt(m, X0 + 2, Y0 + 1)).toEqual(TINT)
    /** Fifteen good tiles once each, the bad one three times. */
    expect(urls).toHaveLength(N + 2)
    expect(logged).toHaveBeenCalledTimes(1)
    expect(logged.mock.calls[0]?.[0]).toBe(`osm ${Z}/${X0 + 2}/${Y0 + 1} failed after retries`)
  })

  it('keeps the tile a later attempt delivers', async () => {
    vi.useFakeTimers()
    installImageStubs()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const urls = stubFetch((x, y, attempt) => (x === X0 + 2 && y === Y0 + 1 && attempt === 0 ? new Response('', { status: 503 }) : 'png'))
    const p = loadMosaic(REGION)
    await vi.runAllTimersAsync()
    const m = await p
    expect(texelAt(m, X0 + 2, Y0 + 1)).toEqual([20, 10, 7, 255])
    expect(urls).toHaveLength(N + 1)
    expect(logged).not.toHaveBeenCalled()
  })
})
