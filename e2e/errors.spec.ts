import { expect, READY, test } from './helpers/app'
import { expectedFor, fixtureTile } from './helpers/expected'
import { breakNextBuild } from './helpers/hooks'

const HOLE = '12/2102/1374' // south-east tile of the default box; it lies under the region, so its absence reaches the raster

test('[§5 UC11] one missing tile: partial banner with the count, Region tab flagged, retry fills the hole', async ({ relief, page }) => {
  // Without a fixture the tile would 404 anyway and the test would pass for the wrong reason.
  expect(fixtureTile(HOLE), 'the hole tile has a fixture, so its 404 is injected').not.toBeNull()
  relief.tiles.missing.add(HOLE)
  const partial = expectedFor('', { missing: new Set([HOLE]) })
  const full = expectedFor('')
  expect(partial.hMin).not.toBe(full.hMin) // the 0 m fill is visible in the range, so the test is meaningful

  await relief.open()
  await expect(relief.overlay).toContainText(`${partial.hMin} – ${partial.hMax} m · ${partial.plateauCount} plateaus`)
  await expect(page.getByRole('tab', { name: 'Region !' })).toBeVisible()
  await relief.tab('Region')
  await expect(relief.panel.getByRole('status')).toHaveText(/Partial data: 1 tile missing/)

  relief.tiles.missing.clear()
  await relief.panel.getByRole('button', { name: 'Retry' }).click()
  await expect(relief.overlay).toContainText(`${full.hMin} – ${full.hMax} m · ${full.plateauCount} plateaus`)
  await expect(relief.panel.getByRole('status')).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'Region', exact: true })).toBeVisible()
})

test('[§4.4] every tile failing: two retries each, then the error banner; retry recovers', async ({ relief, page }) => {
  relief.tiles.failing = 'all'
  const e = expectedFor('')
  await relief.goto()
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
  await relief.open()
  const before = expectedFor('')
  const after = expectedFor('?step=30')

  await breakNextBuild(page)
  await relief.tab('Relief')
  await relief.setStepper('step', 20)
  const banner = page.getByRole('alert')
  await expect(banner).toBeVisible()
  await expect(banner).not.toBeEmpty()
  await expect(relief.overlay).toContainText(`${before.plateauCount} plateaus`) // the old geometry stays (§4.3)

  await relief.setStepper('step', 30)
  await expect(relief.overlay).toContainText(`${after.hMin} – ${after.hMax} m · ${after.plateauCount} plateaus`)
  await expect(banner).toHaveCount(0)
})

test('[item 3] two overlapping loads: the older one resolving last does not overwrite the newer raster', async ({ relief }) => {
  await relief.open()
  const a = expectedFor('?lat=50.95')
  const b = expectedFor('?lat=51')
  expect(`${a.hMin}-${a.hMax}`).not.toBe(`${b.hMin}-${b.hMax}`) // distinguishable outcomes

  relief.tiles.delayNext(a.tiles.length, 2_500) // load A's tiles are slow
  await relief.tab('Region')
  const issued = relief.tiles.requests.length
  await relief.setStepper('lat', 50.95)
  await expect.poll(() => relief.tiles.requests.length).toBe(issued + a.tiles.length)
  await relief.setStepper('lat', 51) // load B, served immediately

  await expect(relief.overlay).toContainText(`51.0000° N`)
  await expect(relief.overlay).toContainText(`${b.hMin} – ${b.hMax} m · ${b.plateauCount} plateaus`, { timeout: 15_000 })
  await relief.page.waitForTimeout(3_000) // A lands now; the generation guard must drop it
  await expect(relief.overlay).toContainText(`${b.hMin} – ${b.hMax} m · ${b.plateauCount} plateaus`)
})
