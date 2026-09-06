import { lonLatToTile, metersToLonLat, regionTiles } from './geo'
import type { Region } from './types'

/** An RGBA raster stitched from web-mercator tiles; (x0, y0) is the top-left tile at zoom z. */
export type RgbaMosaic = { data: Uint8ClampedArray; width: number; height: number; x0: number; y0: number; z: number }

/** The untextured top colour: the loader paints a missing tile with it and the scene tints
 *  the plain material with it, so an unmapped patch is indistinguishable from `Plain`. */
export const PLAIN_TINT = '#d9d4c3'

/**
 * Nearest-neighbour resample of an RGBA tile mosaic onto n×n, row 0 north — the sample points
 * of resample.ts, so texel (i, j) covers grid cell (i, j).
 */
export function resampleRgba(m: RgbaMosaic, region: Region, n: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4)
  const sizeM = region.sizeKm * 1000
  const theta = (region.rotationDeg * Math.PI) / 180
  const cos = Math.cos(theta), sin = Math.sin(theta)
  for (let i = 0; i < n; i++) {
    const north = sizeM * (0.5 - (i + 0.5) / n)
    for (let j = 0; j < n; j++) {
      const east = sizeM * ((j + 0.5) / n - 0.5)
      const p = metersToLonLat(region.lat, region.lon, east * cos - north * sin, east * sin + north * cos)
      const t = lonLatToTile(p.lon, p.lat, m.z)
      const px = Math.min(m.width - 1, Math.max(0, Math.floor((t.x - m.x0) * 256)))
      const py = Math.min(m.height - 1, Math.max(0, Math.floor((t.y - m.y0) * 256)))
      const s = (py * m.width + px) * 4
      const d = (i * n + j) * 4
      out[d] = m.data[s]!
      out[d + 1] = m.data[s + 1]!
      out[d + 2] = m.data[s + 2]!
      out[d + 3] = 255
    }
  }
  return out
}

/** Deepest zoom whose 45° fetch box needs ≤ maxTiles tiles (OSM usage policy, Ruling 7). */
export function textureZoom(region: Region, maxTiles = 36, zMax = 17): number {
  for (let z = zMax; z > 0; z--) {
    const r = regionTiles({ ...region, rotationDeg: 45 }, z)
    if ((r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1) <= maxTiles) return z
  }
  return 0
}
