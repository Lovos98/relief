import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'

const DEFAULT_URL = '?lat=50.883073&lon=4.701060&size=8&rot=0&step=10&plate=5&base=3&smooth=1.5&foot=297&bed=x1&margin=5&contours=1&cuts=0'

test('[§5 UC1] opening the app loads Leuven, builds the relief in the worker and populates the URL', async ({ relief, page }) => {
  const e = expectedFor('')
  const t0 = Date.now()
  await relief.open()
  expect(Date.now() - t0, 'UC1: "within a few seconds"').toBeLessThan(20_000)

  // Overlay: coordinates and size from settings; range and plateau count from the worker's geometry — the worker is wired.
  await expect(relief.overlay).toContainText('50.8831° N · 4.7011° E')
  await expect(relief.overlay).toContainText(`8 × 8 km · ${e.hMin} – ${e.hMax} m · ${e.plateauCount} plateaus`)

  // Exactly one build message for one load (store guard); nothing exported.
  const probe = await relief.probe()
  expect(probe.builds).toBe(1)
  expect(probe.exports).toBe(0)

  // UC1 / UC10: the URL is written on load, every key, in this order, lat/lon widened to six decimals.
  expect(new URL(page.url()).search).toBe(DEFAULT_URL)
})

test('[§4.4] the fetch pipeline requests exactly the 45°-box tile set at the chosen zoom, each once', async ({ relief }) => {
  const e = expectedFor('')
  await relief.open()
  expect(e.z).toBe(12)
  expect(e.tiles).toHaveLength(9)
  // Same members, each requested exactly once — no retries on a healthy server, no double load.
  expect([...relief.tiles.requests].sort()).toEqual([...e.tiles].sort())

  // Region tab reads the same facts back.
  await relief.tab('Region')
  await expect(relief.panel.getByText('Terrarium · z12 · 24 m/px')).toBeVisible()
  await expect(relief.panel.getByText(/^9 · \d+\.\d MB$/)).toBeVisible()
  await expect(relief.panel.getByText(`${e.hMin} – ${e.hMax} m`)).toBeVisible()
})

test('[§8] no request leaves the fixture set', async ({ relief }) => {
  await relief.open()
  // The `relief` fixture asserts `tiles.leaks` is empty on teardown; this test exists so the property has a name in the report.
  expect(relief.tiles.leaks).toEqual([])
  for (const key of relief.tiles.requests) expect(key).toMatch(/^12\/210[012]\/137[0-4]$/)
})
