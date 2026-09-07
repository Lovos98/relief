import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakePng, installImageStubs } from '../../test/browser-stubs'
import { regionTiles, tileToLonLat } from '../core/geo'
import { DEFAULTS } from '../core/settings'
import type { RgbaMosaic } from '../core/texture'
import type { Mosaic } from '../core/types'
import { useSettings } from './settings'
import { TEXTURE_N, useTerrain } from './terrain'
import { parseSettings } from './url'

const Z = 12

/** Leuven's 45°-safe fetch box, filled so a pixel's value *is* its column index. A resampled
 *  height therefore reads back the easting it was sampled at, which is what makes the rotation
 *  assertions below exact rather than eyeballed. */
function gradientMosaic(): Mosaic {
  const { x0, y0, x1, y1 } = regionTiles({ ...DEFAULTS.region, rotationDeg: 45 }, Z)
  const width = (x1 - x0 + 1) * 256
  const height = (y1 - y0 + 1) * 256
  const data = new Float32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = x
  return { data, width, height, x0, y0, z: Z }
}

function readyTerrain() {
  const t = useTerrain.getState().terrain
  if (t.status !== 'ready') throw new Error(`terrain is ${t.status}, expected ready`)
  return t
}

/** The default A3-on-an-X1 plan is 2 × 2, so lcm(2, 2) divides 594 and the cell is 0.5 mm exactly. */
const N = 594
const NW = 0, NE = N - 1, SW = (N - 1) * N

describe('useTerrain.resample', () => {
  beforeEach(() => {
    useSettings.setState(parseSettings(''))
    useTerrain.setState({
      terrain: {
        status: 'ready',
        mosaic: gradientMosaic(),
        raster: { data: new Float32Array(0), width: 0, height: 0 },
        hMin: 0, hMax: 0, tileCount: 0, bytes: 0, missing: 0, partial: false,
      },
    })
  })

  it('[§3.6] samples the kept mosaic onto the derived 594 × 594 print grid', () => {
    useTerrain.getState().resample()
    const { raster } = readyTerrain()
    expect(raster.width).toBe(N)
    expect(raster.height).toBe(N)
    expect(raster.data.length).toBe(N * N)
  })

  it('[§4.3] reports hMin and hMax as the extremes of the resampled raster', () => {
    useTerrain.getState().resample()
    const { raster, hMin, hMax } = readyTerrain()
    let lo = Infinity, hi = -Infinity
    for (const v of raster.data) { if (v < lo) lo = v; if (v > hi) hi = v }
    expect(hMin).toBe(lo)
    expect(hMax).toBe(hi)
  })

  it('[§7.1] lays the mosaic out west→east at rotation 0, with the west edge constant north to south', () => {
    useTerrain.getState().resample()
    const d = readyTerrain().raster.data
    expect(d[NW]!).toBeLessThan(d[NE]!)
    /** Same easting, opposite ends of the west edge: the gradient has no north component, so
     *  the two agree to well inside the bilinear tap's precision. */
    expect(Math.abs(d[NW]! - d[SW]!)).toBeLessThan(0.01)
  })

  it('[§3.6] does nothing before the first load — a step change with no terrain is not an error', () => {
    useTerrain.setState({ terrain: { status: 'idle' } })
    useTerrain.getState().resample()
    expect(useTerrain.getState().terrain).toEqual({ status: 'idle' })
  })

  it('[§5 UC5] turns the gradient a quarter turn at 90° and keeps the same mosaic — rotation never refetches', () => {
    const mosaic = readyTerrain().mosaic
    useTerrain.getState().resample()

    useSettings.getState().set({ region: { rotationDeg: 90 } })
    useTerrain.getState().resample()
    const d = readyTerrain().raster.data

    /** `resample.ts` rotates the sample point counter-clockwise, so at +90° a cell's easting
     *  depends on its row alone: the north edge is now constant and the gradient rises southward. */
    expect(Math.abs(d[NW]! - d[NE]!)).toBeLessThan(0.01)
    expect(d[SW]!).toBeGreaterThan(d[NW]!)

    expect(readyTerrain().mosaic).toBe(mosaic)
  })
})

/** Two z12 tiles side by side, left red and right blue — the `core/texture.test.ts` fixture,
 *  driven through the store so the colour tells you which side of the seam a texel sampled. */
function twoTiles(): RgbaMosaic {
  const data = new Uint8ClampedArray(512 * 256 * 4)
  for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) {
    const o = (y * 512 + x) * 4
    data[o] = x < 256 ? 255 : 0
    data[o + 2] = x < 256 ? 0 : 255
    data[o + 3] = 255
  }
  return { data, width: 512, height: 256, x0: 2101, y0: 1373, z: 12 }
}

describe('useTerrain.resampleTexture', () => {
  /** The shared edge of the two tiles, half a tile down: the region straddles it. */
  const seam = tileToLonLat(2102, 1373.5, 12)
  const region = { lat: seam.lat, lon: seam.lon, sizeKm: 2, rotationDeg: 0 }

  beforeEach(() => {
    useSettings.setState({ region })
    useTerrain.setState({ texture: { status: 'ready', mosaic: twoTiles(), rgba: null } })
  })

  it('[§5 UC7] resamples the kept mosaic west→east at 0° and north→south at 90° — rotation never refetches', () => {
    const mosaic = useTerrain.getState().texture.mosaic
    useTerrain.getState().resampleTexture(4)
    const a = useTerrain.getState().texture.rgba!
    expect(a.n).toBe(4)
    expect(Array.from(a.data.subarray(0, 4))).toEqual([255, 0, 0, 255])
    expect(Array.from(a.data.subarray(12, 16))).toEqual([0, 0, 255, 255])

    useSettings.setState({ region: { ...region, rotationDeg: 90 } })
    useTerrain.getState().resampleTexture(4)
    const b = useTerrain.getState().texture.rgba!
    /** A quarter turn puts the seam across the rows. Row 0 is red end to end, not merely uniform:
     *  the colour pins the rotation sign, which "uniform" alone would let flip silently. */
    expect(Array.from(b.data.subarray(0, 4))).toEqual([255, 0, 0, 255])
    expect(Array.from(b.data.subarray(12, 16))).toEqual([255, 0, 0, 255])
    expect(Array.from(b.data.subarray(48, 52))).toEqual([0, 0, 255, 255])

    expect(useTerrain.getState().texture.mosaic).toBe(mosaic)
  })

  it('[§5 UC7] does nothing without a mosaic — a rotation before the first load is not an error', () => {
    useTerrain.setState({ texture: { status: 'idle', mosaic: null, rgba: null } })
    useTerrain.getState().resampleTexture(4)
    expect(useTerrain.getState().texture.rgba).toBeNull()
  })
})

describe('useTerrain.loadTexture', () => {
  const seam = tileToLonLat(2102, 1373.5, 12)
  const region = { lat: seam.lat, lon: seam.lon, sizeKm: 2, rotationDeg: 0 }

  /** No double: in the node environment `loadMosaic` reaches the missing `OffscreenCanvas`
   *  before it reaches the network, so this exercises the real function's real failure path. */
  it('[§5 UC7] drops the previous map when a load starts, and leaves it dropped when the load fails', async () => {
    useSettings.setState({ region })
    useTerrain.setState({ texture: { status: 'ready', mosaic: twoTiles(), rgba: { data: new Uint8ClampedArray([255, 0, 0, 255]), n: 1 } } })

    const inFlight = useTerrain.getState().loadTexture(region)
    /** Keeping the old mosaic here would paint the *previous* region's streets on the new
     *  relief with no signal — a wrong map reads as a real one. */
    expect(useTerrain.getState().texture).toEqual({ status: 'loading', mosaic: null, rgba: null })

    await inFlight
    /** And a failure must not strand that stale mosaic: `idle` with a non-null mosaic would let
     *  the next rotation resample the old map against the new centre, forever. */
    expect(useTerrain.getState().texture).toEqual({ status: 'idle', mosaic: null, rgba: null })
  })
})

describe('useTerrain.setDragOffset', () => {
  it('[§4.3] starts with no preview offset and holds the one it is given', () => {
    expect(useTerrain.getState().dragOffsetMM).toBeNull()
    useTerrain.getState().setDragOffset({ x: 3, z: -4 })
    expect(useTerrain.getState().dragOffsetMM).toEqual({ x: 3, z: -4 })
    useTerrain.getState().setDragOffset(null)
    expect(useTerrain.getState().dragOffsetMM).toBeNull()
  })
})

/** The OSM half of the pipeline, driven through the real `loadMosaic`: only `fetch` and the two
 *  image globals node lacks are stubbed. lon 0 / lat 0 over 25 km is a z12 4 × 4 box — tiles
 *  x 2046–2049, y 2046–2049 — so the mosaic is 1024 × 1024. */
const OSM_REGION = { lat: 0, lon: 0, sizeKm: 25, rotationDeg: 0 }

const osmPngCache = new Map<string, ArrayBuffer>()
function osmPng(rgb: readonly [number, number, number]): ArrayBuffer {
  const key = rgb.join(',')
  const hit = osmPngCache.get(key)
  if (hit) return hit
  const made = fakePng(256, 256, () => [rgb[0], rgb[1], rgb[2], 255])
  osmPngCache.set(key, made)
  return made
}

describe('useTerrain.loadTexture that lands', () => {
  beforeEach(() => {
    useSettings.setState({ region: OSM_REGION })
    useTerrain.setState({ texture: { status: 'idle', mosaic: null, rgba: null } })
    installImageStubs()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('[§5 UC7] keeps the stitched map and resamples it onto the texture grid', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(osmPng([12, 34, 56]), { status: 200 })))
    await useTerrain.getState().loadTexture(OSM_REGION)

    const t = useTerrain.getState().texture
    expect(t.status).toBe('ready')
    expect({ width: t.mosaic!.width, height: t.mosaic!.height, x0: t.mosaic!.x0, y0: t.mosaic!.y0, z: t.mosaic!.z })
      .toEqual({ width: 1024, height: 1024, x0: 2046, y0: 2046, z: 12 })
    /** `loadTexture` resamples straight away: a `ready` mosaic with a null rgba would leave the
     *  tops plain until something else happened to nudge a rotation. */
    expect(t.rgba!.n).toBe(TEXTURE_N)
    expect(t.rgba!.data).toHaveLength(TEXTURE_N * TEXTURE_N * 4)
    expect(Array.from(t.rgba!.data.subarray(0, 4))).toEqual([12, 34, 56, 255])
  })

  /** A toggle back to `map` while the first fetch is still in flight must not let the older mosaic
   *  land last — it is a map of the old place, and `resampleRgba` clamps out-of-range samples to
   *  the mosaic edge, so a wrong map still reads as a plausible one. */
  it('[§5 UC7] lets only the newest texture load write', async () => {
    const gates: ((r: Response) => void)[] = []
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => gates.push(resolve)))

    const older = useTerrain.getState().loadTexture(OSM_REGION)
    const newer = useTerrain.getState().loadTexture(OSM_REGION)
    expect(gates).toHaveLength(32)

    for (let i = 16; i < 32; i++) gates[i]!(new Response(osmPng([0, 128, 0]), { status: 200 }))
    await newer
    const landed = useTerrain.getState().texture.mosaic
    expect(Array.from(useTerrain.getState().texture.rgba!.data.subarray(0, 4))).toEqual([0, 128, 0, 255])

    for (let i = 0; i < 16; i++) gates[i]!(new Response(osmPng([255, 0, 0]), { status: 200 }))
    await older
    expect(Array.from(useTerrain.getState().texture.rgba!.data.subarray(0, 4))).toEqual([0, 128, 0, 255])
    /** Compared as a boolean on purpose: a failing `toBe` on a mosaic pretty-prints four megabytes. */
    expect(useTerrain.getState().texture.mosaic === landed).toBe(true)
  })

  /** The failure branch needs the same guard as the success branch: an older load that fails after
   *  a newer one has landed would otherwise reset a perfectly good map to `idle`, and the tops go
   *  plain for no reason the user can see. */
  it('[§5 UC7] does not let a stale texture load fail the map that already landed', async () => {
    const gates: ((r: Response) => void)[] = []
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => gates.push(resolve)))

    const older = useTerrain.getState().loadTexture(OSM_REGION)
    const newer = useTerrain.getState().loadTexture(OSM_REGION)
    for (let i = 16; i < 32; i++) gates[i]!(new Response(osmPng([0, 128, 0]), { status: 200 }))
    await newer
    const landed = useTerrain.getState().texture.mosaic

    /** Every tile of the older load 404s, so its `loadMosaic` throws. */
    for (let i = 0; i < 16; i++) gates[i]!(new Response('', { status: 404 }))
    await older
    expect(useTerrain.getState().texture.status).toBe('ready')
    expect(useTerrain.getState().texture.mosaic === landed).toBe(true)
  })
})
