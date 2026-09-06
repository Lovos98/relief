import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Page, Route } from '@playwright/test'
import { FIXTURES, NOMINATIM_FIXTURES, OSM_FIXTURES } from './fixtures-dir'

export type TileKey = string
export const TILE_PREFIX = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'
export const OSM_PREFIX = 'https://tile.openstreetmap.org/'
export const NOMINATIM_PREFIX = 'https://nominatim.openstreetmap.org/search'

const notFound = (route: Route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' })

/**
 * The local tile server: Playwright's request router answers every Terrarium request from the committed
 * fixtures (CLAUDE.md §14 — real tiles, never live AWS in a test). It also injects the faults the fetch
 * pipeline must survive (spec §4.4): 404 → missing, abort → retries then failed, delay → overlapping loads.
 * Two more hosts are served the same way, from their own committed fixtures and never synthesised:
 * OSM raster tiles (`tile.openstreetmap.org`, the map texture) and Nominatim search
 * (`nominatim.openstreetmap.org/search`, one JSON file per lower-cased query).
 * Any other http(s) request that leaves localhost is aborted and recorded as a leak; the `relief` fixture fails
 * the test on it. A tile with no fixture file also 404s (out-of-set tiles are expected in some specs) but is
 * recorded in `absent`, so a missing fixture stays distinguishable from an injected `missing`.
 */
export class TileServer {
  readonly requests: TileKey[] = []
  readonly leaks: string[] = []
  /** Tile requests that got a 404 because no fixture file exists — a spec that expects full coverage asserts this is empty. */
  readonly absent: TileKey[] = []
  /** Every OSM texture tile the page asked for, as `z/x/y`, in request order. */
  readonly osmRequests: TileKey[] = []
  /** OSM requests that got a 404 because no fixture file exists — a spec expecting full map coverage asserts this is empty. */
  readonly osmAbsent: TileKey[] = []
  /** Every Nominatim query, with the wall clock at which the router saw it — the spec's throttle evidence. */
  readonly searches: { q: string; at: number }[] = []
  missing = new Set<TileKey>()
  /** OSM keys forced to 404 even when a fixture exists; the texture is display-only, so a hole is not an error. */
  osmMissing = new Set<TileKey>()
  failing: Set<TileKey> | 'all' = new Set()
  private delayed = 0
  private delayMs = 0

  constructor(private readonly page: Page) {}

  static key(url: string): TileKey | null {
    if (!url.startsWith(TILE_PREFIX)) return null
    const m = url.slice(TILE_PREFIX.length).match(/^(\d+)\/(\d+)\/(\d+)\.png$/)
    return m ? `${m[1]}/${m[2]}/${m[3]}` : null
  }

  static osmKey(url: string): TileKey | null {
    if (!url.startsWith(OSM_PREFIX)) return null
    const m = url.slice(OSM_PREFIX.length).match(/^(\d+)\/(\d+)\/(\d+)\.png$/)
    return m ? `${m[1]}/${m[2]}/${m[3]}` : null
  }

  delayNext(count: number, ms: number): void {
    this.delayed = count
    this.delayMs = ms
  }

  async install(): Promise<void> {
    await this.page.route(
      // Only real network schemes: the export download anchor uses a `blob:` URL, whose hostname is '' and
      // would otherwise be aborted as a leak.
      (url) =>
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        url.hostname !== 'localhost' &&
        url.hostname !== '127.0.0.1',
      async (route) => {
        const url = route.request().url()
        const osm = TileServer.osmKey(url)
        if (osm) return this.serveOsm(route, osm)
        if (url.startsWith(NOMINATIM_PREFIX)) return this.serveSearch(route, url)
        const key = TileServer.key(url)
        if (!key) {
          this.leaks.push(url)
          return route.abort('blockedbyclient')
        }
        this.requests.push(key)
        if (this.delayed > 0) {
          this.delayed -= 1
          await new Promise((r) => setTimeout(r, this.delayMs))
        }
        if (this.failing === 'all' || this.failing.has(key)) return route.abort('failed')
        const file = path.join(FIXTURES, `${key}.png`)
        const absent = !existsSync(file)
        if (absent && !this.missing.has(key)) this.absent.push(key)
        if (this.missing.has(key) || absent) return notFound(route)
        return route.fulfill({ path: file })
      },
    )
  }

  /** Record, then 404 when forced or unfixtured, else the committed PNG. `delayNext` and `failing` stay
   *  elevation-only: a texture load must not eat the delay budget a drag spec set for its rebuild. */
  private serveOsm(route: Route, key: TileKey): Promise<void> {
    this.osmRequests.push(key)
    const file = path.join(OSM_FIXTURES, `${key}.png`)
    const absent = !existsSync(file)
    if (absent && !this.osmMissing.has(key)) this.osmAbsent.push(key)
    if (this.osmMissing.has(key) || absent) return notFound(route)
    return route.fulfill({ path: file })
  }

  /** One committed response per lower-cased query; an unknown query 404s rather than being invented. */
  private serveSearch(route: Route, url: string): Promise<void> {
    const q = new URL(url).searchParams.get('q') ?? ''
    this.searches.push({ q, at: Date.now() })
    const slug = q.trim().toLowerCase()
    // The slug is a file name, never a path: a query carrying a separator 404s instead of escaping the dir.
    if (!slug || slug.includes('/') || slug.includes('\\') || slug.includes('..')) return notFound(route)
    const file = path.join(NOMINATIM_FIXTURES, `${slug}.json`)
    if (!existsSync(file)) return notFound(route)
    return route.fulfill({ contentType: 'application/json', path: file })
  }
}
