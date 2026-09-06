import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'
import { decodePng, diffRatio } from './helpers/pixels'

test('[§5 UC6] changing the step rebuilds from the cached raster: new plateau count, zero tile requests', async ({ relief }) => {
  await relief.open()
  const before = expectedFor('')
  const after = expectedFor('?step=20')
  expect(after.plateauCount).not.toBe(before.plateauCount)
  const requests = relief.tiles.requests.length
  const builds = (await relief.probe()).builds

  await relief.tab('Relief')
  const t0 = Date.now()
  await relief.setStepper('step', 20)
  await expect(relief.overlay).toContainText(`${after.hMin} – ${after.hMax} m · ${after.plateauCount} plateaus`)
  /** Wall-clock on a software-GL runner, not the 200 ms bench target (§5 UC6 stages that on `pnpm bench`). */
  expect(Date.now() - t0).toBeLessThan(5_000)

  expect(relief.tiles.requests.length, 'UC6: no refetch').toBe(requests)
  expect((await relief.probe()).builds).toBe(builds + 1)
  await expect(relief.panel.getByText(`${after.plateauCount} · `, { exact: false })).toBeVisible()
})

test('[§5 UC10] the URL carries the change after the debounce and reloading it reproduces the state', async ({ relief, page }) => {
  await relief.open()
  const after = expectedFor('?step=20')
  await relief.tab('Relief')
  await relief.setStepper('step', 20)
  await expect.poll(() => new URL(page.url()).searchParams.get('step'), { timeout: 2_000 }).toBe('20')

  await page.reload()
  await expect(relief.overlay).toHaveText(new RegExp(`${after.hMin} – ${after.hMax} m · ${after.plateauCount} plateaus`), { timeout: 30_000 })
  await relief.tab('Relief')
  await expect(page.locator('#step')).toHaveValue('20')
})

test('[§5 UC12] size is clamped to 1–25 km on load, visible in the overlay and the stepper', async ({ relief, page }) => {
  await relief.goto('?size=99')
  await expect(relief.overlay).toContainText('25 × 25 km')
  await relief.tab('Region')
  const size = page.locator('#size')
  await expect(size).toHaveValue('25')
  await expect(size.locator('..').getByRole('button', { name: 'increase' })).toBeDisabled()
  await expect(size.locator('..').getByRole('button', { name: 'decrease' })).toBeEnabled()

  await relief.goto('?size=0.2')
  await expect(relief.overlay).toContainText('1 × 1 km')
  await relief.tab('Region')
  await expect(size).toHaveValue('1')
  await expect(size.locator('..').getByRole('button', { name: 'decrease' })).toBeDisabled()
})

test('[§5 UC7] contour and cut toggles are display-only: no worker message, no tile request, overlay unchanged', async ({ relief, page }) => {
  await relief.open()
  const text = await relief.overlay.innerText()
  const requests = relief.tiles.requests.length
  const { builds, exports } = await relief.probe()

  await relief.tab('Relief')
  await page.getByRole('switch', { name: 'contour lines' }).click()
  await page.getByRole('switch', { name: 'cut lines' }).click()
  await expect(page.getByRole('switch', { name: 'contour lines' })).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('switch', { name: 'cut lines' })).toHaveAttribute('aria-checked', 'true')
  await page.waitForTimeout(500)

  const probe = await relief.probe()
  expect(probe.builds).toBe(builds)
  expect(probe.exports).toBe(exports)
  expect(relief.tiles.requests.length).toBe(requests)
  expect(await relief.overlay.innerText()).toBe(text)
  await expect.poll(() => new URL(page.url()).search).toContain('contours=0&cuts=1')
})

test('[§5 UC8] footprint, bed and margin move the plan, tile size, preview and export label together', async ({ relief, page }) => {
  await relief.open()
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
  await relief.open()
  const rotated = expectedFor('?rot=45')
  const requests = relief.tiles.requests.length
  const { builds } = await relief.probe()

  await relief.tab('Region')
  await relief.setStepper('rot', 45)
  await expect(relief.overlay).toContainText(`${rotated.hMin} – ${rotated.hMax} m · ${rotated.plateauCount} plateaus`)
  expect(relief.tiles.requests.length, 'rotation never refetches').toBe(requests)
  expect((await relief.probe()).builds).toBe(builds + 1)
})

test('[item 18] one trigger, one build: a footprint change posts exactly one build message', async ({ relief, page }) => {
  await relief.open()
  const a4 = expectedFor('?foot=210')
  const { builds } = await relief.probe()
  await relief.tab('Print')
  await page.getByRole('radiogroup', { name: 'footprint' }).getByRole('radio', { name: 'A4' }).click()
  await expect(relief.panel.getByText(`${a4.gridN} × ${a4.gridN} cells`, { exact: false })).toBeVisible()
  await expect(relief.overlay).toContainText(`${a4.plateauCount} plateaus`)
  await page.waitForTimeout(500)
  expect((await relief.probe()).builds).toBe(builds + 1)
})

/**
 * BLOCKED on the runner, not on the app: capturing the R3F canvas hangs under software WebGL.
 * `canvas.screenshot()` never clears the actionability "waiting for element to be stable" pass, and
 * `page.screenshot({ clip })` then hangs in the compositor readback itself ("taking page screenshot,
 * fonts loaded", no further progress) — both past a 180 s timeout, on every attempt. The browser log
 * carries `GPU stall due to ReadPixels` from the SwiftShader surface. Every other assertion in this
 * file passes, and the two non-pixel claims here (the character reaches the field, Escape reverts the
 * draft) are untested only because they sit behind the capture. Drop the `.fixme` and run it on a
 * host with a real GPU, or on an unloaded runner, to confirm the camera claim.
 */
test.fixme('[§6] R resets the view only outside text inputs', async ({ relief, page }) => {
  await relief.open()
  const canvas = page.locator('canvas')
  const box = (await canvas.boundingBox())!
  /** Same pixels as `canvas.screenshot()`, without the element actionability pass — see the note above. */
  const shot = async () => decodePng(await page.screenshot({ clip: box }))
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 160, cy + 40, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(800)                                  // damping settles
  const orbited = await shot()

  await relief.tab('Relief')
  const step = page.locator('#step')
  await step.click()
  await page.keyboard.type('r')
  await expect(step).toHaveValue('r')                              // the character reached the field
  await page.waitForTimeout(400)
  expect(diffRatio(await shot(), orbited)).toBeLessThan(0.005)     // the camera did not move
  await page.keyboard.press('Escape')
  await expect(step).toHaveValue('10')                             // Escape reverts the draft
})
