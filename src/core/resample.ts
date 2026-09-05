import { lonLatToTile, metersToLonLat } from './geo'
import { sampleBilinear } from './mosaic'
import type { Mosaic, Raster, Region } from './types'

/**
 * Resample the mosaic onto an n×n grid covering the (rotated) region.
 * Cell (i, j) samples the point sizeM·((j+½)/n − ½) east, sizeM·(½ − (i+½)/n) north
 * of the centre, rotated by rotationDeg (counter-clockwise, seen from above).
 */
export function resampleRegion(mosaic: Mosaic, region: Region, n: number): Raster {
  const data = new Float32Array(n * n)
  const sizeM = region.sizeKm * 1000
  const theta = (region.rotationDeg * Math.PI) / 180
  const cos = Math.cos(theta), sin = Math.sin(theta)
  for (let i = 0; i < n; i++) {
    const north = sizeM * (0.5 - (i + 0.5) / n)
    for (let j = 0; j < n; j++) {
      const east = sizeM * ((j + 0.5) / n - 0.5)
      const e = east * cos - north * sin
      const nn = east * sin + north * cos
      const p = metersToLonLat(region.lat, region.lon, e, nn)
      const t = lonLatToTile(p.lon, p.lat, mosaic.z)
      const px = (t.x - mosaic.x0) * 256 - 0.5
      const py = (t.y - mosaic.y0) * 256 - 0.5
      data[i * n + j] = sampleBilinear(mosaic, px, py)
    }
  }
  return { data, width: n, height: n }
}
