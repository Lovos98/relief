// One-time fixture download for the E2E tier (CLAUDE.md §14: real tiles, downloaded once, committed).
// Fetches the OSM raster tiles the texture pipeline requests for the default region and writes them
// under e2e/fixtures/osm/<z>/<x>/<y>.png. Re-run only to widen the set; widen REGION, never synthesise.
//   node e2e/fixtures/download-osm.mjs
//
// The geo maths is copied from src/core/geo.ts and src/core/texture.ts — a plain .mjs cannot import TS.
// Keep it in step with those two if the tiling rule ever changes.
import { mkdirSync, writeFileSync } from 'node:fs'

const REGION = { lat: 50.883073, lon: 4.70106, sizeKm: 8, rotationDeg: 0 }
const UA = 'relief-e2e-fixtures (https://github.com/Lovos98/relief)'
const GAP_MS = 250

const METERS_PER_DEG_LAT = 111320
const rad = (deg) => (deg * Math.PI) / 180

const lonLatToTile = (lon, lat, z) => {
  const n = 2 ** z
  const phi = rad(lat)
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n }
}

const metersToLonLat = (lat, lon, eastM, northM) => ({
  lat: lat + northM / METERS_PER_DEG_LAT,
  lon: lon + eastM / (METERS_PER_DEG_LAT * Math.cos(rad(lat))),
})

const regionCorners = (region) => {
  const half = (region.sizeKm * 1000) / 2
  const theta = rad(region.rotationDeg)
  return [[-half, half], [half, half], [half, -half], [-half, -half]].map(([e, n]) =>
    metersToLonLat(region.lat, region.lon, e * Math.cos(theta) - n * Math.sin(theta), e * Math.sin(theta) + n * Math.cos(theta)),
  )
}

const regionTiles = (region, z) => {
  const corners = regionCorners(region).map((p) => lonLatToTile(p.lon, p.lat, z))
  const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y)
  return {
    x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)),
    x1: Math.floor(Math.max(...xs)), y1: Math.floor(Math.max(...ys)),
  }
}

/** Deepest zoom whose 45° fetch box needs ≤ maxTiles tiles (OSM usage policy, Ruling 7). */
const textureZoom = (region, maxTiles = 36, zMax = 17) => {
  for (let z = zMax; z > 0; z--) {
    const r = regionTiles({ ...region, rotationDeg: 45 }, z)
    if ((r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1) <= maxTiles) return z
  }
  return 0
}

const z = textureZoom(REGION)
const r = regionTiles({ ...REGION, rotationDeg: 45 }, z)
const cols = r.x1 - r.x0 + 1, rows = r.y1 - r.y0 + 1
console.log(`zoom ${z}, x ${r.x0}–${r.x1}, y ${r.y0}–${r.y1} (${cols} × ${rows} = ${cols * rows} tiles)`)

let total = 0
for (let x = r.x0; x <= r.x1; x++) {
  for (let y = r.y0; y <= r.y1; y++) {
    const url = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) throw new Error(`${url}: ${res.status}`)
    const body = Buffer.from(await res.arrayBuffer())
    const dir = `e2e/fixtures/osm/${z}/${x}`
    mkdirSync(dir, { recursive: true })
    writeFileSync(`${dir}/${y}.png`, body)
    total += body.length
    console.log(`${z}/${x}/${y}.png  ${body.length} B`)
    await new Promise((done) => setTimeout(done, GAP_MS))
  }
}
console.log(`${cols * rows} tiles, ${total} B total`)
