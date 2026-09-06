import { expect, READY, test } from './helpers/app'
import { expectedFor, fixtureTile, placeFixture } from './helpers/expected'
import { breakNextBuild } from './helpers/hooks'

const HOLE = '12/2102/1374' // south-east tile of the default box; it lies under the region, so its absence reaches the raster
// The A3 default is covered by load.spec and export.spec; nothing here depends on the grid size, and a
// 200² grid keeps all four loads inside the test budget on software GL.
const Q = '?foot=100'

test('[§5 UC11] one missing tile: partial banner with the count, Region tab flagged, retry fills the hole', async ({ relief, page }) => {
  // Without a fixture the tile would 404 anyway and the test would pass for the wrong reason.
  expect(fixtureTile(HOLE), 'the hole tile has a fixture, so its 404 is injected').not.toBeNull()
  relief.tiles.missing.add(HOLE)
  const partial = expectedFor(Q, { missing: new Set([HOLE]) })
  const full = expectedFor(Q)
  expect(partial.hMin).not.toBe(full.hMin) // the 0 m fill is visible in the range, so the test is meaningful

  await relief.open(Q)
  await expect(relief.overlay).toContainText(`${partial.hMin} – ${partial.hMax} m · ${partial.plateauCount} plateaus`)
  await expect(page.getByRole('tab', { name: 'Region !' })).toBeVisible()
  await relief.tab('Region')
  await expect(relief.panel.getByRole('status')).toHaveText(/Partial data: 1 tile missing/)

  relief.tiles.missing.clear()
  await relief.panel.getByRole('button', { name: 'Retry' }).click()
  // Retry re-enters the whole load (store/terrain.ts `retry` → `load`): nine tiles refetched and decoded,
  // resampled, then rebuilt in the worker. Same budget the all-failing test's retry gets below.
  await expect(relief.overlay).toContainText(`${full.hMin} – ${full.hMax} m · ${full.plateauCount} plateaus`, { timeout: 30_000 })
  await expect(relief.panel.getByRole('status')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Region', exact: true })).toBeVisible()
})

test('[§4.4] every tile failing: two retries each, then the error banner; retry recovers', async ({ relief, page }) => {
  relief.tiles.failing = 'all'
  const e = expectedFor(Q)
  await relief.goto(Q)
  await relief.tab('Region')
  // The Retry button lives inside the alert, so the element's text is the message followed by "Retry" —
  // same shape as the partial banner's status above, hence the same unanchored-regex assertion.
  await expect(relief.panel.getByRole('alert')).toHaveText(/^Could not reach the elevation service\./, { timeout: 15_000 })
  await expect(page.getByRole('tab', { name: 'Region !' })).toBeVisible()
  await expect(relief.overlay).not.toHaveText(READY)
  // 9 tiles × (1 attempt + 2 retries)
  expect(relief.tiles.requests).toHaveLength(27)
  for (const key of e.tiles) expect(relief.tiles.requests.filter((k) => k === key)).toHaveLength(3)

  relief.tiles.failing = new Set()
  await relief.panel.getByRole('button', { name: 'Retry' }).click()
  await expect(relief.overlay).toHaveText(READY, { timeout: 30_000 })
  await expect(relief.overlay).toContainText(`${e.hMin} – ${e.hMax} m · ${e.plateauCount} plateaus`)
  await expect(relief.panel.getByRole('alert')).toHaveCount(0)
})

test('[§4.3] a worker failure shows a banner, keeps the previous relief, and the next rebuild succeeds', async ({ relief, page }) => {
  await relief.open(Q)
  const before = expectedFor(Q)
  const after = expectedFor(`${Q}&step=30`)

  await breakNextBuild(page)
  await relief.tab('Relief')
  await relief.setStepper('step', 20)
  // Unscoped is safe: the Panel unmounts the inactive tabs, so the Region tab's error alert cannot
  // co-exist with the overlay's build-error one while the Relief tab is showing.
  const banner = page.getByRole('alert')
  await expect(banner).toBeVisible()
  await expect(banner).not.toBeEmpty()
  await expect(relief.overlay).toContainText(`${before.plateauCount} plateaus`) // the old geometry stays (§4.3)

  await relief.setStepper('step', 30)
  await expect(relief.overlay).toContainText(`${after.hMin} – ${after.hMax} m · ${after.plateauCount} plateaus`)
  await expect(banner).toHaveCount(0)
})

test('[item 3] two overlapping loads: the older one resolving last does not overwrite the newer raster', async ({ relief, page }) => {
  await relief.open(Q)
  // The centre steppers are gone (§5 UC2 owns the centre now), so the two loads are two search picks.
  const pa = placeFixture('rotselaar'), pb = placeFixture('tremelo')
  const a = expectedFor(`${Q}&lat=${pa.lat}&lon=${pa.lon}`)
  const b = expectedFor(`${Q}&lat=${pb.lat}&lon=${pb.lon}`)
  expect(`${a.hMin}-${a.hMax}`).not.toBe(`${b.hMin}-${b.hMax}`) // distinguishable outcomes

  const pick = async (query: string, name: string) => {
    const box = page.locator('#search')
    await box.fill(query)
    await box.press('Enter')
    const first = page.getByRole('list', { name: 'search results' }).getByRole('button').first()
    await expect(first).toHaveText(name)
    await first.click()
  }

  relief.tiles.delayNext(a.tiles.length, 2_500) // load A's tiles are slow
  await relief.tab('Region')
  const issued = relief.tiles.requests.length
  await pick('Rotselaar', pa.name)
  await expect.poll(() => relief.tiles.requests.length).toBe(issued + a.tiles.length)
  // The 1 s Nominatim gate delays the second search, not its load: B's pick lands about a second in,
  // well inside A's 2 500 ms delay, and B's tiles are served immediately.
  await pick('Tremelo', pb.name)

  await expect(relief.overlay).toContainText(`${Math.abs(pb.lat).toFixed(4)}° N · ${Math.abs(pb.lon).toFixed(4)}° E`)
  await expect(relief.overlay).toContainText(`${b.hMin} – ${b.hMax} m · ${b.plateauCount} plateaus`, { timeout: 15_000 })
  await relief.page.waitForTimeout(3_000) // A's delayed tiles have landed by now; the guard must have dropped them
  await expect(relief.overlay).toContainText(`${b.hMin} – ${b.hMax} m · ${b.plateauCount} plateaus`)
})
