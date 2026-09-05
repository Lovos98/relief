import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'

export type TileKey = string
export const TILE_PREFIX = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'
const FIXTURES = path.resolve('e2e/fixtures/terrarium')

/**
 * The local tile server: Playwright's request router answers every Terrarium request from the committed
 * fixtures (CLAUDE.md §14 — real tiles, never live AWS in a test). It also injects the faults the fetch
 * pipeline must survive (spec §4.4): 404 → missing, abort → retries then failed, delay → overlapping loads.
 * Any other request that leaves localhost is aborted and recorded as a leak; the `relief` fixture fails the test on it.
 */
export class TileServer {
  readonly requests: TileKey[] = []
  readonly leaks: string[] = []
  missing = new Set<TileKey>()
  failing: Set<TileKey> | 'all' = new Set()
  private delayed = 0
  private delayMs = 0

  constructor(private readonly page: Page) {}

  static key(url: string): TileKey | null {
    if (!url.startsWith(TILE_PREFIX)) return null
    const m = url.slice(TILE_PREFIX.length).match(/^(\d+)\/(\d+)\/(\d+)\.png$/)
    return m ? `${m[1]}/${m[2]}/${m[3]}` : null
  }

  delayNext(count: number, ms: number): void {
    this.delayed = count
    this.delayMs = ms
  }

  async install(): Promise<void> {
    await this.page.route(
      (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1',
      async (route) => {
        const url = route.request().url()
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
        if (this.missing.has(key) || !existsSync(file))
          return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not Found' })
        return route.fulfill({ path: file })
      },
    )
  }
}
