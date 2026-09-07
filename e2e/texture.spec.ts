import { expect, test } from './helpers/app'
import { osmTiles } from './helpers/expected'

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
