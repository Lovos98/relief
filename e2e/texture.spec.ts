import { existsSync } from 'node:fs'
import path from 'node:path'
import { lonLatToTile } from '../src/core/geo'
import { parseSettings } from '../src/store/url'
import { expect, test } from './helpers/app'
import { osmTiles } from './helpers/expected'
import { OSM_FIXTURES } from './helpers/fixtures-dir'

const Q = '?foot=100'

/**
 * `tile.openstreetmap.org` has two consumers. The Panel opens on the Region tab, so Leaflet's mini-map mounts on
 * every page load and fetches its own tiles at its own zoom; only the texture pipeline's zoom is this spec's
 * business. There are no fixtures for the mini-map's zoom, so those requests 404 into `osmAbsent` — expected,
 * and filtered out by the same `atZoom` the request assertions use. At the TEXTURE zoom an absent fixture is
 * never expected, and is asserted against: the router records a request before it decides to 404 (tiles.ts:97),
 * so without that assertion a deleted fixture set leaves every count and key here green over an all-tint mosaic.
 */
const atZoom = (keys: readonly string[], z: string) => keys.filter((k) => k.startsWith(`${z}/`))
/** The oracle's own keys are `z/x/y`, so the texture zoom comes from the rule in `src/core/texture`, not a literal. */
const zoomOf = (keys: string[]) => keys[0]!.split('/')[0]!
/** The only record of the measured counts on a CI run — an assertion prints its threshold, never its margin. */
const log = (what: string, value: unknown) => console.log(`[texture] ${what}`, value)

/** Both radiogroups (toolbar and Relief tab) carry `aria-label="texture"`, so every selector here is scoped to
 *  `relief.toolbar`; an unscoped one matches two elements and fails on strictness. */

/** The internal waits sum to ~150 s at worst (a 30 s `open()`, a 1 s settle and two 60 s polls), which the
 *  config's 90 s default (playwright.config.ts:21) would cut off mid-poll. These tests run in seconds, so a
 *  hung one should not burn five CI minutes either. */
const BUDGET = 180_000

test('[§5 UC7][Ruling 7] the default map texture fetches exactly the OSM set once; a toggle neither rebuilds nor refetches', async ({ relief, page }) => {
  test.setTimeout(BUDGET)
  await relief.open(Q)
  const set = osmTiles(Q)
  const z = zoomOf(set)
  expect(set.length, 'the oracle names a non-empty texture set').toBeGreaterThan(0)
  await expect.poll(() => atZoom(relief.tiles.osmRequests, z).length, { timeout: 60_000 }).toBe(set.length)
  expect([...atZoom(relief.tiles.osmRequests, z)].sort()).toEqual([...set].sort())
  expect(atZoom(relief.tiles.osmAbsent, z), 'every texture tile was served from a committed fixture').toEqual([])

  log('texture zoom / set size', `z${z} / ${set.length}`)
  log('osm requests: all / at texture zoom', `${relief.tiles.osmRequests.length} / ${atZoom(relief.tiles.osmRequests, z).length}`)
  const { builds } = await relief.probe()
  const texture = relief.toolbar.getByRole('radiogroup', { name: 'texture' })
  await texture.getByRole('radio', { name: 'Plain' }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('tex')).toBe('plain')
  await texture.getByRole('radio', { name: 'Map' }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('tex')).toBe('map')
  /** Long enough for a refetch to have started and been recorded, had the store forgotten the mosaic. */
  await page.waitForTimeout(1_000)
  expect((await relief.probe()).builds, 'UC7: a texture toggle never rebuilds').toBe(builds)
  expect(atZoom(relief.tiles.osmRequests, z).length, 'the mosaic is kept; toggling back does not refetch').toBe(set.length)
})

test('[Ruling 7] the texture pipeline asks OSM for nothing under tex=plain; the toggle to map fetches the set and uploads it', async ({ relief, page }) => {
  test.setTimeout(BUDGET)
  const plain = `${Q}&tex=plain`
  await relief.open(plain)
  const set = osmTiles(plain)
  const z = zoomOf(set)
  expect(set.length, 'the oracle names a non-empty texture set').toBeGreaterThan(0)
  await page.waitForTimeout(1_000)
  expect(atZoom(relief.tiles.osmRequests, z), 'plain asks OSM for nothing').toEqual([])

  /** The baseline for the upload delta: three's placeholder textures and every label texture are already up, so
   *  `uploads` (texImage2D + texStorage2D) and `subUploads` (texSubImage2D) are both non-zero before the toggle.
   *  The claim is the growth across the mosaic landing — the only texture this click adds — never `> 0`. */
  const base = await relief.probe()
  await relief.toolbar.getByRole('radiogroup', { name: 'texture' }).getByRole('radio', { name: 'Map' }).click()
  await expect.poll(() => atZoom(relief.tiles.osmRequests, z).length, { timeout: 60_000 }).toBe(set.length)
  expect([...atZoom(relief.tiles.osmRequests, z)].sort()).toEqual([...set].sort())
  expect(atZoom(relief.tiles.osmAbsent, z), 'every texture tile was served from a committed fixture').toEqual([])
  /** `subUploads` is the signal: a `DataTexture` reaches the GPU as one `texStorage2D` (in `uploads`) plus one
   *  `texSubImage2D` (in `subUploads`), in that order. A sum of the two deltas would also be satisfied by a
   *  stray `texImage2D` placeholder while the mosaic never uploaded at all, so both are asserted separately. */
  await expect.poll(async () => (await relief.probe()).textures.subUploads - base.textures.subUploads, {
    timeout: 60_000,
  }).toBeGreaterThan(0)
  const done = await relief.probe()
  expect(done.textures.uploads - base.textures.uploads, 'the mosaic got a texture of its own').toBeGreaterThan(0)
  log('upload delta: uploads / subUploads', `${done.textures.uploads - base.textures.uploads} / ${done.textures.subUploads - base.textures.subUploads}`)
})

/** The tile the region's own centre sits in, so what it covers is inside the print square and not merely
 *  inside the 45° fetch box — a corner tile of that box is never sampled and its absence would be invisible.
 *  Derived through the app's own projection at the app's own texture zoom; nothing here is a pinned key. */
function centreTile(query: string, z: number): string {
  const { region } = parseSettings(query)
  const t = lonLatToTile(region.lon, region.lat, z)
  return `${z}/${Math.floor(t.x)}/${Math.floor(t.y)}`
}

test('[§4.1] one texture tile 404s: the hole is painted the plain tint and the mosaic still reaches the GPU', async ({ relief }) => {
  test.setTimeout(BUDGET)
  const plain = `${Q}&tex=plain`
  const set = osmTiles(plain)
  const z = zoomOf(set)
  const hole = centreTile(plain, Number(z))
  expect(set, 'the hole is one of the tiles the texture asks for').toContain(hole)
  /** Without a fixture the tile would 404 on its own and the injection would prove nothing — the same guard
   *  errors.spec puts on its elevation hole. */
  expect(existsSync(path.join(OSM_FIXTURES, `${hole}.png`)), 'the hole tile has a fixture, so its 404 is injected').toBe(true)
  relief.tiles.osmMissing.add(hole)

  await relief.open(plain)
  const base = await relief.probe()
  await relief.toolbar.getByRole('radiogroup', { name: 'texture' }).getByRole('radio', { name: 'Map' }).click()
  await expect.poll(() => atZoom(relief.tiles.osmRequests, z).length, { timeout: 60_000 }).toBe(set.length)
  expect(atZoom(relief.tiles.osmAbsent, z), 'the other tiles were all served from committed fixtures').toEqual([])

  /** A partial miss is not an error (§4.1): the mosaic resolves with a hole in it and still uploads. */
  await expect.poll(async () => (await relief.probe()).textures.subUploads - base.textures.subUploads, {
    timeout: 60_000,
  }).toBeGreaterThan(0)
  const { tint } = (await relief.probe()).textures
  expect(tint.texels, 'the mosaic upload was seen by the probe').toBeGreaterThan(0)
  log('tint texels / uploaded texels', `${tint.matches} / ${tint.texels}`)
  /** One z13 tile is ~3.1 km of the 8 km square, so a hole under the centre is ~15 % of the uploaded
   *  texture. The bound is a fifth of that. It is an exact-RGB count, and #d9d4c3 is not in OSM Carto's
   *  palette, so a stray match is a handful of texels and never two percent of a million. */
  expect(tint.matches / tint.texels, '§4.1: the missing tile came out #d9d4c3').toBeGreaterThan(0.02)
})

test('[§4.4] every texture tile 404s: no map, the Relief tab says so, and the next toggle retries', async ({ relief }) => {
  test.setTimeout(BUDGET)
  const set = osmTiles(Q)
  const z = zoomOf(set)
  for (const key of set) relief.tiles.osmMissing.add(key)

  await relief.open(Q)
  await expect.poll(() => atZoom(relief.tiles.osmRequests, z).length, { timeout: 60_000 }).toBe(set.length)
  await relief.tab('Relief')
  /** A mosaic of nothing but tint would upload as a convincing blank sheet; the loader throws instead, and
   *  this line is the difference the user gets to see between "no map data here" and "OSM is down". */
  await expect(relief.panel.getByText('Map texture unavailable.')).toBeVisible({ timeout: 30_000 })

  /** And the state behind that line is `idle`, not `ready`: that is what re-arms the one-fetch-per-region
   *  guard in App, so the toggle below is a real retry and not a no-op. Both radiogroups carry
   *  `aria-label="texture"`, hence the scope to the panel's own. */
  const texture = relief.panel.getByRole('radiogroup', { name: 'texture' })
  await texture.getByRole('radio', { name: 'Plain' }).click()
  await texture.getByRole('radio', { name: 'Map' }).click()
  await expect.poll(() => atZoom(relief.tiles.osmRequests, z).length, { timeout: 60_000 }).toBe(2 * set.length)

  /** Recovery: with the tiles back, the same toggle lands a map and the line goes away. */
  relief.tiles.osmMissing.clear()
  await texture.getByRole('radio', { name: 'Plain' }).click()
  await texture.getByRole('radio', { name: 'Map' }).click()
  await expect.poll(() => atZoom(relief.tiles.osmRequests, z).length, { timeout: 60_000 }).toBe(3 * set.length)
  await expect(relief.panel.getByText('Map texture unavailable.')).toHaveCount(0, { timeout: 30_000 })
  expect(atZoom(relief.tiles.osmAbsent, z), 'every 404 here was injected, never a missing fixture').toEqual([])
})
