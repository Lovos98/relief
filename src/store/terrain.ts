import { create } from 'zustand'
import { derive } from '../core/derive'
import { chooseZoom, regionTiles } from '../core/geo'
import { assembleMosaic } from '../core/mosaic'
import { resampleRegion } from '../core/resample'
import { resampleRgba, type RgbaMosaic } from '../core/texture'
import type { Mosaic, Raster, Region, ReliefGeometry } from '../core/types'
import { useSettings } from './settings'
import { loadMosaic } from './texture'
import { fetchTile } from './tiles'
import { ask } from './worker-client'

export type Centre = { lat: number; lon: number; sizeKm: number }

/** One texel per ~0.5 mm of an A3 print — finer than the eye resolves, coarser than a second mosaic in memory. */
export const TEXTURE_N = 1024

export type TextureState = { status: 'idle' | 'loading' | 'ready'; mosaic: RgbaMosaic | null; rgba: { data: Uint8ClampedArray; n: number } | null }

export type TerrainState =
  | { status: 'idle' }
  | { status: 'loading'; done: number; total: number }
  | { status: 'ready'; mosaic: Mosaic; raster: Raster; hMin: number; hMax: number; tileCount: number; bytes: number; missing: number; partial: boolean }
  | { status: 'error'; message: string }

export type ExportProgress = { done: number; total: number }

type TerrainStore = {
  terrain: TerrainState
  geometry: ReliefGeometry | null
  building: boolean
  /** A failed build is not a failed terrain: it is reported beside the still-usable `ready` state, never in place of it. */
  buildError: string | null
  exporting: ExportProgress | null
  /** §5 UC4: how far the displayed relief is translated while a drag is in flight, in print millimetres. */
  dragOffsetMM: { x: number; z: number } | null
  /** §5 UC7: the OSM map on the top faces. Display-only — it never reaches the geometry or the export. */
  texture: TextureState
  setDragOffset: (o: { x: number; z: number } | null) => void
  load: (centre: Centre) => Promise<void>
  loadTexture: (region: Region) => Promise<void>
  resample: () => void
  resampleTexture: (n?: number) => void
  rebuild: () => void
  retry: () => void
  exportFile: (name: string) => Promise<{ blob: Blob; filename: string }>
}

/** Worker params: the cell is the real print cell (footprint / gridN), so the model is exactly footprintMM wide (§3.6). */
function params() {
  const s = useSettings.getState()
  return { ...s.relief, cellMM: derive(s).cellMM }
}

// ponytail: main-thread resample; move to the worker if rotation stepping ever stutters.
/** The kept mosaic sampled onto the current print grid with the current rotation (§5 UC5: rotation and grid changes never refetch). */
function sample(mosaic: Mosaic) {
  const s = useSettings.getState()
  const raster = resampleRegion(mosaic, s.region, derive(s).gridN)
  let hMin = Infinity, hMax = -Infinity
  for (const v of raster.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
  return { raster, hMin, hMax }
}

/** Loads overlap — StrictMode double-invokes the mount effect, and a second centre does not cancel the first.
 *  Only the newest load may write: a slower older one would otherwise land last and overwrite the newer mosaic. */
let generation = 0

/** The texture load races the same way `load()` does, and independently of it: a toggle back to `map`
 *  while the first fetch is still in flight must not let the older mosaic land last. */
let textureGeneration = 0

/** Builds in the worker's FIFO; `building` must stay true until the last one lands, not the first. */
let inFlight = 0
/** One build per (raster identity, params). A footprint change flushes the resample and the rebuild effect in the
 *  same pass, so the second render's new raster identity would re-dispatch the build it already ran; StrictMode
 *  doubles every effect on top of that. Cleared on failure so a retry with the same inputs is allowed. */
let lastBuild: { raster: Raster; key: string } | null = null

export const useTerrain = create<TerrainStore>((set, get) => ({
  terrain: { status: 'idle' },
  geometry: null,
  building: false,
  buildError: null,
  exporting: null,
  dragOffsetMM: null,
  texture: { status: 'idle', mosaic: null, rgba: null },

  setDragOffset: (o) => set({ dragOffsetMM: o }),

  /** Fetches the tiles under the 45°-rotated square — the widest bounding box any rotation needs — so rotating later only resamples (§5 UC5). */
  load: async ({ lat, lon, sizeKm }) => {
    const g = ++generation
    set({ buildError: null })
    const z = chooseZoom(lat)
    const range = regionTiles({ lat, lon, sizeKm, rotationDeg: 45 }, z)
    const coords: [number, number][] = []
    for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) coords.push([x, y])
    set({ terrain: { status: 'loading', done: 0, total: coords.length } })
    const tiles = new Map<string, Float32Array>()
    let done = 0, failed = 0, bytes = 0
    await Promise.all(coords.map(async ([x, y]) => {
      try {
        const t = await fetchTile(z, x, y)
        bytes += t.bytes
        if (t.data) tiles.set(`${x}/${y}`, t.data)
      /** The one console.error `.claude/rules/frontend.md` permits: a caught fetch failure the user
       *  only ever sees as "N tiles missing", with no other trace of which tile or why. */
      } catch (err) { failed++; console.error(`tile ${z}/${x}/${y} failed after retries`, err) }
      if (g !== generation) return
      set({ terrain: { status: 'loading', done: ++done, total: coords.length } })
    }))
    if (g !== generation) return
    if (failed === coords.length) { set({ terrain: { status: 'error', message: 'Could not reach the elevation service.' } }); return }
    const { mosaic, missing } = assembleMosaic(tiles, range, z)
    /** `missing` already counts the tiles that failed — they never reached the map — so adding `failed` would double-count them. */
    /** The new raster is drawn at the origin, so the preview offset has done its job (§4.3). */
    set({ terrain: { status: 'ready', mosaic, ...sample(mosaic), tileCount: coords.length, bytes, missing, partial: missing > 0 }, dragOffsetMM: null })
  },

  /** §5 UC7: display only — never touches the geometry, so a failure here leaves the relief usable.
   *  Only the newest load may write, the same guard `load()` uses. */
  loadTexture: async (region) => {
    const g = ++textureGeneration
    /** Cleared, not kept: a load starts because the region changed, and the old mosaic is a map of
     *  the old place. Held through the fetch it paints the wrong streets on the new relief with no
     *  signal, and `resampleRgba` clamps the out-of-range samples to the mosaic edge, so the result
     *  still reads as a plausible map. Plain tops are the honest state until the new one lands. */
    set({ texture: { status: 'loading', mosaic: null, rgba: null } })
    let mosaic: RgbaMosaic
    try {
      mosaic = await loadMosaic(region)
    /** No console line: a missing texture is a plain top, which is a legal view, not a failure
     *  the user is waiting on. `idle` is what lets a later toggle try again — and it stays empty,
     *  or a later rotation would resample a stale mosaic against the new centre for good. */
    } catch { if (g === textureGeneration) set({ texture: { status: 'idle', mosaic: null, rgba: null } }); return }
    if (g !== textureGeneration) return
    /** The region is re-read, not reused: a rotation during the fetch must win over the one
     *  this call captured, or the map lands turned the wrong way (same reason `load()` calls `sample`). */
    set({ texture: { status: 'ready', mosaic, rgba: null } })
    get().resampleTexture()
  },

  resample: () => {
    const t = get().terrain
    if (t.status !== 'ready') return
    set({ terrain: { ...t, ...sample(t.mosaic) } })
  },

  /** `n` is a seam for the tests only; the app always takes TEXTURE_N. */
  resampleTexture: (n = TEXTURE_N) => {
    const t = get().texture
    if (!t.mosaic) return
    set({ texture: { ...t, rgba: { data: resampleRgba(t.mosaic, useSettings.getState().region, n), n } } })
  },

  rebuild: () => {
    const t = get().terrain
    if (t.status !== 'ready') return
    const p = params()
    const key = JSON.stringify(p)
    if (lastBuild && lastBuild.raster === t.raster && lastBuild.key === key) return
    lastBuild = { raster: t.raster, key }
    inFlight += 1
    set({ building: true })
    void ask({ type: 'build', raster: t.raster, params: p })
      .then((res) => { if (res.type === 'built') set({ geometry: res.geometry, buildError: null }) })
      /** The terrain stays `ready`: discarding it here would strand the raster and disable rebuild and export for good. */
      .catch((err: unknown) => { lastBuild = null; set({ buildError: err instanceof Error ? err.message : String(err) }) })
      /** Also the only place `building` goes false, so an unexpected reply cannot leave the button stuck. */
      .finally(() => { inFlight -= 1; set({ building: inFlight > 0 }) })
  },

  retry: () => { void get().load(useSettings.getState().region) },

  exportFile: async (name) => {
    const t = get().terrain
    if (t.status !== 'ready') throw new Error('No terrain loaded')
    const { plan } = derive(useSettings.getState())
    set({ exporting: { done: 0, total: plan.cols * plan.rows } })
    try {
      const res = await ask({ type: 'export', raster: t.raster, params: params(), name, plan }, (done, total) => set({ exporting: { done, total } }))
      if (res.type !== 'exported') throw new Error('Unexpected worker reply')
      const type = res.filename.endsWith('.zip') ? 'application/zip' : 'model/stl'
      return { blob: new Blob([res.file], { type }), filename: res.filename }
    } finally {
      set({ exporting: null })
    }
  },
}))
