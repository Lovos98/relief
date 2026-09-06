import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { isClosed, parseStl } from '../test/stl-utils'
import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'

/**
 * Every test here builds a relief through software WebGL and then runs a real export worker; the A3 default
 * writes a ~74 MB zip and its `toBeEnabled({ timeout: 60_000 })` alone equals the 60 s config-wide test timeout.
 * Per-file budget, not a config change — only this spec is slow.
 */
test.describe.configure({ timeout: 180_000 })

/** Only where `parseStl` needs a standalone `ArrayBuffer`: this copies the whole entry, up to ~18 MB a tile. */
const toBuffer = (u8: Uint8Array): ArrayBuffer => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
/** Four header bytes, read in place — no copy. */
const headerCount = (u8: Uint8Array) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(80, true)

test('[§5 UC9] a 2 × 2 plan downloads a zip of four compass-named closed STLs, in worker order', async ({ relief, page }) => {
  const q = '?foot=100&tiles=2x2'
  await relief.open(q)
  const e = expectedFor(q)
  expect(e.entries.map((x) => x.name)).toEqual([`${e.name}-sw.stl`, `${e.name}-se.stl`, `${e.name}-nw.stl`, `${e.name}-ne.stl`])

  const button = relief.toolbar.getByRole('button', { name: 'Download ZIP · 4 tiles' })
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(download.suggestedFilename()).toBe(e.filename)
  await expect(button).toBeEnabled()

  const zip = unzipSync(new Uint8Array(readFileSync(await download.path())))
  expect(Object.keys(zip)).toEqual(e.entries.map((x) => x.name))
  for (const { name, triangles } of e.entries) {
    const entry = zip[name]!
    expect(headerCount(entry), name).toBe(triangles)
    expect(entry.byteLength, name).toBe(84 + 50 * triangles)
    const { positions, indices } = parseStl(toBuffer(entry))
    expect(isClosed(positions, indices), `${name} is closed`).toBe(true)
  }
  expect((await relief.probe()).exports).toBe(1)
})

test('[§5 UC9] a 1 × 1 plan downloads a single STL with the bare name', async ({ relief, page }) => {
  const q = '?foot=100'
  await relief.open(q)
  const e = expectedFor(q)
  expect(e.plan).toMatchObject({ cols: 1, rows: 1 })

  await relief.tab('Print')
  const button = relief.panel.getByRole('button', { name: 'Download STL' })
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(download.suggestedFilename()).toBe(`${e.name}.stl`)

  const file = new Uint8Array(readFileSync(await download.path()))
  expect(headerCount(file)).toBe(e.entries[0]!.triangles)
  expect(file.byteLength).toBe(84 + 50 * e.entries[0]!.triangles)
  const { positions, indices } = parseStl(toBuffer(file))
  expect(isClosed(positions, indices)).toBe(true)
})

test('[§5 UC9] the default A3 export disables the button while the worker runs and matches the oracle per tile', async ({ relief, page }) => {
  await relief.open()
  const e = expectedFor('')
  const button = relief.toolbar.getByRole('button', { name: 'Download ZIP · 4 tiles' })
  const downloadPromise = page.waitForEvent('download')
  await button.click()
  // The A3 export takes well over a second (four 297² tiles into a 74 MB archive), so the progress state is observable; if exports ever get faster than Playwright's first poll this assertion is the one to revisit.
  const running = relief.toolbar.getByRole('button', { name: /^Building \d+ \/ 4…$/ })
  await expect(running).toBeVisible()
  await expect(running).toBeDisabled()
  const download = await downloadPromise
  await expect(button).toBeEnabled({ timeout: 60_000 })

  const zip = unzipSync(new Uint8Array(readFileSync(await download.path())))
  expect(Object.keys(zip)).toEqual(e.entries.map((x) => x.name))
  for (const { name, triangles } of e.entries) {
    expect(headerCount(zip[name]!), name).toBe(triangles)
    expect(zip[name]!.byteLength, name).toBe(84 + 50 * triangles)
  }
})
