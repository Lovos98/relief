import type { Region } from './types'

const EARTH_CIRCUMFERENCE = 40075016.686
const METERS_PER_DEG_LAT = 111320
const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

export function lonLatToTile(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z
  const x = ((lon + 180) / 360) * n
  const phi = rad(lat)
  const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n
  return { x, y }
}

export function tileToLonLat(x: number, y: number, z: number): { lon: number; lat: number } {
  const n = 2 ** z
  const lon = (x / n) * 360 - 180
  const lat = deg(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))))
  return { lon, lat }
}

export function metersPerPixel(lat: number, z: number): number {
  return (EARTH_CIRCUMFERENCE * Math.cos(rad(lat))) / (256 * 2 ** z)
}

/** Smallest zoom whose ground resolution at this latitude is at or under the target. */
export function chooseZoom(lat: number, maxMetersPerPixel = 30, zMax = 14): number {
  for (let z = 0; z <= zMax; z++) if (metersPerPixel(lat, z) <= maxMetersPerPixel) return z
  return zMax
}

/** Local equirectangular offset; accurate to well under a metre for ≤ 25 km regions. */
export function metersToLonLat(lat: number, lon: number, eastM: number, northM: number): { lon: number; lat: number } {
  return {
    lat: lat + northM / METERS_PER_DEG_LAT,
    lon: lon + eastM / (METERS_PER_DEG_LAT * Math.cos(rad(lat))),
  }
}

/** §5 UC4: the ground under the cursor followed the drag, so the centre moves the other way.
 *  Plane X is east, Z is south, in mm; rotation as in resample.ts. */
export function dragToCentre(region: Region, footprintMM: number, dxMM: number, dzMM: number): { lat: number; lon: number } {
  const mPerMM = (region.sizeKm * 1000) / footprintMM
  const east = -dxMM * mPerMM, north = dzMM * mPerMM
  const th = rad(region.rotationDeg)
  return metersToLonLat(region.lat, region.lon, east * Math.cos(th) - north * Math.sin(th), east * Math.sin(th) + north * Math.cos(th))
}

/** The four corners after rotation (counter-clockwise seen from above), NW, NE, SE, SW. */
export function regionCorners(region: Region): { lon: number; lat: number }[] {
  const half = (region.sizeKm * 1000) / 2
  const theta = rad(region.rotationDeg)
  return [[-half, half], [half, half], [half, -half], [-half, -half]].map(([e, n]) => {
    const east = e! * Math.cos(theta) - n! * Math.sin(theta)
    const north = e! * Math.sin(theta) + n! * Math.cos(theta)
    return metersToLonLat(region.lat, region.lon, east, north)
  })
}

/** Inclusive tile range covering the rotated square's bounding box. */
export function regionTiles(region: Region, z: number): { x0: number; y0: number; x1: number; y1: number } {
  const corners = regionCorners(region).map((p) => lonLatToTile(p.lon, p.lat, z))
  const xs = corners.map((c) => c.x)
  const ys = corners.map((c) => c.y)
  return {
    x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)),
    x1: Math.floor(Math.max(...xs)), y1: Math.floor(Math.max(...ys)),
  }
}
