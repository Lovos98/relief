import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { derive } from '../../src/core/derive'
import { chooseZoom, regionTiles } from '../../src/core/geo'
import { assembleMosaic } from '../../src/core/mosaic'
import { columns, prepare } from '../../src/core/relief'
import { resampleRegion } from '../../src/core/resample'
import { decodeTerrarium } from '../../src/core/terrain'
import { textureZoom } from '../../src/core/texture'
import { cropPrepared, tileSuffix, type TilePlan } from '../../src/core/tiling'
import { parsePlaces, type Place } from '../../src/store/nominatim'
import { parseSettings } from '../../src/store/url'
import { FIXTURES } from './fixtures-dir'
import { NOMINATIM_FIXTURES } from './tiles'

export type Expected = {
  z: number
  tiles: string[]
  hMin: number
  hMax: number
  plateauCount: number
  gridN: number
  plan: TilePlan
  name: string
  filename: string
  entries: { name: string; triangles: number }[]
}

/** The fixture decoded the way the browser decodes it: RGBA bytes through `decodeTerrarium`. pngjs always yields 8-bit RGBA. */
export function fixtureTile(key: string): Float32Array | null {
  const file = path.join(FIXTURES, `${key}.png`)
  if (!existsSync(file)) return null
  const png = PNG.sync.read(readFileSync(file))
  return decodeTerrarium(new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), png.width, png.height)
}

/**
 * The node-side oracle: the same `src/core` pipeline the store and worker run, over the same fixture PNGs.
 * A spec compares the browser's overlay, geometry and STL against this, so a wiring fault anywhere between
 * fetch and download shows up as a number that does not match — no pinned literals from a first run.
 * Mirrors store/terrain.ts: 45° fetch box, y-major tile loop, missing tiles left as 0 m, then resample → prepare → columns per tile.
 */
export function expectedFor(query = '', opts: { missing?: Set<string> } = {}): Expected {
  const s = parseSettings(query)
  const { lat, lon, sizeKm } = s.region
  const z = chooseZoom(lat)
  const range = regionTiles({ lat, lon, sizeKm, rotationDeg: 45 }, z)
  const tiles: string[] = []
  const map = new Map<string, Float32Array>()
  for (let y = range.y0; y <= range.y1; y++) {
    for (let x = range.x0; x <= range.x1; x++) {
      const key = `${z}/${x}/${y}`
      tiles.push(key)
      if (opts.missing?.has(key)) continue
      const t = fixtureTile(key)
      if (t) map.set(`${x}/${y}`, t)
    }
  }
  const { mosaic } = assembleMosaic(map, range, z)
  const d = derive(s)
  const raster = resampleRegion(mosaic, s.region, d.gridN)
  let hMin = Infinity, hMax = -Infinity
  for (const v of raster.data) { if (v < hMin) hMin = v; if (v > hMax) hMax = v }
  const params = { ...s.relief, cellMM: d.cellMM }
  const prep = prepare(raster, params)
  const { plan } = d
  const total = plan.cols * plan.rows
  const name = `relief-${lat.toFixed(3)}-${lon.toFixed(3)}-${sizeKm}km-${s.relief.stepM}m`
  const entries: Expected['entries'] = []
  for (let row = 0; row < plan.rows; row++) {
    for (let col = 0; col < plan.cols; col++) {
      const suffix = tileSuffix(plan, { col, row })
      const tile = total === 1 ? prep : cropPrepared(prep, plan, { col, row })
      entries.push({ name: `${suffix ? `${name}-${suffix}` : name}.stl`, triangles: columns(tile, params).indices.length / 3 })
    }
  }
  return {
    z, tiles, hMin: Math.round(hMin), hMax: Math.round(hMax), plateauCount: prep.plateauCount, gridN: d.gridN, plan, name,
    filename: total === 1 ? entries[0]!.name : `${name}.zip`, entries,
  }
}

/**
 * The OSM keys the texture pipeline asks for: `textureZoom`'s zoom over the same 45° box, y-major then x —
 * the loop of `store/texture.ts`. A spec compares the router's `osmRequests` against this instead of a
 * literal set, so a change to the zoom rule shows up as a mismatch and not as a stale pinned number.
 */
export function osmTiles(query = ''): string[] {
  const { region } = parseSettings(query)
  const z = textureZoom(region)
  const r = regionTiles({ ...region, rotationDeg: 45 }, z)
  const keys: string[] = []
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) keys.push(`${z}/${x}/${y}`)
  return keys
}

/**
 * The first row of a committed Nominatim response, read through the app's own `parsePlaces`.
 * Throws on a missing or unusable fixture: a spec asserting against `undefined` would pass for
 * the wrong reason, and the fixtures are never synthesised.
 */
export function placeFixture(slug: string): Place {
  const file = path.join(NOMINATIM_FIXTURES, `${slug}.json`)
  if (!existsSync(file)) throw new Error(`no Nominatim fixture '${slug}.json' in ${NOMINATIM_FIXTURES}`)
  const first = parsePlaces(JSON.parse(readFileSync(file, 'utf8')))[0]
  if (!first) throw new Error(`Nominatim fixture '${slug}.json' has no usable row`)
  return first
}
