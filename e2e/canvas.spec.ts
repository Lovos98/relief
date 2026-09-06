import type { Page } from '@playwright/test'
import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'
import { decodePng, diffRatio, nonBackgroundRatio, type Png } from './helpers/pixels'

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

type Clip = { x: number; y: number; width: number; height: number }

/**
 * OrbitControls damping decays per FRAME, not per second, so a wall-clock wait means nothing at software-GL
 * frame rates — 800 ms at 0.33 fps is zero frames, and the camera is still moving when the next capture
 * lands. Capture until two consecutive frames match instead, then the view has stopped.
 *
 * `canvas.screenshot()` is unusable here: its "waiting for element to be stable" actionability wait outlived
 * a 300 s budget at that frame rate. The canvas box is static, so a page screenshot clipped to it captures
 * exactly the same pixels without the wait.
 *
 * "Stopped" is `diffRatio === 0`, not byte-identical frames. Damping decays by 0.9 per frame until it hits
 * three.js's 1e-6 cutoff, ~130 frames later; at ~0.7 fps that tail outlasts any sane budget, and measured
 * runs confirmed it — every camera settle burned a full 180 s and still returned a moving frame. The tail is
 * sub-pixel, so `diffRatio` (which ignores per-channel differences under its tolerance) reads zero long
 * before the bytes converge. It is also the metric the assertions below use, so "settled" means settled by
 * the same measure the test judges by.
 *
 * Failing to settle throws. A moving frame is not evidence: as a baseline it makes the next comparison
 * vacuous, because residual damping alone can carry a diff past its threshold.
 *
 * 150 s, so that four settles plus `open()` and the captures stay under the test's 900 s cap — the settle
 * failure is then what fires, never a test timeout that says nothing about the view.
 */
const SETTLE_MS = 150_000

async function settled(page: Page, clip: Clip): Promise<Png> {
  const deadline = Date.now() + SETTLE_MS
  let prev = decodePng(await page.screenshot({ clip }))
  for (;;) {
    await page.waitForTimeout(300)
    const next = decodePng(await page.screenshot({ clip }))
    const ratio = diffRatio(prev, next)
    if (ratio === 0) return next
    if (Date.now() > deadline) throw new Error(`frame did not settle within ${SETTLE_MS} ms (last diff ${ratio})`)
    prev = next
  }
}

/** The only record of the measured ratios on a CI run — an assertion prints its threshold, never its margin. */
const log = (what: string, value: number) => console.log(`[canvas] ${what}`, value)

test('[§6] the canvas shows the relief; drag orbits, scroll zooms, R returns to the home view', async ({ relief, page }) => {
  test.setTimeout(900_000)
  await page.setViewportSize(WINDOW)
  await relief.open(Q)
  const clip = (await page.locator('canvas').boundingBox())!
  const home = await settled(page, clip)
  log('non-background', nonBackgroundRatio(home))
  expect(nonBackgroundRatio(home), 'not a blank frame').toBeGreaterThan(0.05)

  const cx = clip.x + clip.width / 2, cy = clip.y + clip.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 200, cy + 60, { steps: 12 })
  await page.mouse.up()
  const orbited = await settled(page, clip)
  log('drag diff', diffRatio(home, orbited))
  expect(diffRatio(home, orbited), 'drag changed the view').toBeGreaterThan(0.02)

  await page.mouse.move(cx, cy)
  await page.mouse.wheel(0, -600)
  const zoomed = await settled(page, clip)
  log('wheel diff', diffRatio(orbited, zoomed))
  expect(diffRatio(orbited, zoomed), 'scroll changed the view').toBeGreaterThan(0.02)

  await page.keyboard.press('r')
  const reset = await settled(page, clip)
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
