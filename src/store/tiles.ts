import { decodeTerrarium } from '../core/terrain'

export const TILE_URL = (z: number, x: number, y: number) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`

export type FetchedTile = { data: Float32Array | null; bytes: number }

/** 404 → `null` (sea or outside coverage: partial data, §4.4). Anything else retries twice with backoff, then throws. `bytes` feeds the Region tab. */
export async function fetchTile(z: number, x: number, y: number, attempt = 0): Promise<FetchedTile> {
  try {
    const res = await fetch(TILE_URL(z, x, y))
    if (res.status === 404) return { data: null, bytes: 0 }
    if (!res.ok) throw new Error(`${res.status}`)
    const blob = await res.blob()
    const bitmap = await createImageBitmap(blob)
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    return { data: decodeTerrarium(img.data, img.width, img.height), bytes: blob.size }
  } catch (err) {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); return fetchTile(z, x, y, attempt + 1) }
    throw err
  }
}
