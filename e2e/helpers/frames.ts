import type { Page } from '@playwright/test'
import { decodePng, diffRatio, type Png } from './pixels'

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
 * The 150 s default, so that four settles plus `open()` and the captures stay under the canvas spec's 900 s
 * cap — the settle failure is then what fires, never a test timeout that says nothing about the view.
 */
export async function settled(page: Page, clip: Clip, deadlineMs = 150_000): Promise<Png> {
  const deadline = Date.now() + deadlineMs
  let prev = decodePng(await page.screenshot({ clip }))
  for (;;) {
    await page.waitForTimeout(300)
    const next = decodePng(await page.screenshot({ clip }))
    const ratio = diffRatio(prev, next)
    if (ratio === 0) return next
    if (Date.now() > deadline) throw new Error(`frame did not settle within ${deadlineMs} ms (last diff ${ratio})`)
    prev = next
  }
}
