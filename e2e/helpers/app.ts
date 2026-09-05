import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { installProbe, readProbe, type Probe } from './hooks'
import { TileServer } from './tiles'

/** The overlay once tiles are in and the worker has delivered: `… · 11 – 100 m · 9 plateaus`. En dash, U+2013. */
export const READY = /-?\d+ – -?\d+ m · \d+ plateaus/

export type Relief = {
  page: Page
  tiles: TileServer
  overlay: Locator
  panel: Locator
  toolbar: Locator
  goto: (query?: string) => Promise<void>
  open: (query?: string) => Promise<void>
  probe: () => Promise<Probe>
  tab: (name: 'Region' | 'Relief' | 'Print') => Promise<void>
  setStepper: (id: string, value: number | string) => Promise<void>
}

/**
 * Every spec builds its state from the URL (the URL is the whole state, spec §3.4), so there is nothing to
 * seed or reset. The fixture wires the tile server and the probe before the first navigation and fails the
 * test if any request left the fixture set.
 */
export const test = base.extend<{ relief: Relief }>({
  relief: async ({ page }, use) => {
    const tiles = new TileServer(page)
    await tiles.install()
    await installProbe(page)
    const overlay = page.getByTestId('overlay')
    const panel = page.getByRole('complementary', { name: 'settings' })
    const toolbar = page.getByRole('toolbar')
    const goto = async (query = '') => {
      await page.goto(`/${query}`)
    }
    const open = async (query = '') => {
      await goto(query)
      await expect(overlay).toHaveText(READY, { timeout: 30_000 })
    }
    const tab = async (name: 'Region' | 'Relief' | 'Print') => {
      await panel.getByRole('tab', { name: new RegExp(`^${name}( !)?$`) }).click()
    }
    const setStepper = async (id: string, value: number | string) => {
      const input = page.locator(`#${id}`)
      await input.fill(String(value))
      await input.press('Enter')
    }
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Playwright's fixture `use`, not React's `use`
    await use({ page, tiles, overlay, panel, toolbar, goto, open, probe: () => readProbe(page), tab, setStepper })
    expect(tiles.leaks, 'requests left the fixture set').toEqual([])
  },
})

export { expect }
