import { regionTiles } from '../core/geo'
import { textureZoom, type RgbaMosaic } from '../core/texture'
import type { Region } from '../core/types'

export const OSM_URL = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`

/** The plain top colour: a tile that never arrives is painted this, so a hole reads as unmapped, not as damage. */
const TINT = '#d9d4c3'

/** Same retry policy as tiles.ts; a tile that stays missing is painted the plain tint —
 *  the texture is display-only and never an error (design § Error handling). */
async function fetchOsm(z: number, x: number, y: number, attempt = 0): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(OSM_URL(z, x, y))
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`${res.status}`)
    return await createImageBitmap(await res.blob())
  } catch (err) {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); return fetchOsm(z, x, y, attempt + 1) }
    /** The one console.error `.claude/rules/frontend.md` permits: the user sees a plain patch
     *  and nothing else, so this line is the only trace of which tile failed and why. */
    console.error(`osm ${z}/${x}/${y} failed after retries`, err)
    return null
  }
}

/** Fetches the OSM tiles under the 45°-rotated square — the widest box any rotation needs — and
 *  stitches them, so rotating later only resamples (§5 UC5), exactly like the elevation load. */
export async function loadMosaic(region: Region): Promise<RgbaMosaic> {
  const z = textureZoom(region)
  const r = regionTiles({ ...region, rotationDeg: 45 }, z)
  const cols = r.x1 - r.x0 + 1, rows = r.y1 - r.y0 + 1
  const canvas = new OffscreenCanvas(cols * 256, rows * 256)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = TINT
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const jobs: Promise<void>[] = []
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
    jobs.push(fetchOsm(z, x, y).then((bmp) => { if (bmp) ctx.drawImage(bmp, (x - r.x0) * 256, (y - r.y0) * 256) }))
  }
  await Promise.all(jobs)
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return { data: img.data, width: img.width, height: img.height, x0: r.x0, y0: r.y0, z }
}
