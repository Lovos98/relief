import { defineConfig, devices } from '@playwright/test'

/**
 * E2E runs against a production build served by `vite preview` on 2101 — not the dev server on 2100.
 * Production React does not double-invoke effects, so request and build counts are exact (StrictMode
 * doubles both in development), and the bundle under test is the bundle that ships.
 * Locally an already-running preview is reused; CI always builds fresh.
 *
 * Playwright docs, TestConfig.webServer: "The reuseExistingServer option is typically set to
 * !process.env.CI to allow local runs to connect to an existing server while forcing CI
 * environments to start a new instance."
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  /** 90 s, not 60: the UC11 partial-retry test legitimately spends two 30 s waits (`open()` + post-retry range), which summed to exactly the old cap on a loaded machine. */
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://localhost:2101',
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'pnpm build && pnpm preview:e2e',
    url: 'http://localhost:2101',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    /** `pnpm build` type-checks `e2e` too; without this a spec's tsc error is a silent 120s timeout. */
    stdout: 'pipe',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        /** Software WebGL in headless Chromium: without the SwiftShader flags the R3F canvas has no context on a GPU-less runner. */
        launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
      },
    },
    /**
     * WebKit covers the download path only (handoff item 7: "Do it in WebKit as well as Chromium").
     * TestProject.testMatch is "matched against the absolute file path", so this regex selects any
     * spec whose filename ends in export.spec.ts.
     *
     * CI-only for now: Playwright 1.63.0's WebKit (webkit-2359) segfaults at launch on macOS 26
     * before any page loads, independent of the app. Drop the CI gate once a Playwright release
     * launches on this macOS again.
     */
    ...(process.env.CI ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /export\.spec\.ts$/ }] : []),
  ],
})
