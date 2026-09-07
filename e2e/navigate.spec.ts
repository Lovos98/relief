import { metersToLonLat } from '../src/core/geo'
import { expect, test } from './helpers/app'
import { expectedFor, placeFixture } from './helpers/expected'

const log = (what: string, value: unknown) => console.log(`[navigate] ${what}`, value)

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

  // Not for the poll below, which a null `before` would fail at the direction assertion anyway: `Number(null)`
  // is 0, which would silently put `widthDeg` and `dLon` on the equator instead of failing.
  expect(before.get('lat'), 'the URL carries the centre').not.toBeNull()
  expect(before.get('lon'), 'the URL carries the centre').not.toBeNull()
  await expect.poll(() => new URL(page.url()).searchParams.get('lon')).not.toBe(before.get('lon'))
  const after = new URL(page.url()).searchParams
  expect(Number(after.get('lon'))).toBeGreaterThan(Number(before.get('lon'))) // dragged east
  expect(Number(after.get('lat'))).toBeLessThan(Number(before.get('lat'))) // and south

  /** Direction alone is green for ANY magnitude — a scale bug in the drag moves the centre the right way and
   *  passes every other assertion here. Unlike the 3D camera, which drag.spec has to bound loosely because
   *  pixels-to-millimetres is the camera's zoom, the mini-map's magnitude is derivable: `RegionSquare` moves the
   *  centre by the pointer's own lat/lng delta (MiniMap.tsx), `regionCorners` offsets ±half a span through one
   *  `cos(lat)`, and Leaflet's Web Mercator x is linear in longitude — so at rot 0 the polygon's box spans one
   *  region width by one region height, and a drag of N px must move the centre N / span of one.
   *
   *  Most of the tolerance is a computed error term. `boundingBox()` includes the polygon's 2 px stroke
   *  (`weight: 2`) where the region does not, so the true span is `spanPx − 2` and the ratio should land on
   *  `spanPx / (spanPx − 2)`; computing it per run instead of hand-waving a range means an integer-zoom snap in
   *  `fitBounds` (MiniMap.tsx:81) moves the allowance with the polygon it shrinks.
   *
   *  Measured 2026-09-07, both axes logged every run: the box is 85 × 84 px — square, as it must be, since
   *  `geo.ts` divides longitude by `cos(lat)` and Mercator multiplies it back. The model predicts 1.0241 (lon)
   *  and 1.0244 (lat). Longitude lands on 1.0248, within 0.07 %. **Latitude lands on 1.0128 — 1.13 % BELOW the
   *  model, and that 1.13 % is unexplained.** It is ~0.11 px on a 10 px drag, which the 40 px axis would divide
   *  by four into the noise; the two candidates named here are both far too small to be it — `round6` on the
   *  committed centre is 0.006 %, and Mercator's stretch across the square is 0.155 % edge to edge, worth 0.01 %
   *  over a 10 px drag.
   *
   *  So the 2 % pad is NOT spare headroom: on the lat axis it is the only thing covering that residual, and it
   *  leaves 2.3 % to the floor. Do not tighten it — and do not assume, as an earlier version of this comment did,
   *  that the error is one-sided because the stroke can only inflate the span. Something moves latitude the other
   *  way. Explain the 1.13 % before touching either bound.
   *
   *  The spans come from the app's own `metersToLonLat`, so a projection change moves the yardstick with the value
   *  it judges — drag.spec's construction, one file over. The lat bound is worth less than the lon one (a
   *  shared-path scale bug moves both axes), but a sign left beside a pinned sibling teaches the next author that
   *  the rule is optional. */
  const lat0 = Number(before.get('lat')), lon0 = Number(before.get('lon'))
  const sizeM = Number(after.get('size')) * 1000
  expect(sizeM, 'the URL carries the region size the spans are derived from').toBeGreaterThan(0)
  const bound = (axis: string, moved: number, dragPx: number, spanPx: number, spanDeg: number) => {
    const expected = (dragPx / spanPx) * spanDeg
    const slack = 2 / spanPx + 0.02
    log(`${axis}: moved / expected`, `${moved / expected} (span ${spanPx} px, allowance ${1 + slack})`)
    expect(moved, `${axis}: ${dragPx} px of drag is ${dragPx} px worth of region, not a province`).toBeLessThan((1 + slack) * expected)
    expect(moved, `${axis}: and not a fraction of that either`).toBeGreaterThan(0.99 * expected)
  }
  bound('lon', Math.abs(Number(after.get('lon')) - lon0), 40, box.width, Math.abs(metersToLonLat(lat0, lon0, sizeM, 0).lon - lon0))
  bound('lat', Math.abs(Number(after.get('lat')) - lat0), 10, box.height, Math.abs(metersToLonLat(lat0, lon0, 0, sizeM).lat - lat0))
  // The released centre decides the box, so the tile count comes from the oracle over that centre — a
  // literal 9 would be a guess about where the shifted box falls between tiles.
  const e = expectedFor(`${Q}&lat=${after.get('lat')}&lon=${after.get('lon')}`)
  await expect.poll(() => relief.tiles.requests.length).toBe(requests + e.tiles.length)
})

/** §6: the four corner coordinates this spec's region implies, from `src/core/geo.ts`'s `regionCorners`, in its
 *  order — NW, NE, SE, SW of the *unrotated* frame, which is the order the labels are mounted in. Literal, and
 *  deliberately not recomputed by calling `regionCorners` here: a spec that re-ran the implementation to build its
 *  own expectation would assert the code against itself and stay green through a corner-index swap. */
const CORNERS_ROT0 = [
  '50.9190° N · 4.6441° E',
  '50.9190° N · 4.7580° E',
  '50.8471° N · 4.7580° E',
  '50.8471° N · 4.6441° E',
]
const CORNERS_ROT30 = [
  '50.8962° N · 4.6233° E',
  '50.9322° N · 4.7219° E',
  '50.8699° N · 4.7789° E',
  '50.8340° N · 4.6802° E',
]

test('[§6] the four corner labels carry the rotated corners’ coordinates, and cost no build of their own', async ({ relief, page }) => {
  // Falsifiable: the two rotations share no label, so the pair pins the corner order and the rotation maths both.
  expect(CORNERS_ROT30.filter((t) => CORNERS_ROT0.includes(t))).toEqual([])
  await relief.open(Q)
  const rotated = expectedFor(`${Q}&rot=30`)
  const labels = page.getByTestId('corner-label')
  await expect(labels).toHaveCount(4)
  await expect(labels).toHaveText(CORNERS_ROT0)
  /** The text says which corner a label NAMES; only the geometry says it is DRAWN there. The mesh corners project
   *  under the iso camera to a diamond, so `CornerLabels`' position order reads off as [0] topmost, [1] rightmost,
   *  [2] bottommost, [3] leftmost. Without this, swapping two of those positions leaves every string untouched. */
  const boxes = await Promise.all((await labels.all()).map(async (l) => (await l.boundingBox())!))
  const cx = boxes.map((b) => b.x + b.width / 2)
  const cy = boxes.map((b) => b.y + b.height / 2)
  expect(
    [cy.indexOf(Math.min(...cy)), cx.indexOf(Math.max(...cx)), cy.indexOf(Math.max(...cy)), cx.indexOf(Math.min(...cx))],
    'drawn clockwise from the top: NW, NE, SE, SW',
  ).toEqual([0, 1, 2, 3])
  const { builds } = await relief.probe()

  await relief.tab('Region')
  await relief.setStepper('rot', 30)
  await expect(labels).toHaveText(CORNERS_ROT30)
  // The rebuild has to land before the count is read, or a slow worker would read the build as never posted.
  await expect(relief.overlay).toContainText(`${rotated.hMin} – ${rotated.hMax} m · ${rotated.plateauCount} plateaus`)
  expect((await relief.probe()).builds, 'the rotation rebuilt once; the labels post nothing').toBe(builds + 1)
})
