import { expect, test } from './helpers/app'
import { expectedFor, placeFixture } from './helpers/expected'

// Texture off: this spec is about where the region goes, not what it looks like.
const Q = '?foot=100&tex=plain'

test('[§5 UC2] search on Enter, pick a result, the region jumps there and rebuilds', async ({ relief, page }) => {
  await relief.open(Q)
  const p = placeFixture('rotselaar')
  const e = expectedFor(`${Q}&lat=${p.lat}&lon=${p.lon}`)
  const requests = relief.tiles.requests.length
  await relief.tab('Region')
  const box = page.locator('#search')
  await box.fill('Rotselaar')
  await box.press('Enter')
  const results = page.getByRole('list', { name: 'search results' })
  await expect(results.getByRole('button').first()).toHaveText(p.name)
  await expect(relief.panel.getByText('Search by Nominatim · © OpenStreetMap contributors')).toBeVisible()
  expect(relief.tiles.searches.map((s) => s.q)).toEqual(['Rotselaar'])

  await results.getByRole('button').first().click()
  await expect(relief.overlay).toContainText(`${Math.abs(p.lat).toFixed(4)}° N · ${Math.abs(p.lon).toFixed(4)}° E`)
  await expect(relief.overlay).toContainText(`${e.hMin} – ${e.hMax} m · ${e.plateauCount} plateaus`, { timeout: 30_000 })
  expect(relief.tiles.requests.length).toBe(requests + e.tiles.length)
})

test('[Ruling 2] two searches are at least a second apart and never fire per keystroke', async ({ relief, page }) => {
  await relief.open(Q)
  await relief.tab('Region')
  const box = page.locator('#search')
  // Real keystrokes, not `fill`: a per-key search would put six entries in `searches` before the Enter.
  await box.pressSequentially('Leuven', { delay: 50 })
  await page.waitForTimeout(700)
  expect(relief.tiles.searches).toHaveLength(0)

  await box.press('Enter')
  // Enter in the input clicks the form's submit button, which is disabled while a search is in flight —
  // so wait for the first result list before typing the second query, or the second Enter is swallowed.
  await expect(page.getByRole('list', { name: 'search results' })).toBeVisible()
  await box.fill('Tremelo')
  await box.press('Enter')
  await expect.poll(() => relief.tiles.searches.length).toBe(2)
  // `at` is stamped in the router, downstream of the app's 1 s gate: the setTimeout resolution and the hop
  // into the route handler can shave a few ms off the nominal second, so allow 50 ms of slack.
  expect(relief.tiles.searches[1]!.at - relief.tiles.searches[0]!.at).toBeGreaterThanOrEqual(950)
})

test('[§5 UC3] dragging the square on the mini-map moves the centre on release only', async ({ relief, page }) => {
  await relief.open(Q)
  await relief.tab('Region')
  const map = page.getByTestId('minimap')
  await expect(map.getByText('OpenStreetMap contributors')).toBeVisible()
  const square = map.locator('path.leaflet-interactive')
  await expect(square).toBeVisible()
  const box = (await square.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const before = new URL(page.url()).searchParams
  const requests = relief.tiles.requests.length

  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 40, cy + 10, { steps: 8 })
  expect(relief.tiles.requests.length, 'no load during the drag').toBe(requests)
  await page.mouse.up()

  await expect.poll(() => new URL(page.url()).searchParams.get('lon')).not.toBe(before.get('lon'))
  const after = new URL(page.url()).searchParams
  expect(Number(after.get('lon'))).toBeGreaterThan(Number(before.get('lon'))) // dragged east
  expect(Number(after.get('lat'))).toBeLessThan(Number(before.get('lat'))) // and south
  // The released centre decides the box, so the tile count comes from the oracle over that centre — a
  // literal 9 would be a guess about where the shifted box falls between tiles.
  const e = expectedFor(`${Q}&lat=${after.get('lat')}&lon=${after.get('lon')}`)
  await expect.poll(() => relief.tiles.requests.length).toBe(requests + e.tiles.length)
})
