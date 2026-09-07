---
paths:
  - "**/*.test.ts"
  - "**/*.spec.ts"
  - "e2e/**"
  - "test/**"
---

# Testing Rules

## Discipline

- **No mocks.** Mockito-style interaction-verifying test doubles are forbidden. Use real implementations, real typed arrays, or pure functions. There is no network in a `core/` test because `core/` does not do network.
- **Test-driven development.** RED → GREEN → refactor. Production code is never written without a failing test first.
- **Tests describe behavior, not implementation.** Refactoring should not break tests when behavior is preserved.
- **Assert values, not shapes.** `expect(positions.length).toBe(n * 9)` proves the array is the right size and nothing about the geometry. Pin the numbers a known raster implies.

## Test layers

| Layer             | What                                                                                                                                                             | Tooling            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Unit, `core/`     | Known rasters — flat, ramp, pyramid, saddle, two-level step — with exact plateau counts, triangle counts and volumes. Terrarium decode against hand-computed pixels. Geo math against published tile coordinates. Resample + rotation round-trips. Tile plan for every bed preset and the override rule | Vitest, no doubles |
| Export round-trip | Parse the produced STL back: triangle count matches, closed: every edge used an even number of times with balanced orientation; four-face edges at diagonal plateau contacts allowed, volume equals Σ column volumes from the raster. Zip contains one entry per tile with the expected names | Vitest             |
| Worker contract   | `handle(msg)` called directly: typed arrays of the expected lengths come back, and a second build while one is running is queued, not lost                        | Vitest             |
| Purity guard      | Fails if any file under `core/` imports `react`, `three`, `zustand`, or references `window` / `document`                                                          | Vitest             |
| End-to-end        | Load the app with fixture tiles served locally, wait for the relief, change step, assert the plateau count in the overlay, export, assert a non-empty download with a valid STL header and the expected triangle count | Playwright         |

## Required tests

- Every new `core/` function: known-raster cases with exact expected values, plus the degenerate input (empty, flat, single cell).
- Every new vertex generator: closedness (`isClosed` in `test/stl-utils.ts`), triangle count and volume on the same fixture rasters as the existing one.
- Every new settings key: URL round-trip (hydrate → write back → same string) and a clamp case for an out-of-range value.
- Every new worker message type: `handle()` called directly, happy path and the queued-second-build case.
- Every bug fix: regression test that fails before the fix and passes after.

## Coverage and gates

- **No component unit tests.** Spec §8 makes Playwright the UI test; `vite.config.ts` runs Vitest in a node environment and collects `.test.ts` only. A `.test.tsx` file would be silently uncollected — never red, never green. Logic worth unit-testing belongs in `src/core/` or `src/store/`.
- Coverage thresholds, enforced per glob by `vite.config.ts`: `src/core/**` at **100 %** on statements, branches, functions and lines; `src/store/**` and `src/worker/**` at **95 %** on all four. UI coverage is not measured — the E2E run is the UI test.
- Pre-commit hook runs: `tsc`, ESLint on staged files, the unit suite.
- Pre-merge: the full suite including E2E.

## Spec-citing test titles

Tests that assert behavior promised by the spec cite the section in the `it(...)` title:
`it("[§7.1] quantises a two-level step into exactly 2 plateaus", ...)`. Reviewers can then
verify the assertion matches the promise without reading both files. A tag in a code comment
is not credited; only the title counts.

## Fixtures are literal, never random

Fixture rasters are written out as literal values or built by an explicit formula in the
test — never `Math.random()`. A test that fails once every fifty runs is worse than no test,
and a geometry bug that only appears for one seed is unfindable.

Fixture tiles for E2E are committed, small, and served locally. **CI never hits live AWS or
OSM.** A test that depends on someone else's uptime is not a test.

## Floating point needs a tolerance, and the tolerance needs a reason

Heights, positions and volumes are `Float32Array`. Comparing them with `toBe` is a flake
waiting to happen; comparing them with a tolerance you picked to make the test pass is worse.
Use `toBeCloseTo` with a precision derived from the quantity — millimetre positions to 3
decimals, a volume in cm³ to 2 — and say so in the test when it is not obvious.

Exact equality is right for counts (triangles, plateaus, tiles, indices). Never soften those.

## Hand-fired callbacks verify the reaction, never the wiring

A test that invokes an observer or a message handler ITSELF — `ResizeObserver`, a worker
`onmessage`, a drag handler — has proved the handler body and nothing else. Whether the
callback would ever fire in production is precisely the part the test replaced with `true`.

This bites hardest at the worker boundary: calling `handle(msg)` directly is the right unit
test for the handler, and it proves nothing about whether `relief.worker.ts` wires
`onmessage` to it, or whether the store ever posts that message. Those are separate claims
and they need the E2E tier.

Two rules:

1. **Fire per-target, never broadcast.** A helper that triggers every registered observer
   unconditionally will stay green when the code subscribes to the wrong element. Take the
   target the scenario actually changed and invoke only its observers.
2. **Leave the cause→callback link to the tier that owns it.** Whether the canvas really
   resizes is a real-layout question (Playwright). Whether the worker really posts back is a
   real-worker question. A unit test can pin the TARGET — "the store posts `build`, not
   `export`" — and never the firing.

## E2E specifics

- Playwright config in `playwright.config.ts`; tests in `e2e/`.
- Fixture tiles are committed under `e2e/fixtures/terrarium/` and served by Playwright's request router
  (`e2e/helpers/tiles.ts`), which also injects 404s, aborts and delays. The app has no fixture mode and
  no fake tile server (CLAUDE.md §14). Any other request that leaves localhost is aborted and fails the test.
- Specs run against a production build on `vite preview` (port 2101), not the dev server: production React
  does not double-invoke effects, so request and build counts are exact.
- The oracle in `e2e/helpers/expected.ts` runs `src/core` over the same fixtures; assert against it, never
  against a number copied from a first run.
- Every spec builds its own state from the URL — the URL is the whole state, so there is no
  seed and no shared fixture to reset between specs. Specs are independent by construction;
  keep them that way.
- Download assertions read the file: a valid binary STL header and the expected triangle
  count in the header's count field. "A file arrived" is not an assertion.
