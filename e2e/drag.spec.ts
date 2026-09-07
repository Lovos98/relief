import { metersToLonLat } from '../src/core/geo'
import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'
import { settled } from './helpers/frames'
import { diffRatio } from './helpers/pixels'

/** Texture off: this spec is about where the region goes, not what it looks like. `foot=100` is the render-cost
 *  dial canvas.spec explains — a 200² grid instead of 594² — and software WebGL is what these two tests are
 *  bottlenecked on. */
const Q = '?foot=100&tex=plain'
/** Same reason as canvas.spec: a short window crops the empty sky, so a pan is a large fraction of the frame. */
const WINDOW = { width: 800, height: 600 }

/**
 * The camera sits at `[d, 0.8d, d]` looking at the origin (IsoCamera), so its world X axis — screen-right — is
 * `(1, 0, -1)/√2`: a horizontal drag pulls the ground plane east AND north by the same amount. `dragToCentre`
 * (src/core/geo.ts) takes `east = -dxMM`, `north = +dzMM` and rotates by `region.rotationDeg`, which is 0 here,
 * so a rightward drag moves the centre west and south. Both values fall; neither stays put.
 */
const DRAG_PX = 120

/** The only record of the measured values on a CI run — an assertion prints its threshold, never its margin. */
const log = (what: string, value: unknown) => console.log(`[drag] ${what}`, value)

test('[§5 UC4] left-drag pans the region: the preview follows before any load, one oracle-sized load after the 300 ms commit', async ({ relief, page }) => {
  test.setTimeout(600_000)
  await page.setViewportSize(WINDOW)
  await relief.open(Q)
  const clip = (await page.locator('canvas').boundingBox())!
  const home = await settled(page, clip)
  const before = new URL(page.url()).searchParams
  expect(before.get('lat'), 'the URL carries the centre').not.toBeNull()
  /** Logged next to the oracle's numbers for the moved region: the rebuild assertion at the end is only worth
   *  anything if the two texts differ, and this is the record that they do. */
  const homeText = await relief.overlay.textContent()
  const requests = relief.tiles.requests.length
  const { builds } = await relief.probe()
  /** Every tile of the commit's load is held for 3 s, so the assertions after the release run against a region
   *  that has moved and has no new raster yet. The router counts down per request; 100 is more than any
   *  bounding box asks for, so no tile of that load slips through early. */
  relief.tiles.delayNext(100, 3_000)

  const cx = clip.x + clip.width / 2, cy = clip.y + clip.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + DRAG_PX, cy, { steps: 10 })
  /** Judged with the button still down: the commit timer only arms on release, so a load cannot be what moved
   *  these pixels. DragGroup translating the display layers is the only candidate left. */
  const dragged = await settled(page, clip)
  log('preview diff', diffRatio(home, dragged))
  expect(diffRatio(home, dragged), 'the relief follows the cursor').toBeGreaterThan(0.02)
  expect(relief.tiles.requests.length, 'nothing is fetched while the button is down').toBe(requests)
  await page.mouse.up()

  await expect.poll(() => new URL(page.url()).searchParams.get('lat'), { timeout: 30_000 }).not.toBe(before.get('lat'))
  const after = new URL(page.url()).searchParams
  /** `Number(null)` is 0, so without these guards a URL that lost its centre altogether satisfies both
   *  inequalities below, and `expectedFor` would then quietly oracle the default region instead. */
  expect(after.get('lat'), 'the commit kept the centre in the URL').not.toBeNull()
  expect(after.get('lon'), 'the commit kept the centre in the URL').not.toBeNull()
  expect(Number(after.get('lon')), 'dragged east → centre west').toBeLessThan(Number(before.get('lon')))
  expect(Number(after.get('lat')), 'dragged north → centre south').toBeLessThan(Number(before.get('lat')))

  /** Direction alone is green for *any* magnitude, which is the class the ledger's unexplained 8.8 km jump
   *  belongs to: a `dragToCentre` scaling by `sizeKm` where it means `sizeKm * 1000`, or an `mPerMM` off by
   *  the footprint, still moves the centre the right way and every other assertion here still passes. The
   *  band is deliberately wide — pixels-to-millimetres is the camera's zoom and this spec has no business
   *  pinning it — but a 120 px drag at `foot=100` is a fraction of one region width, and not a thousandth
   *  of one either. Measured at zoom 1.6: 0.53 widths. The ceiling is 0.8 and not one full width because the
   *  jump it exists to catch is 1.10 widths: a bound that clears the single anomaly it was written for by 10 %
   *  is not a bound. At 0.8 the measured drag still has a 1.5× margin, and a milder variant of the same bug —
   *  8.0 km where the ledger's was 8.8 — no longer slips under it. The width comes from the app's own
   *  `metersToLonLat` at the pre-drag centre, so a projection change moves the yardstick with the value it judges. */
  const lat0 = Number(before.get('lat')), lon0 = Number(before.get('lon'))
  const sizeKm = Number(after.get('size'))
  expect(sizeKm, 'the URL carries the region size the width is derived from').toBeGreaterThan(0)
  const widthDeg = Math.abs(metersToLonLat(lat0, lon0, sizeKm * 1000, 0).lon - lon0)
  const dLon = Math.abs(Number(after.get('lon')) - lon0)
  log('Δlon / one region width, in degrees', `${dLon} / ${widthDeg}`)
  expect(dLon, 'a 120 px drag is a fraction of the region, not a hop to the next province').toBeLessThan(0.8 * widthDeg)
  expect(dLon, 'and not a thousandth of it either — the millimetre-to-metre scale is real').toBeGreaterThan(0.1 * widthDeg)

  /** The drag distance in millimetres is a camera-zoom question the test has no business pinning, so the load's
   *  size comes from the oracle run over the centre the app committed — not from a count copied off a run. */
  const e = expectedFor(`${Q}&lat=${after.get('lat')}&lon=${after.get('lon')}`)
  const moved = `${e.hMin} – ${e.hMax} m · ${e.plateauCount} plateaus`
  log('centre', `${before.get('lat')},${before.get('lon')} → ${after.get('lat')},${after.get('lon')}`)
  log('tiles: before / commit load', `${requests} / ${e.tiles.length}`)
  log('overlay: home / oracle for the moved region', `${homeText} / ${moved}`)
  expect(e.tiles.length, 'the moved region needs tiles').toBeGreaterThan(0)
  await expect.poll(() => relief.tiles.requests.length, { timeout: 30_000 }).toBe(requests + e.tiles.length)
  expect((await relief.probe()).builds, 'the commit does not rebuild before its raster lands').toBe(builds)
  /** `expect.poll` returns at the first match, so a leaked debounce firing a second commit one poll interval
   *  later is invisible to it. Settle, then read the same count again. */
  await page.waitForTimeout(500)
  expect(relief.tiles.requests.length, 'the commit issues one load, not two').toBe(requests + e.tiles.length)

  /** UC4's other half: the held tiles are released after 3 s and the region rebuilds to the moved region's own
   *  numbers. Without it the spec stays green when the commit issues its load and then never builds at all. */
  await expect(relief.overlay, 'the commit rebuilds once its raster lands').toContainText(moved, { timeout: 30_000 })
  expect((await relief.probe()).builds, 'the commit rebuilt exactly once').toBe(builds + 1)
})

test('[§5 UC4] right-drag orbits the camera and leaves the region alone', async ({ relief, page }) => {
  test.setTimeout(600_000)
  await page.setViewportSize(WINDOW)
  await relief.open(Q)
  const clip = (await page.locator('canvas').boundingBox())!
  const home = await settled(page, clip)
  const before = new URL(page.url()).searchParams
  expect(before.get('lat'), 'the URL carries the centre').not.toBeNull()
  const requests = relief.tiles.requests.length

  const cx = clip.x + clip.width / 2, cy = clip.y + clip.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(cx + DRAG_PX, cy + 40, { steps: 10 })
  await page.mouse.up({ button: 'right' })
  const orbited = await settled(page, clip)
  log('orbit diff', diffRatio(home, orbited))
  expect(diffRatio(home, orbited), 'the camera moved').toBeGreaterThan(0.02)

  /** Well past the 300 ms window a left-drag would have armed, so "no load" is a fact and not a race. */
  await page.waitForTimeout(1_000)
  expect(relief.tiles.requests.length, 'an orbit fetches nothing').toBe(requests)
  const after = new URL(page.url()).searchParams
  expect(after.get('lat'), 'the centre did not move').toBe(before.get('lat'))
  expect(after.get('lon'), 'the centre did not move').toBe(before.get('lon'))
})
