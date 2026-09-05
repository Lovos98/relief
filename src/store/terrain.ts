import { create } from 'zustand'
import { assembleMosaic } from '../core/mosaic'
import { chooseZoom, regionTiles } from '../core/geo'
import { CELL_MM } from '../core/settings'
import { resampleRegion } from '../core/resample'
import { decodeTerrarium } from '../core/terrain'
import type { Raster, Region, ReliefGeometry } from '../core/types'
import type { WorkerRequest, WorkerResponse } from '../worker/handle'
import { useSettings } from './settings'

const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`

export type TerrainState =
  | { status: 'idle' }
  | { status: 'loading'; done: number; total: number }
  | { status: 'ready'; raster: Raster; hMin: number; hMax: number; missing: number; partial: boolean }
  | { status: 'error'; message: string }

type TerrainStore = {
  terrain: TerrainState
  geometry: ReliefGeometry | null
  building: boolean
  /** A failed build is not a failed terrain: it is reported beside the still-usable `ready` state, never in place of it. */
  buildError: string | null
  load: (region: Region) => Promise<void>
  rebuild: () => void
  retry: () => void
  exportStl: (name: string) => Promise<ArrayBuffer>
}

const worker = new Worker(new URL('../worker/relief.worker.ts', import.meta.url), { type: 'module' })
let nextId = 1
const pending = new Map<number, { resolve: (res: WorkerResponse) => void; reject: (err: Error) => void }>()
worker.onmessage = (e: MessageEvent<WorkerResponse>) => { pending.get(e.data.id)?.resolve(e.data); pending.delete(e.data.id) }
/** A worker-level failure never reaches onmessage, so every in-flight ask must be rejected here or it hangs forever. */
function failAll(message: string) {
  for (const { reject } of pending.values()) reject(new Error(message))
  pending.clear()
}
worker.onerror = (e) => failAll(e.message || 'The relief worker failed.')
worker.onmessageerror = () => failAll('The relief worker sent a message that could not be read.')
/** Distributive: a plain `Omit<WorkerRequest, 'id'>` keeps only the keys both variants share, which drops `name`. */
type Unsent<T> = T extends WorkerRequest ? Omit<T, 'id'> : never
function ask(req: Unsent<WorkerRequest>): Promise<WorkerResponse> {
  const id = nextId++
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); worker.postMessage({ ...req, id }) })
}

async function fetchTile(z: number, x: number, y: number, attempt = 0): Promise<Float32Array | null> {
  try {
    const res = await fetch(TILE_URL(z, x, y))
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`${res.status}`)
    const bitmap = await createImageBitmap(await res.blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    return decodeTerrarium(img.data, img.width, img.height)
  } catch (err) {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); return fetchTile(z, x, y, attempt + 1) }
    throw err
  }
}

function params() {
  const { relief } = useSettings.getState()
  return { ...relief, cellMM: CELL_MM }
}
function gridSize() {
  return Math.round(useSettings.getState().print.footprintMM / CELL_MM)
}

/** Loads overlap — StrictMode double-invokes the mount effect, and a second region pick does not cancel the first.
 *  Only the newest load may write: a slower older one would otherwise land last and overwrite the newer raster. */
let generation = 0

export const useTerrain = create<TerrainStore>((set, get) => ({
  terrain: { status: 'idle' },
  geometry: null,
  building: false,
  buildError: null,

  load: async (region) => {
    const g = ++generation
    set({ buildError: null })
    const z = chooseZoom(region.lat)
    const range = regionTiles(region, z)
    const coords: [number, number][] = []
    for (let y = range.y0; y <= range.y1; y++) for (let x = range.x0; x <= range.x1; x++) coords.push([x, y])
    set({ terrain: { status: 'loading', done: 0, total: coords.length } })
    const tiles = new Map<string, Float32Array>()
    let done = 0, failed = 0
    await Promise.all(coords.map(async ([x, y]) => {
      try { const t = await fetchTile(z, x, y); if (t) tiles.set(`${x}/${y}`, t) } catch { failed++ }
      if (g !== generation) return
      set({ terrain: { status: 'loading', done: ++done, total: coords.length } })
    }))
    if (g !== generation) return
    if (failed === coords.length) { set({ terrain: { status: 'error', message: 'Could not reach the elevation service.' } }); return }
    const { mosaic, missing } = assembleMosaic(tiles, range, z)
    const raster = resampleRegion(mosaic, region, gridSize())
    let hMin = Infinity, hMax = -Infinity
    for (const v of raster.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
    if (g !== generation) return
    /** `missing` already counts the tiles that failed — they never reached the map — so adding `failed` would double-count them. */
    set({ terrain: { status: 'ready', raster, hMin, hMax, missing, partial: missing > 0 } })
    get().rebuild()
  },

  rebuild: () => {
    const t = get().terrain
    if (t.status !== 'ready') return
    set({ building: true })
    void ask({ type: 'build', raster: t.raster, params: params() })
      .then((res) => { if (res.type === 'built') set({ geometry: res.geometry, building: false, buildError: null }) })
      /** The terrain stays `ready`: discarding it here would strand the raster and disable rebuild and export for good. */
      .catch((err: unknown) => set({ building: false, buildError: err instanceof Error ? err.message : String(err) }))
  },

  retry: () => { void get().load(useSettings.getState().region) },

  exportStl: async (name) => {
    const t = get().terrain
    if (t.status !== 'ready') throw new Error('No terrain loaded')
    const res = await ask({ type: 'export', raster: t.raster, params: params(), name })
    if (res.type !== 'exported') throw new Error('Unexpected worker reply')
    return res.stl
  },
}))
