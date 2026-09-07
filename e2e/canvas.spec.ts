import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'
import { settled } from './helpers/frames'
import { diffRatio, nonBackgroundRatio } from './helpers/pixels'

/**
 * The grid is footprint-driven, so the footprint is the render-cost dial: 100 mm is a 200² grid against the
 * 594² of the default 297 mm. None of the claims below depend on grid size, and frame rate is what this
 * whole file is bottlenecked on.
 */
const Q = '?foot=100'

/**
 * The visual test also shrinks the window. The camera is fixed in world units and never fits to the plate,
 * so at the default 1280×720 a 100 mm plate covers only 0.0461 of the canvas — under the 0.05 that "not a
 * blank frame" demands, failing the assertion on a perfectly good render. A short canvas crops away the
 * empty sky the relief never occupies: measured at the default footprint, the same scene reads 0.2026 on a
 * 960×720 canvas and 0.5285 on an 800×300 one, so the 800×600 window lifts 100 mm clear of the threshold
 * while keeping the cheap grid. Fewer fragments per frame is the second reason.
 */
const WINDOW = { width: 800, height: 600 }

/** The only record of the measured ratios on a CI run — an assertion prints its threshold, never its margin. */
const log = (what: string, value: number) => console.log(`[canvas] ${what}`, value)

test('[§6] the canvas shows the relief; right-drag orbits, scroll zooms, R returns to the home view', async ({ relief, page }) => {
  test.setTimeout(900_000)
  await page.setViewportSize(WINDOW)
  await relief.open(Q)
  const clip = (await page.locator('canvas').boundingBox())!
  const home = await settled(page, clip)
  const before = new URL(page.url()).searchParams
  log('non-background', nonBackgroundRatio(home))
  expect(nonBackgroundRatio(home), 'not a blank frame').toBeGreaterThan(0.05)

  /** Right button, because that is the one that orbits: §6 gives the left button to DragRegion, which pans the
   *  region and commits a new centre 300 ms after release. `r` resets the camera and not the region (IsoCamera),
   *  so a left-drag here would move the relief out from under `home` and no reset could ever bring it back. */
  const cx = clip.x + clip.width / 2, cy = clip.y + clip.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(cx + 200, cy + 60, { steps: 12 })
  await page.mouse.up({ button: 'right' })
  const orbited = await settled(page, clip)
  log('orbit diff', diffRatio(home, orbited))
  expect(diffRatio(home, orbited), 'the orbit changed the view').toBeGreaterThan(0.02)

  await page.mouse.move(cx, cy)
  await page.mouse.wheel(0, -600)
  const zoomed = await settled(page, clip)
  log('wheel diff', diffRatio(orbited, zoomed))
  expect(diffRatio(orbited, zoomed), 'scroll changed the view').toBeGreaterThan(0.02)

  await page.keyboard.press('r')
  const reset = await settled(page, clip)
  /** `home` is only the right target while the region has not moved — the premise that rotted when the left button
   *  became a pan. Pinned here so a future remap fails by name instead of as an unexplained pixel diff. */
  const after = new URL(page.url()).searchParams
  expect([after.get('lat'), after.get('lon')], 'nothing above moved the region').toEqual([before.get('lat'), before.get('lon')])
  log('reset diff', diffRatio(home, reset))
  expect(diffRatio(home, reset), 'R restores the home frame').toBeLessThan(0.005)
})

test('[item 11] GPU buffers stay flat across rebuilds: every rebuild deletes what the previous one created', async ({ relief, page }) => {
  test.setTimeout(600_000)
  await relief.open(Q)
  // A settled frame means at least two frames rendered, so every buffer the first geometry needs is uploaded.
  // A bare wall-clock wait can read `live0` mid-upload, and no later poll would ever match that partial count.
  await settled(page, (await page.locator('canvas').boundingBox())!)
  const first = await relief.probe()
  const live0 = first.buffers.created - first.buffers.deleted
  expect(first.buffers.created).toBeGreaterThan(0)

  await relief.tab('Relief')
  for (const step of [15, 20, 25, 30]) {
    const e = expectedFor(`${Q}&step=${step}`)
    const createdBefore = (await relief.probe()).buffers.created
    await relief.setStepper('step', step)
    // 30 s, not the config's 10 s: under runner load the overlay is still `… · building…` well past 10 s.
    await expect(relief.overlay).toContainText(`${e.hMin} – ${e.hMax} m · ${e.plateauCount} plateaus`, { timeout: 30_000 })
    // three.js uploads a geometry's buffers only when a frame renders it, and `dispose()` deletes only what
    // was uploaded. Between frames the counters are mid-swap, so wait for the upload before balancing them.
    await expect.poll(async () => (await relief.probe()).buffers.created, { timeout: 30_000 }).toBeGreaterThan(createdBefore)
    await expect.poll(async () => { const p = await relief.probe(); return p.buffers.created - p.buffers.deleted }, { timeout: 30_000 }).toBe(live0)
    console.log(`[canvas] buffers after step ${step}`, JSON.stringify((await relief.probe()).buffers))
  }
  const last = await relief.probe()
  // Four rebuilds, each replacing position + uv + index (+ contours): deletions prove disposal ran, not just that nothing was uploaded.
  expect(last.buffers.deleted - first.buffers.deleted).toBeGreaterThanOrEqual(4 * 3)
  expect(last.buffers.created - last.buffers.deleted).toBe(live0)
})
