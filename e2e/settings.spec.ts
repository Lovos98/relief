import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'
import { settled } from './helpers/frames'
import { diffRatio } from './helpers/pixels'

/** A 100 mm footprint builds a 200² grid instead of 594². These scenarios are about settings wiring,
 *  not mesh size, and the smaller build keeps each one well inside the test cap on a software-GL runner.
 *  The default grid stays covered by load.spec and the A3 export test. */
const Q = '?foot=100'

test('[§5 UC6] changing the step rebuilds from the cached raster: new plateau count, zero tile requests', async ({ relief }) => {
  await relief.open(Q)
  const before = expectedFor(Q)
  const after = expectedFor(`${Q}&step=20`)
  expect(after.plateauCount).not.toBe(before.plateauCount)
  const requests = relief.tiles.requests.length
  const builds = (await relief.probe()).builds

  await relief.tab('Relief')
  await relief.setStepper('step', 20)
  await expect(relief.overlay).toContainText(`${after.hMin} – ${after.hMax} m · ${after.plateauCount} plateaus`)
  // UC6's E2E claim is zero tile requests plus exactly one build. Latency is `pnpm bench`'s job.
  expect(relief.tiles.requests.length, 'UC6: no refetch').toBe(requests)
  expect((await relief.probe()).builds).toBe(builds + 1)
  /** Anchored: an unanchored `5 · ` also matches a "15 · " cell. The height beside the count is pinned with it —
   *  base 3 mm + (5 − 1) × 5 mm plates = 23.0 — because the count alone stays green for any total height. */
  await expect(relief.panel.getByText(new RegExp(`^${after.plateauCount} · 23\\.0 mm high$`))).toBeVisible()
})

test('[§5 UC10] the URL carries the change after the debounce and reloading it reproduces the state', async ({ relief, page }) => {
  await relief.open(Q)
  const after = expectedFor(`${Q}&step=20`)
  await relief.tab('Relief')
  await relief.setStepper('step', 20)
  await expect.poll(() => new URL(page.url()).searchParams.get('step'), { timeout: 2_000 }).toBe('20')

  await page.reload()
  await expect(relief.overlay).toHaveText(new RegExp(`${after.hMin} – ${after.hMax} m · ${after.plateauCount} plateaus`), { timeout: 30_000 })
  await relief.tab('Relief')
  await expect(page.locator('#step')).toHaveValue('20')
})

test('[§7.1] sigma smooths before quantising: one rebuild per change, a new plateau count, and the toggle restores the default σ', async ({ relief, page }) => {
  /** A 7 m step, not the default 10: at 10 m this fixture's plateau count only moves at σ = 10, the clamp
   *  maximum — a value a bug that clamped every input would produce too. At 7 m an interior σ = 5 is enough. */
  const q = `${Q}&step=7`
  await relief.open(q)
  const sharp = expectedFor(q)                              // σ 1.5, the default
  const blurred = expectedFor(`${q}&smooth=5`)              // σ 5 flattens the extremes into fewer plateaus
  /** The oracle runs `src/core` over the fixtures, so it would agree with a wrong answer as readily as a
   *  right one. Freezing what it produced today makes a core change that moves these fail here instead of
   *  moving the expectation with it — and the counts differing is what makes the assertions below falsifiable.
   *  Regenerate by calling `expectedFor` on the same two queries. */
  expect([sharp.hMin, sharp.hMax, sharp.plateauCount], 'fixture at σ 1.5').toEqual([11, 100, 13])
  expect([blurred.hMin, blurred.hMax, blurred.plateauCount], 'fixture at σ 5').toEqual([11, 100, 12])
  /** σ 0 is its own oracle run, not `sharp` reused: that the toggle-off state reads the same 13 as the σ 1.5
   *  default is a fact about this fixture, not a property of the state, and borrowing the number would blame the
   *  app the day a core change parts them. It buys no discrimination — `toBeDisabled()` and the URL are still the
   *  only things separating "applied σ = 0" from "changed nothing" — only honest provenance. */
  const off = expectedFor(`${q}&smooth=0`)
  expect([off.hMin, off.hMax, off.plateauCount], 'fixture at σ 0').toEqual([11, 100, 13])
  const requests = relief.tiles.requests.length
  const { builds } = await relief.probe()

  await relief.tab('Relief')
  const sigma = page.locator('#sigma')
  await expect(sigma).toHaveValue('1.5')
  await relief.setStepper('sigma', 5)
  // Both sides measure the range on the resampled raster *before* the blur — `sample()` in store/terrain.ts,
  // its own loop in expected.ts — so the range is a nothing-else-moved anchor, not evidence the blur ran. The
  // plateau count is what carries that.
  await expect(relief.overlay).toContainText(`${sharp.hMin} – ${sharp.hMax} m · ${blurred.plateauCount} plateaus`)
  // Derived height: base 3 mm + (12 − 1) plate steps × 5 mm.
  await expect(relief.panel.getByText(new RegExp(`^${blurred.plateauCount} · 58\\.0 mm high$`))).toBeVisible()
  await expect.poll(() => new URL(page.url()).searchParams.get('smooth'), { timeout: 2_000 }).toBe('5')
  expect((await relief.probe()).builds).toBe(builds + 1)

  // Off is σ = 0, not a separate flag: the raster is quantised raw, so the unsmoothed count comes back.
  await page.getByRole('switch', { name: 'smoothing' }).click()
  await expect(relief.overlay).toContainText(`· ${off.plateauCount} plateaus`)
  await expect(relief.panel.getByText(new RegExp(`^${off.plateauCount} · 63\\.0 mm high$`))).toBeVisible()
  await expect(sigma).toBeDisabled()
  await expect.poll(() => new URL(page.url()).searchParams.get('smooth'), { timeout: 2_000 }).toBe('0')
  expect((await relief.probe()).builds).toBe(builds + 2)

  // Back on restores DEFAULTS.relief.smoothSigma exactly — not "the last σ", not "some non-zero σ".
  await page.getByRole('switch', { name: 'smoothing' }).click()
  await expect(sigma).toHaveValue('1.5')
  await expect.poll(() => new URL(page.url()).searchParams.get('smooth'), { timeout: 2_000 }).toBe('1.5')
  await page.waitForTimeout(500)
  expect((await relief.probe()).builds).toBe(builds + 3)
  expect(relief.tiles.requests.length, 'smoothing rebuilds from the cached raster').toBe(requests)
})

test('[§5 UC12] size is clamped to 1–25 km on load, visible in the overlay and the stepper', async ({ relief, page }) => {
  await relief.goto('?size=99&foot=100')
  await expect(relief.overlay).toContainText('25 × 25 km')
  await relief.tab('Region')
  const size = page.locator('#size')
  await expect(size).toHaveValue('25')
  await expect(size.locator('..').getByRole('button', { name: 'increase' })).toBeDisabled()
  await expect(size.locator('..').getByRole('button', { name: 'decrease' })).toBeEnabled()

  await relief.goto('?size=0.2&foot=100')
  await expect(relief.overlay).toContainText('1 × 1 km')
  await relief.tab('Region')
  await expect(size).toHaveValue('1')
  await expect(size.locator('..').getByRole('button', { name: 'decrease' })).toBeDisabled()
})

test('[§5 UC7] contour and cut toggles are display-only: no worker message, no tile request, overlay unchanged', async ({ relief, page }) => {
  await relief.open(Q)
  await expect(relief.overlay).not.toContainText('building…')
  const text = await relief.overlay.innerText()
  const requests = relief.tiles.requests.length
  const { builds, exports } = await relief.probe()

  // The two toggles sit in different tabs — contours is a look-at-the-terrain setting, cut lines
  // visualises the tile plan — so the switch between them is part of the scenario, not a workaround.
  await relief.tab('Relief')
  await page.getByRole('switch', { name: 'contour lines' }).click()
  await expect(page.getByRole('switch', { name: 'contour lines' })).toHaveAttribute('aria-checked', 'false')
  await relief.tab('Print')
  await page.getByRole('switch', { name: 'cut lines' }).click()
  await expect(page.getByRole('switch', { name: 'cut lines' })).toHaveAttribute('aria-checked', 'true')
  await page.waitForTimeout(500)
  await expect(relief.overlay).not.toContainText('building…')

  const probe = await relief.probe()
  expect(probe.builds).toBe(builds)
  expect(probe.exports).toBe(exports)
  expect(relief.tiles.requests.length).toBe(requests)
  expect(await relief.overlay.innerText()).toBe(text)
  await expect.poll(() => new URL(page.url()).search).toContain('contours=0&cuts=1')
})

test('[§5 UC8] footprint, bed and margin move the plan, tile size, preview and export label together', async ({ relief, page }) => {
  await relief.open(Q)
  await relief.tab('Print')
  await page.getByRole('radiogroup', { name: 'footprint' }).getByRole('radio', { name: 'A4' }).click()
  await page.locator('#bed').selectOption('mk4')
  await relief.setStepper('margin', 8)

  // A4 on a Prusa MK4 with an 8 mm margin: ceil(210 / (250 − 16)) = 1 col, ceil(210 / (210 − 16)) = 2 rows.
  await expect(page.getByRole('radiogroup', { name: 'tiles' }).getByRole('radio', { checked: true })).toHaveText('1 × 2')
  await expect(page.getByLabel('1 by 2 tiles').locator('> div')).toHaveCount(2)
  await expect(relief.panel.getByText('210.0 × 105.0 mm')).toBeVisible()
  await expect(relief.panel.getByRole('button', { name: 'Download ZIP · 2 tiles' })).toBeVisible()
  await expect(relief.toolbar.getByRole('button', { name: 'Download ZIP · 2 tiles' })).toBeVisible()
  await expect.poll(() => new URL(page.url()).search).toContain('foot=210&bed=mk4&margin=8')
})

test('[§5 UC5] rotation resamples the kept mosaic: relief changes, zero tile requests, one build', async ({ relief }) => {
  await relief.open(Q)
  const base = expectedFor(Q)
  const rotated = expectedFor(`${Q}&rot=45`)
  // Falsifiable: if 45° resampled to the same relief, the overlay assertion below would prove nothing.
  expect(`${rotated.hMin}-${rotated.hMax}-${rotated.plateauCount}`).not.toBe(`${base.hMin}-${base.hMax}-${base.plateauCount}`)
  const requests = relief.tiles.requests.length
  const { builds } = await relief.probe()

  await relief.tab('Region')
  await relief.setStepper('rot', 45)
  await expect(relief.overlay).toContainText(`${rotated.hMin} – ${rotated.hMax} m · ${rotated.plateauCount} plateaus`)
  expect(relief.tiles.requests.length, 'rotation never refetches').toBe(requests)
  expect((await relief.probe()).builds).toBe(builds + 1)
})

test('[item 18] one trigger, one build: a footprint change posts exactly one build message', async ({ relief, page }) => {
  await relief.open(Q)
  const a4 = expectedFor('?foot=210')
  const { builds } = await relief.probe()
  await relief.tab('Print')
  await page.getByRole('radiogroup', { name: 'footprint' }).getByRole('radio', { name: 'A4' }).click()
  await expect(relief.panel.getByText(`${a4.gridN} × ${a4.gridN} cells`, { exact: false })).toBeVisible()
  await expect(relief.overlay).toContainText(`${a4.plateauCount} plateaus`)
  await page.waitForTimeout(500)
  expect((await relief.probe()).builds).toBe(builds + 1)
})

test('[§6] typing r in a text input edits the field and does not reset the view', async ({ relief, page }) => {
  test.setTimeout(600_000) // two frame settles at software-GL frame rates; the 90 s config cap buys one.
  /** canvas.spec's window: a short canvas is fewer fragments per frame, and every frame here is paid for twice. */
  await page.setViewportSize({ width: 800, height: 600 })
  await relief.open(Q)

  const canvas = page.locator('canvas')
  const box = (await canvas.boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 200, cy + 60, { steps: 12 })
  await page.mouse.up()

  await relief.tab('Relief')
  const step = page.locator('#step')
  await step.click()
  /** The clip is read after the tab switch, not before: under 1024 px the panel sits below the canvas and
   *  its height is content-driven, so switching tabs resizes the canvas. A stale box would compare two
   *  different viewports and blame the keystroke. */
  const clip = (await canvas.boundingBox())!
  /** The drag is what makes the assertion falsifiable: it leaves the camera far from the home view (0.2 of
   *  pixels, measured), so a guard that let `r` reach OrbitControls would reset to home and blow the
   *  threshold. Both frames are settled, so residual orbit damping cannot masquerade as that reset. */
  const orbited = await settled(page, clip)
  await page.keyboard.type('r')
  await expect(step).toHaveValue('r')                              // the character reached the field
  const after = await settled(page, clip)
  expect(diffRatio(after, orbited), 'the camera did not move').toBeLessThan(0.005)
  await page.keyboard.press('Escape')
  await expect(step).toHaveValue('10')                             // Escape reverts the draft
})
