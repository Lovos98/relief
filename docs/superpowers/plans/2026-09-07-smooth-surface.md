# Smooth Surface, Terrain Ghost and Fidelity — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A second, exclusive relief form — a continuous surface with no terraces that exports real STLs — plus a translucent ghost of the raw terrain and a numeric fidelity readout (RMSE · max · bias) that make the terracing loss visible in either form.

**Architecture:** One new pure generator, `surface(prep, p)`, reuses the counted `Sink` and returns the same `ColumnGeometry` as `columns`; every quad reads its corner heights from one `(w+1)×(h+1)` table carried on `Prepared`, so neighbouring quads and adjacent export tiles share edges by construction, and a centre-apex bottom fan closes the solid without T-junctions. `form` is a `relief` setting (it changes the STL) dispatched once in `generate(prep, p)`, which both the viewport build and every export tile go through. The ghost is `surface()` over the raw raster on the model's height mapping, fetched through its own worker message; fidelity is one pass in the worker, shipped beside the geometry.

**Tech Stack:** TypeScript, Vite 7, Vitest 4 (node environment, `@vitest/coverage-v8`), React 19 + React Three Fiber 9 + three r182, zustand 5, Playwright 1.63 (chromium locally), pnpm 11.

**Spec:** `docs/superpowers/specs/2026-09-07-smooth-surface-design.md` — the binding design, approved section by section. It amends `docs/spec.md` §7.1 step 5 and §11 Q3 (done in Task 4). Supporting: `docs/research/2026-09-07-edge-smoothing-postmortem.md`, `docs/research/2026-09-07-pipeline-benchmark.md`. The controller's rulings of 2026-09-07 on this plan's eight open questions plus the Height row are binding and recorded in *Spec amendments this plan requires* at the end. The plan review of 2026-09-07 (`.superpowers/sdd/2026-09-07-smooth-surface/plan-review-findings.md`) is applied in full: ten tasks, every task green at its commit.

## Global Constraints

Binding on every task. A reviewer checks these.

- **Working directory.** Every Bash command starts with `cd /Users/lovos/Documents/Coding/Personal/relief &&` (shared cwd between parallel calls).
- **Branch.** All work lands on `feat/smooth-surface`, cut from `main` **after `feat/test-gates` has merged**. Never commit to `main`.
- **Every commit is green, and no task leaves a test red across a task boundary.** `.claude/settings.json` wires `.claude/hooks/pre-commit-checks.sh` as a PreToolUse hook on every Bash `git commit`: it runs `tsc --project tsconfig.app.json`, ESLint on the staged files and the **full Vitest suite** (`pnpm test`, no coverage), and blocks the commit on any failure. There is no `--no-verify` for a Claude hook, and the `.tdd-red-commit` sentinel it honours is reserved for another purpose — do not use it. A test written in one task that only turns green in a later task is therefore a plan defect, not a workflow: every task below ends with the whole suite green.
- **Hard dependency on `feat/test-gates`.** `test/stl-utils.ts` must already export `volumeOffOrigin(positions, indices, dx = 1, dy = 2, dz = 3)`, `expectOriginsAgree(g, label?)` and `expectVolume(g, expectedMM3, precision = 6, label?)`. Every geometry test in this plan asserts volume **from both origins** through those helpers; do not reimplement them. If they are missing, stop: the branch was cut too early. `test/stl-utils.ts` is **not modified** by this plan; `isClosed` is used as it is.
- **`Sink` is closed behind `finish`.** Since `feat/test-gates`, `Sink`'s `pos`, `uv` and `idx` are private and the only way to the buffers is `finish(label): { positions, indices, uvs }`, which throws when the emitted quad count differs from the counted one (and on a count of zero). `columns` returns through it; `surface` must too. When `Sink` moves to `sink.ts` (Task 2), `finish` and the private fields move with it unchanged.
- **Coverage.** The targets are `src/core/**` at **100%** statements, branches, functions and lines, `src/store/**` and `src/worker/**` at **95%**; every new core file is written to full coverage and no `v8 ignore` goes on reachable code. The *gate* is whatever `vite.config.ts` enforces at the time — `feat/test-gates` is raising it and its final numbers are not this plan's to assume (at `3fdfc2d` it is still `include: ['src/core/**'], thresholds: { lines: 90 }`). `pnpm test`, which the commit hook runs, never enables coverage; thresholds bite only on the explicit `pnpm vitest run --coverage` step each task runs.
- **TDD.** Write the failing test first and confirm it fails *for the right reason*, then implement. A test that passes the moment it is written pins nothing.
- **Literal fixtures, no snapshots, no random.** Hand-computed expected values, written in the test. Counts are exact (`toBe`); floats use `toBeCloseTo` with a stated reason.
- **Assert outcomes, not calls.** `expect(fn).toHaveBeenCalled()` is never the only assertion.
- **No mocks.** A browser global that node lacks (`Worker`) may be replaced by a stand-in that runs the real `handle()`; nothing is asserted on the stand-in itself.
- **Immutable data.** New objects, never mutation of an input. Files 200–400 lines typical, 800 max.
- **Spec-citing test titles**: `it('[§7.1] …')` for `docs/spec.md`, `it('[design § Fidelity] …')` for the design doc.
- **Conventional commits** (`feat:`, `refactor:`, `chore:`, `test:`, `docs:`), no attribution trailers. Clean tree when a task ends.
- **Scratch outside the repo.** Screenshots, JSON dumps and Playwright output go to the session scratchpad, never into the repo.
- **Context7 first** before any three.js / R3F / zustand / Playwright API you have not used in this session (CLAUDE.md §14).
- **Do the task yourself.** No nested subagents, no reviewers spawned by an implementer.
- **Scope is the spec's.** No edge smoothing, no longitude wrapping, no sea-level clamp, no `LIMITS.footprintMM` cap, and **no fan-bottom change to `columns`** (terraced mode is untouched — the fan in this plan is the new generator's own bottom). `ReliefGeometry` does not change. `plateauCount` stays populated in both forms.

### E2E rules (Tasks 4, 9, 10)

- E2E: `pnpm exec playwright test --project=chromium --workers=1 --output=<scratch dir> e2e/<name>.spec.ts`. **NEVER** `pnpm e2e -- …` — pnpm forwards the `--` and the whole suite runs.
- Serialise spec runs with `( set -o noclobber; echo <name> > /private/tmp/claude-501/pw-lock )`; 15 min is stale. Remove the lock when done.
- Chromium only locally; WebKit is CI-only (Playwright 1.63 + macOS 26).
- Run `pnpm build` before an E2E run — `reuseExistingServer` will otherwise serve a stale `dist` and present as a genuine spec failure.
- Settle ~600 ms before any colour assertion (`transition-colors` is 150 ms and sampling mid-interpolation reads the previous value).
- Check `uptime` before any browser run, wait for load under ~15, and never parse `uptime` with an unquoted `$l` — zsh does not word-split it and the gate passes vacuously.
- Never the Playwright MCP browser — it is shared with other sessions on this Mac. A one-off look (Task 9) uses a throwaway script with Playwright's own `chromium.launch()`.
- `test/stl-utils.ts` imports `expect` from `vitest` (since `feat/test-gates`). E2E specs import only its pure helpers (`parseStl`, `isClosed`, `signedVolume`, `volumeOffOrigin`), exactly as `e2e/export.spec.ts` already does. If that import fails under Playwright it is a `feat/test-gates` defect: report it, do not work around it here.

---

## File Structure

| File | Status | Responsibility |
| --- | --- | --- |
| `src/core/surface.ts` | create | `cornerHeights(raster)` — the shared corner table; `surface(prep, p)` — the smooth generator |
| `src/core/surface.test.ts` | create | corner table, height mapping, quad count, fan winding, closedness, volume from both origins, UVs, flat, cross-form |
| `src/core/sink.ts` | create (moved, own commit) | `Sink`, moved verbatim out of `relief.ts` (`finish` and the private buffers included), then `top4`, `skirtX`, `skirtZ`, `bottomFan` |
| `src/core/fidelity.ts` | create | `fidelity(raw, prep, p)` and `formatFidelity(f)` |
| `src/core/fidelity.test.ts` | create | literal fixtures for both forms, the analytic ramp, the formatter |
| `src/core/types.ts` | modify | `Form`; `ReliefParams.form`; `Prepared.corners` |
| `src/core/settings.ts` | modify | `ReliefSettings.form`, `ViewSettings.ghost`, defaults |
| `src/core/relief.ts` | modify | `prepare` fills `corners` and returns through `checkPrepared` (the `Prepared` size invariant, shared with `cropPrepared`); `generate`, `build`, `buildGhost`; `Sink` re-exported |
| `src/core/derive.ts` | modify | `deriveFromGeometry` reports the true smooth height |
| `src/core/tiling.ts` | modify | `cropPrepared` crops the corner table with the tile |
| `src/store/url.ts` | modify | URL keys `form` and `ghost` |
| `src/store/terrain.ts` | modify | `fidelity` and `ghost` slots; `rebuildGhost` keyed without `form` |
| `src/worker/handle.ts` | modify | `built` carries `fidelity`; new `ghost` → `ghosted`; export tiles go through `generate` |
| `src/scene/Ghost.tsx` | create | translucent, `depthWrite: false` mesh of the ghost geometry |
| `src/App.tsx` | modify | ghost effect and `<Ghost />` |
| `src/ui/tabs/ReliefTab.tsx` | modify | Form, Detail, derived rows, Ghost toggle |
| `e2e/helpers/expected.ts` | modify | oracle uses `generate`; adds `fidelity`, `heightMM`, per-entry `volumeMM3` |
| `e2e/helpers/hooks.ts` | modify | probe counts `ghost` messages |
| `e2e/smooth.spec.ts` | create | form switch, ghost toggle (incl. form switch with ghost on), smooth tiled export |
| `e2e/load.spec.ts`, `e2e/settings.spec.ts` | modify | URL string; the split Plateaus row; the smoothing spec updated in place for `#detail` if it exists |
| `docs/spec.md` | modify (own `docs:` commit) | §2, §4.1, §4.2, §5 UC7, §6, §7.1 step 5, §11 Q3, revision v1.6 |

Shared conventions every task repeats where it needs them:

```ts
// the test-raster helper used across src/core tests
const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
```

Coordinates: `X` east, `Y` up, `Z` south, millimetres. Raster row 0 is north; cell `(i, j)` is row `i`, column `j`, data index `i * w + j`. Height mapping (design § Height mapping): `y(elev) = baseMM + (elev − hMin) / stepM × plateMM`.

---

## Task 1 — Corner-height table on `Prepared`, cropped with the tile, size-checked

**Files:**
- Create: `src/core/surface.ts`, `src/core/surface.test.ts`
- Modify: `src/core/types.ts:18-19` (`Prepared`), `src/core/relief.ts:14-18` (`prepare`, plus `checkPrepared`), `src/core/tiling.ts:31-46` (`cropPrepared`), `src/core/relief.test.ts` (the hand-built `Prepared` literal gains `corners`)
- Test: `src/core/surface.test.ts`, `src/core/relief.test.ts`, `src/core/tiling.test.ts`

**Interfaces:**
- Consumes: `Raster`, `Prepared`, `ReliefParams` from `src/core/types.ts`; `prepare` from `src/core/relief.ts`; `gaussianBlur` from `src/core/smooth.ts`.
- Produces: `export function cornerHeights(r: Raster): Float32Array` — `(w+1)×(h+1)` values, row-major, corner `(I, J)` at index `I * (w + 1) + J`; `Prepared.corners: Float32Array` filled by `prepare` **unconditionally** from the **blurred** raster and cropped by `cropPrepared` as a `(w+1)×(h+1)` window of the global table (the seam column/row is shared by both neighbours); `export function checkPrepared(prep: Prepared, label: string): Prepared` in `src/core/relief.ts` — the size invariant, called by `prepare` and `cropPrepared`, throwing `<label>: plateaus has N cells, the w×h raster needs w·h` / `<label>: corners has N entries, the w×h raster needs (w+1)·(h+1)`.

**The size invariant.** `Prepared` is a plain object whose arrays are sized independently — nothing in the type ties `plateaus` (`w·h`) to the raster, and this task adds `corners` at a *third* shape, `(w+1)·(h+1)`. A `Prepared` assembled field by field can desync them with no compile error; the symptom is `columns: counted NaN quads, emitted 7`, or a tile crop with the wrong stride that type-checks and generates silently wrong seams. So every constructor of a `Prepared` — `prepare` and `cropPrepared` — returns through `checkPrepared`, the same class of precondition as `Sink.finish`: a wrong answer that would otherwise validate. The size check catches a wrong *shape*; a wrong *stride* or off-by-one inside a correctly sized crop it cannot see — that is what the boundary and seam tests in Step 5 are for. Hand-built fixtures that never pass through a constructor (the `east` spread and the `NaN quads` literal in `relief.test.ts`, the empty `Prepared` in Task 6's fidelity test) are deliberately unchecked.

Why a table on `Prepared` and not a local in the generator: an export tile is a sub-raster, and a corner computed from the tile's own cells would be clamped at the tile edge — a different number than the neighbour's. The design's "adjacent tiles read the same `cornerHeights` table" is only true if the table is global and the tile takes a window of it. The table is computed for every build, terraced included: `prepare` sits above the form fork in the design's pipeline and stays form-agnostic. Cost in terraced mode: about 3 ms and 1.4 MB at 594², recorded as a deferred optimisation — `pnpm bench` is the arbiter if it ever matters; do not add a `form` flag to `prepare`.

- [ ] **Step 1: Write the failing corner-table tests**

`src/core/surface.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { prepare } from './relief'
import { gaussianBlur } from './smooth'
import { cornerHeights } from './surface'
import type { Raster, ReliefParams } from './types'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0 }

describe('cornerHeights', () => {
  it('[design § cornerHeights] a 3×3 raster gives a 4×4 table: interior corners average four cells, edges clamp', () => {
    // 0 10 20 / 30 40 50 / 60 70 80 — value = 10·(3y + x)
    const c = cornerHeights(raster(3, 3, (x, y) => 10 * (3 * y + x)))
    expect(c.length).toBe(16)
    expect(Array.from(c)).toEqual([
      0, 5, 15, 20,       // row 0: raster corner, (0+10)/2, (10+20)/2, raster corner
      15, 20, 30, 35,     // row 1: (0+30)/2, (0+10+30+40)/4, (10+20+40+50)/4, (20+50)/2
      45, 50, 60, 65,
      60, 65, 75, 80,
    ])
  })
  it('a single cell has four identical corners', () => {
    expect(Array.from(cornerHeights(raster(1, 1, () => 50)))).toEqual([50, 50, 50, 50])
  })
  it('rejects an empty raster instead of producing NaN', () => {
    expect(() => cornerHeights(raster(0, 0, () => 0))).toThrow(/empty raster/i)
  })
  it('[§7.1] prepare carries the corners of the smoothed field, not the input, whatever the form', () => {
    const r = raster(5, 5, (x, y) => (x === 2 && y === 2 ? 100 : 0))
    const prep = prepare(r, { ...P, smoothSigma: 1 })
    expect(Array.from(prep.corners)).toEqual(Array.from(cornerHeights(gaussianBlur(r, 1))))
    expect(prep.corners.length).toBe(36)
  })
  it('[§7.1] an empty raster still fails in quantise, with quantise’s message — the corner table is built after it', () => {
    expect(() => prepare(raster(0, 0, () => 0), P)).toThrow(/^quantise: empty raster/)
  })
})
```

And the invariant, appended to `src/core/relief.test.ts` (add `checkPrepared` to its `./relief` import; `raster` and `P` are already there):

```ts
describe('checkPrepared', () => {
  /** Three arrays, three shapes, no type-level tie between them: a field-by-field assembly that desyncs them
   *  type-checks and fails later as "counted NaN quads" or as silently wrong seams. The constructors route through this. */
  const r = raster(2, 2, (x, y) => 10 * (x + y))
  it('passes what prepare builds and returns the same object', () => {
    const prep = prepare(r, P)
    expect(checkPrepared(prep, 'test')).toBe(prep)
  })
  it('names plateaus when it is not w·h', () => {
    const prep = prepare(r, P)
    expect(() => checkPrepared({ ...prep, plateaus: prep.plateaus.slice(1) }, 'crop')).toThrowError('crop: plateaus has 3 cells, the 2×2 raster needs 4')
  })
  it('names corners when it is not (w+1)·(h+1)', () => {
    const prep = prepare(r, P)
    expect(() => checkPrepared({ ...prep, corners: prep.corners.slice(0, 4) }, 'crop')).toThrowError('crop: corners has 4 entries, the 2×2 raster needs 9')
  })
})
```

- [ ] **Step 2: Run it to verify it fails for the right reason**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/core/surface.test.ts src/core/relief.test.ts`
Expected: FAIL — `Cannot find module './surface'`, `prep.corners` is not a property, `checkPrepared` is not exported.

- [ ] **Step 3: Add `corners` to `Prepared`, implement `cornerHeights`, fix the one hand-built literal**

`src/core/types.ts` — replace the `Prepared` line:

```ts
/** Smoothed raster, its corner-height table (surface.ts) and its quantisation. Tiles are cropped from one Prepared so every tile shares hMin, the plateau count and the seam corners. */
export type Prepared = { raster: Raster; corners: Float32Array; plateaus: Uint16Array; hMin: number; hMax: number; plateauCount: number }
```

`src/core/surface.ts`:

```ts
import type { Raster } from './types'

/**
 * (w+1) × (h+1) heights at the cell corners, row-major, corner (I, J) at index I·(w+1) + J. Raster samples sit
 * at cell centres (contours.ts), so a corner is the mean of the up-to-four centres around it, clamped at the
 * edges: a boundary corner averages the cells it has, a raster corner is its one cell. Every emitter in
 * `surface` reads this one table, which is what makes neighbouring quads share their edge exactly — and, kept on
 * `Prepared` and cropped with the tile, what makes adjacent export tiles butt together (design § Tiled export).
 */
export function cornerHeights(r: Raster): Float32Array {
  const { data, width: w, height: h } = r
  if (data.length === 0) throw new Error(`cornerHeights: empty raster (${w}×${h})`)
  const out = new Float32Array((w + 1) * (h + 1))
  for (let I = 0; I <= h; I++) {
    const i0 = Math.max(I - 1, 0), i1 = Math.min(I, h - 1)
    for (let J = 0; J <= w; J++) {
      const j0 = Math.max(J - 1, 0), j1 = Math.min(J, w - 1)
      out[I * (w + 1) + J] = (data[i0 * w + j0]! + data[i0 * w + j1]! + data[i1 * w + j0]! + data[i1 * w + j1]!) / 4
    }
  }
  return out
}
```

`src/core/relief.ts` — add the import, fill the table in `prepare` **after** `quantise` (so an empty raster keeps failing with `quantise: … nothing to quantise`, the text the app's error path already shows), and add `checkPrepared`:

```ts
import { cornerHeights } from './surface'
```

```ts
/** Smooth (σ > 0), then quantise, then the corner table of the smoothed field — for every form; `prepare` sits above the
 *  fork and stays form-agnostic. Tiles are cropped from the result so they share hMin, the plateau count and the seam corners.
 *  ponytail: the table is ~3 ms / 1.4 MB at 594² that terraced builds do not read; `pnpm bench` decides if that ever matters. */
export function prepare(input: Raster, p: ReliefParams): Prepared {
  const raster = p.smoothSigma > 0 ? gaussianBlur(input, p.smoothSigma) : input
  return checkPrepared({ raster, ...quantise(raster, p.stepM), corners: cornerHeights(raster) }, 'prepare')
}

/**
 * The size invariant of a `Prepared`: `plateaus` is w·h and `corners` is (w+1)·(h+1) for its raster. Nothing in the
 * type ties the three together, so a field-by-field assembly can desync them with no compile error — and fail later
 * as "counted NaN quads" or as silently wrong seams. Every constructor (`prepare`, `cropPrepared`) returns through
 * here; the same class of guard as `Sink.finish`, a wrong answer that would otherwise validate.
 */
export function checkPrepared(prep: Prepared, label: string): Prepared {
  const { width: w, height: h } = prep.raster
  if (prep.plateaus.length !== w * h) throw new Error(`${label}: plateaus has ${prep.plateaus.length} cells, the ${w}×${h} raster needs ${w * h}`)
  if (prep.corners.length !== (w + 1) * (h + 1)) throw new Error(`${label}: corners has ${prep.corners.length} entries, the ${w}×${h} raster needs ${(w + 1) * (h + 1)}`)
  return prep
}
```

`src/core/relief.test.ts` — the `rejects a Prepared whose plateaus are shorter than its raster` test builds a full `Prepared` literal typed `: Prepared` with no spread, so the new required field breaks `pnpm typecheck`. Extend it with a table of the right shape for its 2×1 raster (3×2 = 6 entries); the test still throws `columns: counted NaN quads, emitted 7`, because `columns` never reads `corners` and the literal never passes through `checkPrepared`:

```ts
    const prep: Prepared = { raster: raster(2, 1, () => 0), corners: new Float32Array(6), plateaus: new Uint16Array([0]), hMin: 0, hMax: 0, plateauCount: 1 }
```

- [ ] **Step 4: Run the surface and relief tests, then typecheck**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/core/surface.test.ts src/core/relief.test.ts && pnpm typecheck`
Expected: surface and `checkPrepared` tests PASS. `pnpm typecheck` FAILS in `src/core/tiling.ts` only — `cropPrepared` returns a `Prepared` without `corners`. That is the next step.

- [ ] **Step 5: Write the failing crop tests — every tile's table pinned at its boundary, and the seams agree**

Append to the `describe('cropPrepared', …)` block in `src/core/tiling.test.ts` (it already has `prep` = the 4×4 ramp `10·x + 40·(3 − y)` and `plan` = 2×2). The boundary row and column of each cropped table are the point of the first test: an interior-only fixture passes for a crop that is off by one at the edge, and the edge is where two tiles meet. The second test is the design's "adjacent tiles read the same table" stated as an assertion rather than as prose.

```ts
  it('[design § Tiled export] every tile takes its (w+1)×(h+1) window of the global corner table, boundary row and column included', () => {
    // Global 5×5 corners of the 4×4 ramp; row I, column J. Row 2 and column 2 are the seams.
    expect(Array.from(prep.corners)).toEqual([
      120, 125, 135, 145, 150,
      100, 105, 115, 125, 130,
      60, 65, 75, 85, 90,
      20, 25, 35, 45, 50,
      0, 5, 15, 25, 30,
    ])
    const sw = cropPrepared(prep, plan, { col: 0, row: 0 })
    const se = cropPrepared(prep, plan, { col: 1, row: 0 })
    const nw = cropPrepared(prep, plan, { col: 0, row: 1 })
    const ne = cropPrepared(prep, plan, { col: 1, row: 1 })
    // Whole 3×3 tables, so the seam row/column and the outer boundary are pinned, not only the interior corner.
    expect(Array.from(sw.corners)).toEqual([60, 65, 75, 20, 25, 35, 0, 5, 15])         // rows 2–4, cols 0–2
    expect(Array.from(se.corners)).toEqual([75, 85, 90, 35, 45, 50, 15, 25, 30])       // rows 2–4, cols 2–4
    expect(Array.from(nw.corners)).toEqual([120, 125, 135, 100, 105, 115, 60, 65, 75]) // rows 0–2, cols 0–2
    expect(Array.from(ne.corners)).toEqual([135, 145, 150, 115, 125, 130, 75, 85, 90]) // rows 0–2, cols 2–4
    // A tile-local table would clamp at the tile edge: the sw raster alone is 40 50 / 0 10, so its corner (0, 2) reads
    // cell (0, 1) = 50, not the global 75 that averages in the cells east of the seam.
    expect(cornerHeights(sw.raster)[2]).toBe(50)
    expect(sw.corners[2]).toBe(75)
  })
  it('[design § Tiled export] two adjacent tiles agree on every corner of their shared edge', () => {
    const tile = (col: number, row: number) => cropPrepared(prep, plan, { col, row })
    const sw = tile(0, 0), se = tile(1, 0), nw = tile(0, 1), ne = tile(1, 1)
    /** Column J / row I of a 3-wide cropped table, read the same way `surface` reads it: index I·(w+1) + J. */
    const column = (t: typeof sw, J: number) => [0, 1, 2].map((I) => t.corners[I * 3 + J]!)
    const row = (t: typeof sw, I: number) => [0, 1, 2].map((J) => t.corners[I * 3 + J]!)
    expect(column(sw, 2)).toEqual(column(se, 0))   // sw's east edge is se's west edge: 75 35 15
    expect(column(nw, 2)).toEqual(column(ne, 0))   // 135 115 75
    expect(row(nw, 2)).toEqual(row(sw, 0))         // nw's south edge is sw's north edge: 60 65 75
    expect(row(ne, 2)).toEqual(row(se, 0))         // 75 85 90
    expect(column(sw, 2)).toEqual([75, 35, 15])    // and the seam carries the global values, not a clamped copy
  })
```

Add to the imports of `src/core/tiling.test.ts`: `import { cornerHeights } from './surface'`.

- [ ] **Step 6: Run it to verify it fails**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/core/tiling.test.ts`
Expected: FAIL — `sw.corners` is `undefined`.

- [ ] **Step 7: Crop the corner table with the tile**

`src/core/tiling.ts` — add `import { checkPrepared } from './relief'` (core → core; `relief.ts` does not import `tiling.ts`, so no cycle) and replace `cropPrepared`:

```ts
/** One tile's share of a Prepared. The raster's row 0 is north, so tile row 0 (south) takes the last raster rows. hMin, hMax and plateauCount stay global — that is what makes the tiles line up. */
export function cropPrepared(prep: Prepared, plan: TilePlan, t: TileIndex): Prepared {
  const { width: W, height: H } = prep.raster
  if (W % plan.cols !== 0 || H % plan.rows !== 0) throw new Error(`cropPrepared: ${W}×${H} does not split into ${plan.cols}×${plan.rows}`)
  const w = W / plan.cols, h = H / plan.rows
  const x0 = t.col * w
  const y0 = (plan.rows - 1 - t.row) * h
  const data = new Float32Array(w * h)
  const plateaus = new Uint16Array(w * h)
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * W + x0
    data.set(prep.raster.data.subarray(from, from + w), y * w)
    plateaus.set(prep.plateaus.subarray(from, from + w), y * w)
  }
  /** The corner table is (W+1) wide and a tile takes w+1 of its columns: the seam column is shared with the
   *  neighbour, so both tiles put identical heights on their common edge (design § Tiled export). Cropped, never
   *  recomputed — a table from the cropped raster would clamp at the tile edge and the tiles would stop butting. */
  const corners = new Float32Array((w + 1) * (h + 1))
  for (let y = 0; y <= h; y++) {
    const from = (y0 + y) * (W + 1) + x0
    corners.set(prep.corners.subarray(from, from + w + 1), y * (w + 1))
  }
  /** Two arrays of two shapes cropped in step: the invariant is what turns a desynced crop into an error instead of a wrong seam. */
  return checkPrepared({ raster: { data, width: w, height: h }, corners, plateaus, hMin: prep.hMin, hMax: prep.hMax, plateauCount: prep.plateauCount }, 'cropPrepared')
}
```

- [ ] **Step 8: Run the whole unit suite, typecheck, lint, coverage**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm lint && pnpm vitest run --coverage`
Expected: all PASS; `src/core/surface.ts` at 100% (the empty-raster throw is covered by the `cornerHeights` test above); `checkPrepared`'s two throws covered by the `relief.test.ts` cases. The `east` spread fixture in `relief.test.ts` still compiles (the spread carries `corners`) and still passes: it never goes through a constructor, so it is unchecked, and `columns` never reads `corners`.

- [ ] **Step 9: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/core/surface.ts src/core/surface.test.ts src/core/types.ts src/core/relief.ts src/core/relief.test.ts src/core/tiling.ts src/core/tiling.test.ts && git commit -m "feat(core): corner-height table on Prepared, cropped with the tile, size-checked"
```

---

## Task 2 — Move `Sink` to `sink.ts`, unchanged

**Files:**
- Create: `src/core/sink.ts`
- Modify: `src/core/relief.ts` (delete the class; import and re-export it)
- Test: none written — a pure move; the three existing `describe('Sink')` cases in `src/core/relief.test.ts` and every geometry test cover it

**Interfaces:**
- Consumes: nothing new.
- Produces: `export class Sink` in `src/core/sink.ts` — byte-identical to the class `feat/test-gates` hardened in `relief.ts`: private `pos`/`uv`/`idx`, the `count` getter, `finish(label)`, private `push`, `top`, `bottom`, `wallX`, `wallZ`; `Sink` stays importable from `./relief` through a re-export.

Its own commit, separate from the four emitters Task 3 adds, so the move is reviewable as a move: `git diff` shows one class deleted and one file added with the same text, and `git log --follow` keeps the blame `feat/test-gates` just wrote. The move exists because Task 3 needs `surface.ts` to import `Sink` while `relief.ts` imports `surface` — `Sink` in `relief.ts` would be a cycle.

- [ ] **Step 1: Create `src/core/sink.ts`**

Copy the `Sink` class from `src/core/relief.ts` **verbatim** — its doc comment (`Preallocated geometry sink. …`), the private buffers, `count`, `finish`, `push`, `top`, `bottom`, `wallX`, `wallZ`. Nothing is added, nothing is relaxed. The file has no imports.

- [ ] **Step 2: Delete it from `relief.ts` and re-export**

In `src/core/relief.ts`, delete the class and add near the top:

```ts
import { Sink } from './sink'
/** Re-exported: `relief.test.ts` on main constructs a Sink from here (its three `describe('Sink')` cases). */
export { Sink }
```

`columns` keeps `new Sink(quads)` and `s.finish('columns')` exactly as they are.

- [ ] **Step 3: Run everything — green, nothing changed in behaviour**

Run: `pnpm typecheck && pnpm lint && pnpm vitest run --coverage`
Expected: all PASS. The three `Sink` cases (push overflow, `finish` undercount, `finish` on zero) still import from `./relief` and now exercise `sink.ts`; `src/core/sink.ts` is at 100% by the same tests that covered it in place.

- [ ] **Step 4: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/core/sink.ts src/core/relief.ts && git commit -m "refactor(core): move Sink to sink.ts, unchanged"
```

---

## Task 3 — The smooth surface generator

**Files:**
- Modify: `src/core/sink.ts` (four emitters), `src/core/surface.ts` (add `surface`)
- Test: `src/core/surface.test.ts`

**Interfaces:**
- Consumes: `Prepared` (with `corners`, Task 1), `ReliefParams`, `ColumnGeometry` from `src/core/types.ts`; `Sink` from `src/core/sink.ts` (Task 2); `columns`, `prepare` from `src/core/relief.ts`; `expectVolume`, `isClosed`, `triangleCount` from `test/stl-utils.ts`.
- Produces: `export function surface(prep: Omit<Prepared, 'plateaus'>, p: ReliefParams): ColumnGeometry` in `src/core/surface.ts`, returning its buffers through `Sink.finish('surface')`; four new `Sink` methods `top4`, `skirtX`, `skirtZ`, `bottomFan`.

Geometry (design § `surface(prep, p)`, bottom per the controller's ruling), all from the one corner table `C` mapped to millimetres `Y[k] = baseMM + (C[k] − hMin) / stepM × plateMM`:

| emission | quads | notes |
| --- | --- | --- |
| tops, one per cell, in cell order (i-major, then j) | `w·h` | four corner heights; `Sink` splits NW–SE |
| skirt: north, south, west, east boundary, one quad per boundary cell edge, sloped top edge down to `y = 0` | `2w + 2h` | |
| bottom: a fan from the **centre of the base** over the perimeter, two fan triangles per quad | `w + h` | `2w + 2h` triangles, 2,376 at 594² |
| **total** | **`w·h + 3(w + h)`** | 356,400 quads = 712,800 triangles at 594² |

**Why a centre-apex fan and not the design's one quad.** A single bottom quad has four full-length edges at `y = 0` that no per-cell skirt edge matches, so the mesh fails `isClosed` (spec §8, v1.1's definition) for any `w > 1` or `h > 1`. The fan puts one perimeter segment per fan triangle, exactly opposite the skirt's bottom edge for that cell; every spoke centre→P is shared by two adjacent fan triangles with opposite orientation; and with the apex strictly interior no triangle has zero area (a corner apex would emit `w + h − 2` of them). That is the construction `docs/research/2026-09-07-pipeline-benchmark.md` §2 verified closed and volume-exact at 200², 594² and on all four cropped export tiles (`test/bench/variants.ts:70-98` on `worktree-agent-afc33b6066d661b1b`). It costs 2,376 triangles, 0.33% of the mesh. The design's Decision 4 — "one shared `cornerHeights` table makes the mesh manifold by construction" — is therefore literally true, and `isClosed` passes unmodified. **Do not undo this for the spec's quad total.** The alternative considered and rejected (an `openEdges` oracle tolerating a designed T-junction under one bottom quad) preserved a number in the spec at the cost of the property the spec exists to protect: this is a 3D-printing product, and a deliberately non-manifold STL — with a suite taught to expect exactly that non-manifoldness forever — is worse than 0.33% more triangles. Slicers differ in how they treat non-manifold input, and some repair it in ways that change geometry. The spec's out-of-scope fan for **terraced** mode is untouched: `columns` does not change.

**Counting is enforced, not trusted.** `surface` counts its quads in closed form and returns through `Sink.finish('surface')`, which throws `surface: counted N quads, emitted M` if any emitter loop miscounts — so a wrong count fails loudly instead of shipping zeroed vertices as degenerate triangles at the origin. `feat/test-gates` closed `Sink` this way specifically because this generator is its second consumer.

**Volume** (design § `surface(prep, p)`): per cell `c² × (2·yNW + ySW + 2·ySE + yNE) / 6` — the prism under each of the two triangles is its area (`c²/2`) times the mean of its three corners, and the split is NW–SE so NW and SE appear in both triangles. `c² × mean-of-four` is only right for a planar quad and must not be used. The fan lies in `y = 0` and contributes nothing to `signedVolume`; `volumeOffOrigin` sees it, which is why both origins are asserted.

**Height.** The cross-form test below pins the true smooth height where it lives — the east corner's vertex at `3 + 15/10 · 5 = 10.5` — and nothing else: the Height *row* rule (`deriveFromGeometry`) is Task 5's, with its own unit test there. No assertion in this task depends on a later task.

- [ ] **Step 1: Write the failing surface tests**

Append to `src/core/surface.test.ts` (keep the existing imports, `raster` helper and `P`; add `surface` to the `./surface` import, `columns` to the `./relief` import, and `import { expectVolume, isClosed, triangleCount } from '../../test/stl-utils'`):

```ts
describe('surface', () => {
  /** A ramp whose cells sit exactly on plateau levels: corners 0, 5, 15, 20 → y 3, 5.5, 10.5, 13. */
  const ramp = raster(3, 1, (x) => 10 * x)

  it('[design § surface] emits w·h tops, 2w + 2h skirt quads and a w + h bottom fan, exactly filled', () => {
    const g = surface(prepare(raster(3, 2, () => 100), P), P)
    const quads = 3 * 2 + 3 * (3 + 2)
    expect(triangleCount(g)).toBe(quads * 2)
    expect(g.positions.length).toBe(quads * 12)   // exactly filled: the closed-form count and the emission agree (finish enforces it)
    expect(g.indices.length).toBe(quads * 6)
    expect(g.uvs.length).toBe(quads * 8)
    expect(g.topIndexCount).toBe(3 * 2 * 6)
  })
  it('[design § surface] every fan triangle starts at the centre, lies in y = 0, and has the signed area its side implies', () => {
    const g = surface(prepare(raster(3, 2, () => 100), P), P)
    const skirtEnd = (3 * 2 + 2 * (3 + 2)) * 6
    for (let t = skirtEnd; t < g.indices.length; t += 3) {
      const [a, b, c] = [g.indices[t]! * 3, g.indices[t + 1]! * 3, g.indices[t + 2]! * 3]
      expect(g.positions[a + 1]).toBe(0); expect(g.positions[b + 1]).toBe(0); expect(g.positions[c + 1]).toBe(0)
      expect(g.positions[a]).toBe(1.5); expect(g.positions[a + 2]).toBe(1)   // the apex: the centre of the 3 × 2 base
      // Twice the signed XZ area, (b − a) × (c − a): c · H/2 = 1 for a north or south segment, c · W/2 = 1.5 for east or
      // west, and positive for every one of them — the sign is the winding, so this pins −Y directly, not by magnitude.
      const area2 = (g.positions[b]! - g.positions[a]!) * (g.positions[c + 2]! - g.positions[a + 2]!) - (g.positions[b + 2]! - g.positions[a + 2]!) * (g.positions[c]! - g.positions[a]!)
      const onNorthOrSouth = g.positions[b + 2] === g.positions[c + 2]   // both perimeter points share z
      expect(area2).toBe(onNorthOrSouth ? 1 : 1.5)
    }
  })
  it('[§7.1] a single cell is a closed 7-quad solid with volume cell² · base', () => {
    const g = surface(prepare(raster(1, 1, () => 50), P), P)
    expect(triangleCount(g)).toBe(14)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expectVolume(g, P.baseMM)
    expect(g.volumeMM3).toBeCloseTo(P.baseMM, 6)
  })
  it('[design § Error handling] a flat region is a closed slab, one plateau, every top vertex at the base height', () => {
    const g = surface(prepare(raster(3, 2, () => 100), P), P)
    expect(g.plateauCount).toBe(1)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expectVolume(g, 3 * 2 * P.baseMM)
    for (let t = 0; t < g.topIndexCount; t++) expect(g.positions[g.indices[t]! * 3 + 1]).toBe(P.baseMM)
  })
  it('[design § Height mapping] the surface passes exactly through the terraced plateau tops', () => {
    // Two cells wide per level, so the corners inside each level equal its value and the corner between them
    // sits at exactly hMin + 1·stepM: y must be base, base + plate, base + 2·plate = 3, 8, 13.
    const r = raster(4, 2, (x) => (x < 2 ? 0 : 20))
    const prep = prepare(r, P)
    const g = surface(prep, P)
    const yOfVertex = (quad: number, v: number) => g.positions[(quad * 4 + v) * 3 + 1]!
    expect(yOfVertex(0, 0)).toBe(3)     // cell (0,0) NW = corner (0,0) = 0 m → base
    expect(yOfVertex(1, 3)).toBe(8)     // cell (0,1) NE = corner (0,2) = 10 m → base + plate
    expect(yOfVertex(3, 3)).toBe(13)    // cell (0,3) NE = corner (0,4) = 20 m → base + 2·plate
    const maxY = (geom: { positions: Float32Array }) => Math.max(...Array.from({ length: geom.positions.length / 3 }, (_, k) => geom.positions[k * 3 + 1]!))
    expect(maxY(g)).toBe(maxY(columns(prep, P)))
    expect(maxY(g)).toBe(13)
    expect(isClosed(g.positions, g.indices)).toBe(true)
  })
  it('[design § surface] volume follows the NW–SE triangle split, closed, verified from both origins on a ramp', () => {
    const g = surface(prepare(ramp, P), P)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    // cells: (3 + 5.5)/2 + (5.5 + 10.5)/2 + (10.5 + 13)/2 = 4.25 + 8 + 11.75
    expectVolume(g, 24)
    expect(g.volumeMM3).toBeCloseTo(24, 6)
  })
  it('[design § surface] a saddle is not c² · mean-of-four: the split weights NW and SE twice', () => {
    // 0 10 / 10 0 → corners 0 5 10 / 5 5 5 / 10 5 0 → y 3 5.5 8 / 5.5 5.5 5.5 / 8 5.5 3
    const g = surface(prepare(raster(2, 2, (x, y) => ((x + y) % 2 === 0 ? 0 : 10)), P), P)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    // (2·3 + 5.5 + 2·5.5 + 5.5)/6 twice and (2·5.5 + 5.5 + 2·5.5 + 8)/6 twice = (28 + 35.5) · 2 / 6
    expectVolume(g, 127 / 6)
    expect(g.volumeMM3).toBeCloseTo(127 / 6, 6)
    expect(g.volumeMM3).not.toBeCloseTo(22, 3)   // the mean-of-four answer
  })
  it('[design § Cross-form] same plateau count, hMin and hMax; the smooth volume is ≥ the terraced one; the east corner sits at the true height', () => {
    // Remainders 5 and 5 under a 10 m step: the floors lose 5 m and 5 m, the surface keeps them.
    const prep = prepare(raster(3, 1, (x) => [0, 5, 15][x]!), P)
    const terraced = columns(prep, P)
    const smooth = surface(prep, P)
    expect(smooth).toMatchObject({ plateauCount: terraced.plateauCount, hMin: terraced.hMin, hMax: terraced.hMax })
    expectVolume(terraced, 3 + 3 + 8)
    expectVolume(smooth, 3.625 + 6.125 + 9.25)   // corners 0 2.5 10 15 → y 3 4.25 8 10.5
    expect(smooth.volumeMM3).toBeGreaterThan(terraced.volumeMM3)
    // The surface keeps climbing past the last plateau top (8) to the raw maximum: base + 15/10 · plate = 10.5 at the east corner.
    expect(smooth.positions[(2 * 4 + 3) * 3 + 1]).toBe(10.5)   // cell 2's NE vertex
  })
  it('[§5 UC7] the top UVs put v = 1 on the north edge and fall southward; skirt and bottom carry 0,0', () => {
    const w = 3, h = 2
    const g = surface(prepare(raster(w, h, () => 0), P), P)
    /** Tops are emitted first in cell order, four vertices per quad, and `Sink.top4` writes (u0, v0) at the
     *  cell's north-west corner (x0, z0) and (u0, v1) at its south-west (x0, z1) — the `Sink.top` layout. */
    const uvOfCell = (i: number, j: number) => {
      const o = (i * w + j) * 8
      return { u: g.uvs[o]!, v: g.uvs[o + 1]!, vSouth: g.uvs[o + 3]! }
    }
    expect(uvOfCell(0, 0).v).toBe(1)
    expect(uvOfCell(0, 0).u).toBe(0)
    expect(uvOfCell(0, 0).vSouth).toBe(1 - 1 / h)
    expect(uvOfCell(h - 1, w - 1).vSouth).toBe(0)
    expect(uvOfCell(h - 1, w - 1).u).toBeCloseTo((w - 1) / w, 6)
    const zeroes = new Array(8).fill(0)
    for (let q = w * h; q < g.positions.length / 12; q++) expect(Array.from(g.uvs.slice(q * 8, q * 8 + 8))).toEqual(zeroes)
  })
  it('positions are in millimetres with X east and Z south, and the footprint is w·c by h·c', () => {
    const g = surface(prepare(raster(3, 2, () => 0), P), { ...P, cellMM: 0.5 })
    let maxX = 0, maxZ = 0
    for (let i = 0; i < g.positions.length; i += 3) { maxX = Math.max(maxX, g.positions[i]!); maxZ = Math.max(maxZ, g.positions[i + 2]!) }
    expect(maxX).toBeCloseTo(1.5, 6)
    expect(maxZ).toBeCloseTo(1.0, 6)
    expect(isClosed(g.positions, g.indices)).toBe(true)
  })
})
```

- [ ] **Step 2: Run it to verify it fails for the right reason**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/core/surface.test.ts`
Expected: FAIL — `surface` is not exported from `./surface`.

- [ ] **Step 3: Add the four emitters to `Sink`**

In `src/core/sink.ts`, after `wallZ`:

```ts
  /** Top face over one cell with a height per corner — NW at (x0, z0), SW at (x0, z1), SE at (x1, z1), NE at (x1, z0),
   *  the order `top` writes, split NW–SE by `push`; `top` is the flat special case. (u0, v0) sits at (x0, z0), (u1, v1) at (x1, z1). */
  top4(x0: number, x1: number, z0: number, z1: number, nw: number, sw: number, se: number, ne: number, u0: number, v0: number, u1: number, v1: number) {
    this.push(x0, nw, z0, x0, sw, z1, x1, se, z1, x1, ne, z0, u0, v0, u0, v1, u1, v1, u1, v0)
  }
  /** Vertical face in the plane X = x from the base plane up to a sloped top edge — y0 at z0, y1 at z1 — facing ±X. */
  skirtX(x: number, z0: number, z1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing < 0) this.push(x, 0, z0, x, 0, z1, x, y1, z1, x, y0, z0)
    else this.push(x, 0, z0, x, y0, z0, x, y1, z1, x, 0, z1)
  }
  /** Vertical face in the plane Z = z from the base plane up to a sloped top edge — y0 at x0, y1 at x1 — facing ±Z. */
  skirtZ(z: number, x0: number, x1: number, y0: number, y1: number, facing: 1 | -1) {
    if (facing > 0) this.push(x0, 0, z, x1, 0, z, x1, y1, z, x0, y0, z)
    else this.push(x0, 0, z, x0, y0, z, x1, y1, z, x1, 0, z)
  }
  /** Two triangles of a bottom fan at y = 0 facing −Y: the centre, then three consecutive perimeter points walked
   *  clockwise seen from above — east along the north edge first, the direction `bottom` writes its corners. */
  bottomFan(cx: number, cz: number, ax: number, az: number, bx: number, bz: number, dx: number, dz: number) {
    this.push(cx, 0, cz, ax, 0, az, bx, 0, bz, dx, 0, dz)
  }
```

- [ ] **Step 4: Implement `surface`**

Append to `src/core/surface.ts` (and change its imports to `import { Sink } from './sink'` and `import type { ColumnGeometry, Prepared, Raster, ReliefParams } from './types'`):

```ts
/**
 * The smooth form (design § surface): a continuous surface over the unquantised smoothed field, same
 * `ColumnGeometry` as `columns`, same height scale — `y = baseMM + (h − hMin) / stepM × plateMM` is the
 * terraced mapping without the floor, so the surface passes through every plateau top. Three emissions, all
 * reading `prep.corners`: the tops (first, in cell order, so the first h·w quads carry the map), a skirt from every
 * boundary corner down to the base plane, and a bottom fan from the centre of the base over the perimeter.
 * Neighbours share their edge, so there are no interior walls; every skirt bottom edge is matched by one fan
 * triangle, so the mesh is closed (spec §8) — verified in the pipeline benchmark at 200², 594² and per cropped tile.
 * Takes `Omit<Prepared, 'plateaus'>` because the ghost feeds it a raw raster with the model's hMin (relief.ts `buildGhost`).
 */
export function surface(prep: Omit<Prepared, 'plateaus'>, p: ReliefParams): ColumnGeometry {
  const { corners, hMin, hMax, plateauCount } = prep
  const { width: w, height: h } = prep.raster
  const c = p.cellMM, W = w * c, H = h * c
  const Y = new Float64Array(corners.length)
  for (let k = 0; k < corners.length; k++) Y[k] = p.baseMM + ((corners[k]! - hMin) / p.stepM) * p.plateMM
  const at = (I: number, J: number) => Y[I * (w + 1) + J]!
  /** Tops, four skirt sides of w or h quads each, and a fan of (2w + 2h) / 2 quads — closed form, so no second pass.
   *  `finish` below is what checks it: a loop that miscounts throws instead of leaving zeroed vertices. */
  const quads = w * h + 3 * (w + h)
  const s = new Sink(quads)
  let volumeMM3 = 0
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const nw = at(i, j), sw = at(i + 1, j), se = at(i + 1, j + 1), ne = at(i, j + 1)
      s.top4(j * c, (j + 1) * c, i * c, (i + 1) * c, nw, sw, se, ne, j / w, 1 - i / h, (j + 1) / w, 1 - (i + 1) / h)
      /** The prism under each of the quad's two triangles (split NW–SE by `Sink`) is its area × the mean of its three corners. */
      volumeMM3 += (c * c * (2 * nw + sw + 2 * se + ne)) / 6
    }
  }
  const topIndexCount = s.count * 6
  // Skirt: the boundary corners down to y = 0. Same table as the tops, so the shared edge is bit-identical.
  for (let j = 0; j < w; j++) {
    s.skirtZ(0, j * c, (j + 1) * c, at(0, j), at(0, j + 1), -1)
    s.skirtZ(H, j * c, (j + 1) * c, at(h, j), at(h, j + 1), 1)
  }
  for (let i = 0; i < h; i++) {
    s.skirtX(0, i * c, (i + 1) * c, at(i, 0), at(i + 1, 0), -1)
    s.skirtX(W, i * c, (i + 1) * c, at(i, w), at(i + 1, w), 1)
  }
  /** Bottom: a fan from the centre of the base over the perimeter, walked clockwise from above, two fan triangles per
   *  quad. One perimeter segment per triangle is what matches every skirt bottom edge exactly; a single bottom quad
   *  would leave its long edges unmatched. The apex is interior, so no triangle is degenerate. 2w + 2h points, always even. */
  const ring: number[] = []
  for (let j = 0; j < w; j++) ring.push(j * c, 0)
  for (let i = 0; i < h; i++) ring.push(W, i * c)
  for (let j = w; j > 0; j--) ring.push(j * c, H)
  for (let i = h; i > 0; i--) ring.push(0, i * c)
  const n = ring.length / 2
  for (let k = 0; k < n; k += 2) {
    const a = k * 2, b = (k + 1) * 2, d = ((k + 2) % n) * 2
    s.bottomFan(W / 2, H / 2, ring[a]!, ring[a + 1]!, ring[b]!, ring[b + 1]!, ring[d]!, ring[d + 1]!)
  }
  return { ...s.finish('surface'), topIndexCount, plateauCount, hMin, hMax, volumeMM3 }
}
```

- [ ] **Step 5: Run the surface tests, then the whole suite**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/core/surface.test.ts && pnpm typecheck && pnpm lint && pnpm vitest run --coverage`
Expected: all PASS. Coverage: `src/core/sink.ts` and `src/core/surface.ts` at 100% — every skirt facing, `top4` and `bottomFan` are exercised by any grid with `w ≥ 1, h ≥ 1`, and `finish`'s two throws by the existing `relief.test.ts` Sink cases.

- [ ] **Step 6: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/core/sink.ts src/core/surface.ts src/core/surface.test.ts && git commit -m "feat(core): smooth surface generator over the corner table"
```

---

## Task 4 — `form` and `ghost` settings, URL keys; spec v1.6 as its own docs commit

**Files:**
- Modify: `src/core/types.ts` (add `Form`), `src/core/settings.ts:5,13,41,43`, `src/store/url.ts:42-45,52-55,59-66`, `src/store/url.test.ts:10-18,47-50,60-69`, `e2e/load.spec.ts:4`, `docs/spec.md` (second commit)
- Test: `src/store/url.test.ts`, `e2e/load.spec.ts`

**Interfaces:**
- Consumes: `DEFAULTS`, `LIMITS`, `Settings` from `src/core/settings.ts`; `parseSettings`, `serializeSettings` from `src/store/url.ts`.
- Produces: `export type Form = 'terraced' | 'smooth'` in `src/core/types.ts`; `ReliefSettings.form: Form` (default `'terraced'`, URL key `form`, values `terraced` | `smooth`, junk → default); `ViewSettings.ghost: boolean` (default `false`, URL key `ghost`, `1` | `0`). Serialised key order: `… smooth, form, foot, bed, margin, contours, cuts, ghost, tex`. The URL key `smooth` for `smoothSigma` is **not** renamed (shared links keep working, the same reasoning that kept `cuts` when the toggle moved tabs; only the label changes, Task 9).

- [ ] **Step 1: Write the failing URL tests**

In `src/store/url.test.ts`:

Replace the round-trip fixture (lines 11–16) with:

```ts
    const s = {
      region: { lat: 46.5, lon: 7.75, sizeKm: 12, rotationDeg: 30 },
      relief: { stepM: 25, plateMM: 4, baseMM: 2, smoothSigma: 1, form: 'smooth' as const },
      print: { footprintMM: 210, bed: { preset: 'custom' as const, widthMM: 300, depthMM: 200 }, marginMM: 8, tilesOverride: { cols: 3, rows: 2 } },
      view: { texture: 'plain' as const, contours: false, cuts: true, ghost: true },
    }
```

Replace the `view flags` test (lines 47–50) with:

```ts
  it('view flags read 1/0 and fall back on anything else', () => {
    expect(parseSettings('?contours=0&cuts=1&ghost=1').view).toEqual({ texture: 'map', contours: false, cuts: true, ghost: true })
    expect(parseSettings('?contours=yes').view.contours).toBe(DEFAULTS.view.contours)
    expect(parseSettings('?ghost=yes').view.ghost).toBe(false)
  })
```

In the `[§4.1] tex` test, change the `toContain` string to `'&contours=1&cuts=0&ghost=0&tex=plain'`.

Append a new describe:

```ts
describe('[design § Data model] form', () => {
  it('defaults to terraced, round-trips smooth, ignores junk, and sits in the relief slice after smooth', () => {
    expect(parseSettings('').relief.form).toBe('terraced')
    expect(parseSettings('?form=smooth').relief.form).toBe('smooth')
    expect(parseSettings('?form=wavy').relief.form).toBe('terraced')
    expect(parseSettings('?form=').relief.form).toBe('terraced')
    const s = parseSettings('?form=smooth')
    expect(serializeSettings(s)).toContain('&smooth=1.5&form=smooth&foot=297')
    expect(parseSettings(serializeSettings(s)).relief.form).toBe('smooth')
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm vitest run src/store/url.test.ts`
Expected: FAIL — `form` and `ghost` are absent from the parsed objects (and `pnpm typecheck` would reject `form:` in the fixture).

- [ ] **Step 3: Add the types, defaults and URL keys**

`src/core/types.ts` — add after `Raster`:

```ts
/** Design § Data model: terraced = stepped columns (§7.1 step 4), smooth = the continuous surface (step 5). A relief setting: it changes the STL. */
export type Form = 'terraced' | 'smooth'
```

`src/core/settings.ts`:

```ts
import type { Form, Region } from './types'
```

```ts
export type ReliefSettings = { stepM: number; plateMM: number; baseMM: number; smoothSigma: number; form: Form }
```

```ts
/** `ghost` draws the raw terrain over the model (design § Ghost): view-only, never exported. */
export type ViewSettings = { texture: 'map' | 'plain'; contours: boolean; cuts: boolean; ghost: boolean }
```

```ts
  relief: { stepM: 10, plateMM: 5, baseMM: 3, smoothSigma: 1.5, form: 'terraced' },
```

```ts
  view: { texture: 'map', contours: true, cuts: false, ghost: false },
```

`src/store/url.ts` — in `parseSettings`, the `relief` block:

```ts
    relief: {
      stepM: num(q, 'step', d.relief.stepM, LIMITS.stepM), plateMM: num(q, 'plate', d.relief.plateMM, LIMITS.plateMM),
      baseMM: num(q, 'base', d.relief.baseMM, LIMITS.baseMM), smoothSigma: num(q, 'smooth', d.relief.smoothSigma, LIMITS.smoothSigma),
      form: q.get('form') === 'smooth' ? 'smooth' : 'terraced',
    },
```

and the `view` block:

```ts
    view: {
      texture: q.get('tex') === 'plain' ? 'plain' : 'map',
      contours: flag(q, 'contours', d.view.contours), cuts: flag(q, 'cuts', d.view.cuts), ghost: flag(q, 'ghost', d.view.ghost),
    },
```

In `serializeSettings`, the `URLSearchParams` literal:

```ts
  const q = new URLSearchParams({
    lat: r.lat.toFixed(6), lon: r.lon.toFixed(6), size: String(r.sizeKm), rot: String(r.rotationDeg),
    step: String(f.stepM), plate: String(f.plateMM), base: String(f.baseMM), smooth: String(f.smoothSigma), form: f.form,
    foot: String(p.footprintMM), bed: p.bed.preset, margin: String(p.marginMM),
    contours: v.contours ? '1' : '0', cuts: v.cuts ? '1' : '0', ghost: v.ghost ? '1' : '0', tex: v.texture,
  })
```

- [ ] **Step 4: Run the unit suite and typecheck**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm vitest run`
Expected: all PASS. `ReliefParams` does not carry `form` until Task 5; `params()` in `src/store/terrain.ts` spreads `s.relief` into a wider object, which TypeScript accepts, and the worker ignores the extra key for now. `settings.test.ts` "patching one view flag keeps the other" still holds because it spreads `DEFAULTS.view`.

- [ ] **Step 5: Update the pinned URL in `e2e/load.spec.ts`**

Line 4 becomes:

```ts
const DEFAULT_URL = '?lat=50.883073&lon=4.701060&size=8&rot=0&step=10&plate=5&base=3&smooth=1.5&form=terraced&foot=297&bed=x1&margin=5&contours=1&cuts=0&ghost=0&tex=map'
```

- [ ] **Step 6: Run `load.spec.ts` under the E2E rules**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && uptime && pnpm build && ( set -o noclobber; echo load > /private/tmp/claude-501/pw-lock ) && pnpm exec playwright test --project=chromium --workers=1 --output=/private/tmp/claude-501/pw-out-load e2e/load.spec.ts; rm -f /private/tmp/claude-501/pw-lock
```

Expected: 3 passed. UC1 pins the new URL string exactly.

- [ ] **Step 7: Commit the code**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/core/types.ts src/core/settings.ts src/store/url.ts src/store/url.test.ts e2e/load.spec.ts && git commit -m "feat(settings): form and ghost settings with URL keys"
```

- [ ] **Step 8: Amend `docs/spec.md` to v1.6**

Make exactly these edits (the design doc plus the controller's rulings are the source of each sentence):

1. §2 non-goals, the line starting `- Smooth-edge geometry and the median smoothing method.` → replace with:
   ```
   - Smooth-**edge** geometry (terraces kept, outlines curved) and the median smoothing method. **v2** —
     the stepped column mesh is the product; the Python tool's other strategies were never printed. The
     smooth *surface* form (no terraces at all, §7.1 step 5) is v1 as of v1.6.
   ```
2. §4.1 `ReliefSettings`: add the line `  form: 'terraced' | 'smooth'   // §7.1 step 4 or step 5; default 'terraced'. Changes the STL.` after `smoothSigma`. `ViewSettings` becomes `type ViewSettings = { texture: 'map' | 'plain'; contours: boolean; cuts: boolean; ghost: boolean }`. The defaults sentence ends `…, map texture, contours on, cuts off, ghost off, terraced form.`
3. §4.2: the `totalHeightMM` line becomes two:
   ```
   totalHeightMM  = baseMM + (plateauCount - 1) * plateMM            (terraced)
                  = baseMM + (hMax - hMin) / stepM * plateMM          (smooth — the surface keeps climbing to the raw maximum)
   ```
   and append after the `cellMM` line:
   ```
   fidelity       = { rmseM, maxM, biasM } of err(i, j) = modelM(i, j) − rawM(i, j) over the print grid (§7.1 step 8)
   ```
4. §5 UC7 row becomes: `| UC7 | Toggle texture / contours / cuts / ghost | Display only; the relief is never rebuilt. The ghost asks the worker for its own overlay geometry once per raster and height mapping, never on a form switch. |`
5. §6 the `*Relief*` bullet becomes:
   ```
     - *Relief*: form (Terraced ‖ Smooth), step, plate height, base, detail (blur σ in cells, 0 = off);
       derived vertical scale, total height, exaggeration, plateaus (terraced only), fidelity
       (RMSE · max · bias, metres of terrain). View: texture, contours, ghost. Note: "View settings do not
       affect the export."
   ```
6. §7.1 step 5 becomes two entries, and two steps are appended:
   ```
   5. **Smooth surface** (alternative to 4, `core/surface.ts`, selected by `form`): a continuous surface over
      the *unquantised* smoothed field with `y = baseMM + (h − hMin) / stepM × plateMM` — the terraced mapping
      without the floor, so it passes exactly through every plateau top. Corner heights are the mean of the
      four adjacent cell centres (edges clamped), kept on the prepared field and cropped with the tile; the
      tops, a perimeter skirt to the base plane and a bottom fan from the centre of the base all read that one
      table, so the mesh is closed by construction (one perimeter segment per fan triangle matches every skirt
      bottom edge) and adjacent tiles butt together along their skirts. `w·h + 3(w + h)` quads. Exports a real STL.
      Design: `docs/superpowers/specs/2026-09-07-smooth-surface-design.md`; the fan is the construction
      `docs/research/2026-09-07-pipeline-benchmark.md` §2 verified.
   5b. **Smooth edges** (terraces kept, their outlines curved): **v2**, see §2 and §11 Q3. One outline polygon
      per level must drive both the top triangulation and the wall extrusion —
      `docs/research/2026-09-07-edge-smoothing-postmortem.md`.
   ```
   and after step 7:
   ```
   8. **Fidelity** (`core/fidelity.ts`): `err = modelM − rawM` per cell against the raster as it entered step 2 —
      before the blur, before the quantise. RMSE, max |err| and bias, in metres of terrain. Terraced model height
      is `hMin + plateau × stepM`; smooth, the mean of the cell's four corner heights.
   9. **Ghost** (display only, `ghost`): step 5's generator over the raw raster of step 1, on the model's mapping
      and `hMin`, drawn translucent over the relief. Never exported; independent of `form`.
   ```
7. §11 Q3 becomes:
   ```
   3. Whether the "smooth edges" variant ships in v1 or moves to v2 with the other extras.
      **Decided — v2**, and this applies to *edge* smoothing only (terraces kept, outlines curved; §7.1
      step 5b). The smooth *surface* form (§7.1 step 5) shipped in v1.6 and is a different product.
   ```
8. Revision history, append:
   ```
   - v1.6 — 2026-09-07 — §2, §4.1, §4.2, §5 UC7, §6, §7.1 steps 5/8/9, §11 Q3: smooth surface form, terrain ghost, fidelity readout; smooth total height; Detail replaces Smoothing/Sigma in the panel. Before the smooth-surface plan.
   ```

- [ ] **Step 9: Commit the spec on its own**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add docs/spec.md && git commit -m "docs(spec): v1.6 — smooth surface form, ghost, fidelity, smooth total height"
```

---

## Task 5 — `form` selects the generator for the build, every export tile, and the Height

**Files:**
- Modify: `src/core/types.ts:10-16` (`ReliefParams`), `src/core/relief.ts` (`generate`, `buildRelief`), `src/core/derive.ts:34-42` (`deriveFromGeometry`), `src/core/derive.test.ts:33-40`, `src/worker/handle.ts:34`, `e2e/helpers/expected.ts:7,74`
- Fixture literals to extend with `form: 'terraced'` (first commit): `src/core/relief.test.ts:11`, `src/core/contours.test.ts:11`, `src/core/tiling.test.ts:14`, `src/core/export/zip.test.ts:9`, `src/core/export/stl.test.ts:13`, `src/core/surface.test.ts` (`P`), `src/worker/handle.test.ts:9`, `src/store/worker-client.test.ts:35` (`params`, sent through `ask()` as `Unsent<WorkerRequest>`), `src/worker/relief.worker.test.ts:15` (`params` as `WorkerRequest.params`), `test/relief.bench.ts:12`, `test/stl-utils.test.ts:11`
- Test: `src/core/relief.test.ts`, `src/core/derive.test.ts`, `src/worker/handle.test.ts`

**Interfaces:**
- Consumes: `surface` from `src/core/surface.ts` (Task 3); `Form` from `src/core/types.ts` (Task 4); `expectOriginsAgree`, `isClosed`, `parseStl`, `signedVolume`, `volumeOffOrigin` from `test/stl-utils.ts`.
- Produces: `ReliefParams.form: Form` (required); `export function generate(prep: Prepared, p: ReliefParams): ColumnGeometry` in `src/core/relief.ts` — `p.form === 'smooth' ? surface(prep, p) : columns(prep, p)`; `buildRelief` dispatches through it; the worker's export loop calls `generate(tile, req.params)`; the E2E oracle's per-tile triangle count comes from `generate`. `deriveFromGeometry(s: Settings, g: { plateauCount: number; volumeMM3: number; hMin: number; hMax: number })` — `totalHeightMM` is `baseMM + (plateauCount − 1) · plateMM` terraced and `baseMM + (hMax − hMin) / stepM · plateMM` smooth (controller ruling: Height is a printing figure and must be the true model height; the smooth surface keeps climbing past the last plateau top to the raw maximum, up to one plate height taller). All existing call sites (`ReliefTab`, `PrintTab`, `TileCuts`) pass a whole `ReliefGeometry`, which carries `hMin`/`hMax`, so they compile unchanged.

Two commits: the fixture sweep first (typecheck is its only test — green on its own, `form` is not yet read), then the dispatch and the Height rule.

- [ ] **Step 1: Add `form` to `ReliefParams` and every fixture literal, and commit that alone**

`src/core/types.ts`:

```ts
export type ReliefParams = {
  stepM: number       // elevation per plateau
  plateMM: number     // printed height per plateau
  baseMM: number      // solid base under plateau 0
  cellMM: number      // printed size of one grid cell
  smoothSigma: number // gaussian sigma in cells; 0 disables
  form: Form          // terraced columns or the smooth surface (design § Core)
}
```

In each file listed under **Files**, the params literal becomes `{ stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0, form: 'terraced' }` (the bench keeps `cellMM: 0.5, smoothSigma: 1.5`; `worker-client.test.ts` keeps its own `raster`). Where the literal is untyped (`tiling.test.ts`, `handle.test.ts`, `worker-client.test.ts`, `relief.worker.test.ts`), add `as const` after `'terraced'` or type it `: ReliefParams` so the string literal is not widened. `tsconfig.app.json` includes `src`, `test` and `e2e`, so `pnpm typecheck` is the arbiter — every literal it rejects goes on this list.

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm lint && pnpm vitest run`
Expected: all PASS — `params()` in `src/store/terrain.ts` spreads `s.relief`, which carries `form` since Task 4; nothing reads it yet.

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add -A src test && git commit -m "chore(core): form on ReliefParams and every fixture that builds one"
```

- [ ] **Step 2: Write the failing dispatch and Height tests**

Append to `src/core/relief.test.ts` (add `generate` to the `./relief` import and `import { surface } from './surface'` — Tasks 7 and 9 extend this same import line, they do not add a second one; `expectVolume`, `isClosed`, `triangleCount` are already imported):

```ts
describe('[design § Core] generate and buildRelief dispatch on form', () => {
  const ramp = raster(3, 1, (x) => 10 * x)
  it('terraced is columns, smooth is surface, on the same Prepared', () => {
    const prep = prepare(ramp, P)
    expect(generate(prep, P).volumeMM3).toBe(columns(prep, P).volumeMM3)
    expect(generate(prep, { ...P, form: 'smooth' }).volumeMM3).toBe(surface(prep, { ...P, form: 'smooth' }).volumeMM3)
    expect(triangleCount(generate(prep, { ...P, form: 'smooth' }))).toBe(2 * (3 + 3 * 4))
  })
  it('buildRelief in smooth form is closed, carries contours and keeps the plateau count', () => {
    const g = buildRelief(raster(4, 2, (x) => (x < 2 ? 0 : 20)), { ...P, form: 'smooth' })
    expect(g.plateauCount).toBe(3)
    expect(isClosed(g.positions, g.indices)).toBe(true)
    expectVolume(g, 64)   // rows of 3 + 5.5 + 10.5 + 13, twice
    expect(g.contours).toBeInstanceOf(Float32Array)
    // Block j = 1 (cells 0 | 20 on both rows) crosses the k = 1 and k = 2 levels once each: two segments, two
    // endpoints each, three floats a point. Blocks 0 and 2 are flat and trace nothing.
    expect(g.contours.length).toBe(12)
  })
})
```

In `src/core/derive.test.ts`, add a helper beside `withPrint` and replace the `deriveFromGeometry` describe:

```ts
const withRelief = (relief: Partial<Settings['relief']>): Settings => ({ ...DEFAULTS, relief: { ...DEFAULTS.relief, ...relief } })
```

```ts
describe('deriveFromGeometry', () => {
  it('[§4.2] terraced: total height = base + (plateaus − 1) · plate; PLA at 1.24 g/cm³', () => {
    const g = deriveFromGeometry(DEFAULTS, { plateauCount: 18, volumeMM3: 250_000, hMin: 0, hMax: 170 })
    expect(g.totalHeightMM).toBe(3 + 17 * 5)
    expect(g.volumeCM3).toBeCloseTo(250, 9)
    expect(g.weightG).toBeCloseTo(310, 9)
  })
  it('[§4.2] smooth: total height = base + (hMax − hMin) / step · plate — the raw maximum, not the last plateau top', () => {
    // 0 … 25 m under a 10 m step: three plateaus, so terraced tops out at 3 + 2·5 = 13; the surface reaches 3 + 2.5·5 = 15.5.
    const g = { plateauCount: 3, volumeMM3: 0, hMin: 0, hMax: 25 }
    expect(deriveFromGeometry(withRelief({ form: 'terraced' }), g).totalHeightMM).toBe(13)
    expect(deriveFromGeometry(withRelief({ form: 'smooth' }), g).totalHeightMM).toBe(15.5)
  })
})
```

Append to `src/worker/handle.test.ts` (add `volumeOffOrigin` to its `test/stl-utils` import if it is not there — at `3fdfc2d` it is not; `expectOriginsAgree`, `isClosed`, `parseStl`, `signedVolume`, `unzipSync`, `buildRelief`, `handle` are; `params` now has `form: 'terraced'`):

```ts
  it('[design § Tiled export] a smooth 2 × 2 export is four closed tiles that butt together: their volumes sum to the whole', () => {
    const r: Raster = { data: new Float32Array(16), width: 4, height: 4 }
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) r.data[y * 4 + x] = 10 * x + 40 * (3 - y)
    const smooth = { ...params, form: 'smooth' as const }
    const plan = { cols: 2, rows: 2, tileWidthMM: 2, tileDepthMM: 2 }
    const res = handle({ type: 'export', id: 10, raster: r, params: smooth, name: 'leuven', plan })
    if (res.type !== 'exported') throw new Error(res.type)
    const files = unzipSync(new Uint8Array(res.file))
    expect(Object.keys(files).sort()).toEqual(['leuven-ne.stl', 'leuven-nw.stl', 'leuven-se.stl', 'leuven-sw.stl'])
    let sum = 0, sumOff = 0
    for (const name of Object.keys(files)) {
      const g = parseStl(asBuffer(files[name]!))
      expect(g.count, name).toBe(2 * (2 * 2 + 3 * (2 + 2)))
      // Per tile: each tile carries its own fan, and a sum can hide one tile too heavy against another too light.
      expect(isClosed(g.positions, g.indices), name).toBe(true)
      expectOriginsAgree(g, name)
      sum += signedVolume(g.positions, g.indices)
      sumOff += volumeOffOrigin(g.positions, g.indices)
    }
    // Exact only because every tile reads the same corner table: a tile-local table would clamp at the seam
    // and the four volumes would not add up to the whole raster's.
    const whole = buildRelief(r, smooth).volumeMM3
    expect(sum).toBeCloseTo(whole, 3)
    expect(sumOff).toBeCloseTo(whole, 3)
  })
```

- [ ] **Step 3: Run them to verify they fail for the right reason**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/core/relief.test.ts src/core/derive.test.ts src/worker/handle.test.ts`
Expected: FAIL — `generate` is not exported; `deriveFromGeometry` rejects `hMin`/`hMax` or returns 13 for smooth; the smooth export's per-tile count is the terraced one.

- [ ] **Step 4: Implement `generate`, route the build and the export tiles through it, and the Height rule**

`src/core/relief.ts` — add `surface` to the import from `./surface`, add `ColumnGeometry` to the type import, and replace `buildRelief`:

```ts
/** The form's generator over one prepared field — the single dispatch the viewport build and every export tile go through (design § Core). */
export function generate(prep: Prepared, p: ReliefParams): ColumnGeometry {
  return p.form === 'smooth' ? surface(prep, p) : columns(prep, p)
}

export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry {
  const prep = prepare(input, p)
  return { ...generate(prep, p), contours: contourSegments(prep, p) }
}
```

`src/core/derive.ts` — replace `deriveFromGeometry`:

```ts
/** The numbers that need a built geometry: height of the print and the PLA estimate. */
export function deriveFromGeometry(s: Settings, g: { plateauCount: number; volumeMM3: number; hMin: number; hMax: number }): { totalHeightMM: number; volumeCM3: number; weightG: number } {
  const volumeCM3 = g.volumeMM3 / 1000
  const { baseMM, plateMM, stepM, form } = s.relief
  /** Terraced tops out at the last plateau; the smooth surface keeps climbing to the raw maximum — up to one plate
   *  higher. Height is a printing figure (bed clearance, the Print tab), so it reports the true model height. */
  const totalHeightMM = form === 'smooth' ? baseMM + ((g.hMax - g.hMin) / stepM) * plateMM : baseMM + (g.plateauCount - 1) * plateMM
  return { totalHeightMM, volumeCM3, weightG: volumeCM3 * PLA_G_PER_CM3 }
}
```

`src/worker/handle.ts` — import `generate` instead of `columns`:

```ts
import { buildRelief, generate, prepare } from '../core/relief'
```

and line 34 becomes:

```ts
          entries.push({ name: `${name}.stl`, data: toStl(generate(tile, req.params), name) })
```

`e2e/helpers/expected.ts` — import `generate` instead of `columns` (`import { generate, prepare } from '../../src/core/relief'`) and line 74 becomes:

```ts
      entries.push({ name: `${suffix ? `${name}-${suffix}` : name}.stl`, triangles: generate(tile, params).indices.length / 3 })
```

- [ ] **Step 5: Run the whole suite, typecheck, lint, coverage**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm lint && pnpm vitest run --coverage`
Expected: all PASS; both branches of `generate` and of the Height rule covered.

- [ ] **Step 6: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/core/relief.ts src/core/relief.test.ts src/core/derive.ts src/core/derive.test.ts src/worker/handle.ts src/worker/handle.test.ts e2e/helpers/expected.ts && git commit -m "feat(core): form selects the generator for the build, every export tile, and the true height"
```

---

## Task 6 — Fidelity: RMSE, max and bias against the raw raster

**Files:**
- Create: `src/core/fidelity.ts`, `src/core/fidelity.test.ts`
- Modify: `src/core/relief.ts` (`build`, `buildRelief`), `src/worker/handle.ts:10,22`, `src/store/terrain.ts:28-31,80-87,167`
- Test: `src/core/fidelity.test.ts`, `src/worker/handle.test.ts`

**Interfaces:**
- Consumes: `Prepared` (with `corners`), `Raster`, `ReliefParams` from `src/core/types.ts`; `prepare`, `generate` from `src/core/relief.ts` (Task 5).
- Produces, in `src/core/fidelity.ts`: `export type Fidelity = { rmseM: number; maxM: number; biasM: number }`; `export function fidelity(raw: Raster, prep: Prepared, p: ReliefParams): Fidelity`; `export function formatFidelity(f: Fidelity): string` → `"12.4 m RMSE · 48 m max · -6.1 m bias"` (RMSE and bias 1 decimal, max 0 decimals, ASCII minus, `·` U+00B7, a value that rounds to zero prints without a sign). In `src/core/relief.ts`: `export type Built = { geometry: ReliefGeometry; fidelity: Fidelity }`, `export function build(input: Raster, p: ReliefParams): Built`; `buildRelief` = `build(...).geometry`. In `src/worker/handle.ts`: `BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry; fidelity: Fidelity }`. In `src/store/terrain.ts`: `fidelity: Fidelity | null`, set beside `geometry`.

Definition (design § Fidelity): `err(i, j) = modelHeightM(i, j) − rawM(i, j)`, both in metres of terrain. `raw` is the raster as it enters `prepare` — resampled and rotated, before blur and quantise (the surface the ghost draws). Terraced model height `hMin + plateau·stepM`; smooth, the mean of the cell's four corners from `prep.corners`. `rmseM = sqrt(Σerr²/n)`, `maxM = max|err|`, `biasM = Σerr/n`.

- [ ] **Step 1: Write the failing fidelity tests**

`src/core/fidelity.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { fidelity, formatFidelity } from './fidelity'
import { prepare } from './relief'
import type { Raster, ReliefParams } from './types'

const raster = (w: number, h: number, f: (x: number, y: number) => number): Raster => {
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = f(x, y)
  return { data, width: w, height: h }
}
const P: ReliefParams = { stepM: 10, plateMM: 5, baseMM: 3, cellMM: 1, smoothSigma: 0, form: 'terraced' }
const S: ReliefParams = { ...P, form: 'smooth' }
const at = (raw: Raster, p: ReliefParams) => fidelity(raw, prepare(raw, p), p)

describe('fidelity', () => {
  /** 0 3 12 27 under a 10 m step: terraced model 0 0 10 20, err 0 −3 −2 −7. */
  const four = raster(4, 1, (x) => [0, 3, 12, 27][x]!)

  it('[design § Fidelity] terraced: err = hMin + plateau·step − raw, RMSE, max and bias hand-computed', () => {
    const f = at(four, P)
    expect(f.biasM).toBeCloseTo(-3, 9)                    // (0 − 3 − 2 − 7) / 4
    expect(f.maxM).toBe(7)
    expect(f.rmseM).toBeCloseTo(Math.sqrt(62 / 4), 9)      // (0 + 9 + 4 + 49) / 4
  })
  it('[design § Fidelity] smooth: the model is the mean of the four corners; in 1-D without blur the sum is conserved, so bias is 0', () => {
    // corners 0 1.5 7.5 19.5 27 → cell means 0.75 4.5 13.5 23.25 → err 0.75 1.5 1.5 −3.75
    const f = at(four, S)
    expect(f.biasM).toBeCloseTo(0, 9)
    expect(f.maxM).toBeCloseTo(3.75, 9)
    expect(f.rmseM).toBeCloseTo(Math.sqrt(19.125 / 4), 9)   // (0.5625 + 2.25 + 2.25 + 14.0625) / 4
  })
  it('[design § Fidelity] a fine linear ramp under a 10 m step lands near stepM/√3 RMSE with bias near −stepM/2', () => {
    // 1000 cells, 0 … 99.9 m: remainders 0 … 9.9 each ten times → mean 4.95, mean square 32.835
    const f = at(raster(1000, 1, (x) => x / 10), P)
    expect(f.biasM).toBeCloseTo(-4.95, 2)
    expect(f.rmseM).toBeCloseTo(Math.sqrt(32.835), 2)
    expect(f.maxM).toBeCloseTo(9.9, 2)
    // The continuous limits: 10/√3 = 5.774 and −5. The discrete ramp sits within 1 % of them.
    expect(Math.abs(f.rmseM - 10 / Math.sqrt(3))).toBeLessThan(0.05)
    expect(Math.abs(f.biasM - -5)).toBeLessThan(0.06)
  })
  it('a flat region has no error in either form, blurred or not — to float32 blur precision', () => {
    const flat = raster(3, 3, () => 42)
    for (const p of [P, S, { ...P, smoothSigma: 1.5 }, { ...S, smoothSigma: 1.5 }]) {
      const f = at(flat, p)
      expect(f.rmseM).toBeCloseTo(0, 4)
      expect(f.maxM).toBeCloseTo(0, 4)
      expect(f.biasM).toBeCloseTo(0, 4)
    }
  })
  it('a single cell is exact in both forms', () => {
    expect(at(raster(1, 1, () => 50), P)).toEqual({ rmseM: 0, maxM: 0, biasM: 0 })
    expect(at(raster(1, 1, () => 50), S)).toEqual({ rmseM: 0, maxM: 0, biasM: 0 })
  })
  it('rejects an empty raster instead of returning NaN', () => {
    const empty = raster(0, 0, () => 0)
    const prep = { raster: empty, corners: new Float32Array(1), plateaus: new Uint16Array(0), hMin: 0, hMax: 0, plateauCount: 1 }
    expect(() => fidelity(empty, prep, P)).toThrow(/empty raster/i)
  })
})

describe('formatFidelity', () => {
  it('[design § Fidelity] prints RMSE and bias to a tenth, max to a metre', () => {
    expect(formatFidelity({ rmseM: 12.44, maxM: 48.4, biasM: -6.06 })).toBe('12.4 m RMSE · 48 m max · -6.1 m bias')
  })
  it('a value that rounds to zero prints without a minus sign', () => {
    expect(formatFidelity({ rmseM: 0.04, maxM: 0.4, biasM: -0.04 })).toBe('0.0 m RMSE · 0 m max · 0.0 m bias')
  })
})
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm vitest run src/core/fidelity.test.ts`
Expected: FAIL — `Cannot find module './fidelity'`.

- [ ] **Step 3: Implement `fidelity` and `formatFidelity`**

`src/core/fidelity.ts`:

```ts
import type { Prepared, Raster, ReliefParams } from './types'

/** Design § Fidelity: model minus terrain per cell, in metres of terrain — the unit in which "how correct" means something. */
export type Fidelity = { rmseM: number; maxM: number; biasM: number }

/**
 * err(i, j) = modelHeightM(i, j) − rawM(i, j), one pass over the raster. `raw` is the raster as it entered `prepare`:
 * resampled and rotated, before the blur and before the quantise — the same surface the ghost draws, so the number
 * and the picture describe one thing. Terraced model height is `hMin + plateau·stepM`; smooth, the mean of the
 * cell's four corner heights (`prep.corners`, the smoothed field). RMSE is the typical error, max the single cliff
 * RMSE averages away, bias the systematic offset: `quantise` floors, so a terraced model sits below the terrain by
 * about stepM/2 and RMSE alone would read that as noise.
 */
export function fidelity(raw: Raster, prep: Prepared, p: ReliefParams): Fidelity {
  const { width: w, height: h } = raw
  const n = w * h
  if (n === 0) throw new Error(`fidelity: empty raster (${w}×${h})`)
  const { plateaus, corners, hMin } = prep
  const cw = w + 1
  let sum = 0, sumSq = 0, max = 0
  for (let i = 0; i < h; i++) {
    for (let j = 0; j < w; j++) {
      const k = i * w + j
      const model = p.form === 'smooth'
        ? (corners[i * cw + j]! + corners[i * cw + j + 1]! + corners[(i + 1) * cw + j]! + corners[(i + 1) * cw + j + 1]!) / 4
        : hMin + plateaus[k]! * p.stepM
      const err = model - raw.data[k]!
      sum += err
      sumSq += err * err
      if (Math.abs(err) > max) max = Math.abs(err)
    }
  }
  return { rmseM: Math.sqrt(sumSq / n), maxM: max, biasM: sum / n }
}

/** `toFixed` keeps the sign of a negative value that rounds to zero ("-0.0"); the row should not. */
const fix = (v: number, decimals: number): string => {
  const rounded = Number(v.toFixed(decimals))
  return (rounded === 0 ? 0 : rounded).toFixed(decimals)
}

/** The Relief tab's row (design § Fidelity): `12.4 m RMSE · 48 m max · -6.1 m bias`. */
export function formatFidelity(f: Fidelity): string {
  return `${fix(f.rmseM, 1)} m RMSE · ${fix(f.maxM, 0)} m max · ${fix(f.biasM, 1)} m bias`
}
```

- [ ] **Step 4: Run the fidelity tests**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/core/fidelity.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing worker test for the `built` reply**

In `src/worker/handle.test.ts`, the first test (`builds geometry with contours and echoes the request id`) gains, after `expect(res.geometry.plateauCount).toBe(4)`:

```ts
    // 0 10 20 30 under a 10 m step lands every cell exactly on its level: the fidelity is identically zero.
    expect(res.fidelity).toEqual({ rmseM: 0, maxM: 0, biasM: 0 })
```

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/worker/handle.test.ts`
Expected: FAIL — `res.fidelity` is `undefined`.

- [ ] **Step 6: Ship the fidelity with the build**

`src/core/relief.ts` — add `import { fidelity, type Fidelity } from './fidelity'` and replace `buildRelief`:

```ts
export type Built = { geometry: ReliefGeometry; fidelity: Fidelity }

/** One `prepare` for everything a build reply carries: the form's geometry, the contours and the fidelity readout (design § Fidelity: one extra pass, in the worker). */
export function build(input: Raster, p: ReliefParams): Built {
  const prep = prepare(input, p)
  return { geometry: { ...generate(prep, p), contours: contourSegments(prep, p) }, fidelity: fidelity(input, prep, p) }
}

export function buildRelief(input: Raster, p: ReliefParams): ReliefGeometry {
  return build(input, p).geometry
}
```

`src/worker/handle.ts`:

```ts
import type { Fidelity } from '../core/fidelity'
import { build, generate, prepare } from '../core/relief'
```

```ts
export type BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry; fidelity: Fidelity }
```

```ts
    case 'build':
      return { type: 'built', id: req.id, ...build(req.raster, req.params) }
```

`src/store/terrain.ts`:

```ts
import type { Fidelity } from '../core/fidelity'
```

In `TerrainStore`, after `geometry: ReliefGeometry | null`:

```ts
  /** Design § Fidelity: shipped beside the geometry, one pass in the worker. `null` until the first build lands. */
  fidelity: Fidelity | null
```

In the store initialiser, after `geometry: null,`: `fidelity: null,`. In `rebuild`, the `.then` becomes:

```ts
      .then((res) => { if (res.type === 'built') set({ geometry: res.geometry, fidelity: res.fidelity, buildError: null }) })
```

- [ ] **Step 7: Run everything**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm lint && pnpm vitest run --coverage`
Expected: all PASS; `src/core/fidelity.ts` at 100% (both form branches, the empty throw, both `fix` branches).

- [ ] **Step 8: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/core/fidelity.ts src/core/fidelity.test.ts src/core/relief.ts src/worker/handle.ts src/worker/handle.test.ts src/store/terrain.ts && git commit -m "feat(core): fidelity readout — RMSE, max and bias against the raw raster"
```

---

## Task 7 — Ghost, core and worker: `buildGhost` and the `ghost` message

**Files:**
- Modify: `src/core/relief.ts` (`buildGhost`), `src/worker/handle.ts` (request/response types, `handle`, `transferables`)
- Test: `src/core/relief.test.ts`, `src/worker/handle.test.ts`

**Interfaces:**
- Consumes: `surface`, `cornerHeights` from `src/core/surface.ts` (Tasks 1, 3); `prepare` from `src/core/relief.ts`; `Fidelity` from `src/core/fidelity.ts` (Task 6).
- Produces: `export function buildGhost(input: Raster, p: ReliefParams): ColumnGeometry` in `src/core/relief.ts`; worker `GhostRequest = { type: 'ghost'; id: number; raster: Raster; params: ReliefParams }` → `GhostResponse = { type: 'ghosted'; id: number; geometry: ColumnGeometry }`, three transferables. Task 8 consumes both.

Design § Ghost: `surface()` fed the **raw** raster (before `gaussianBlur`), using the **model's** height mapping and `hMin` (from `prepare` of the blurred field) so the two overlay exactly. View-only, never exported, independent of `form`.

- [ ] **Step 1: Write the failing core and worker tests**

Append to `src/core/relief.test.ts` (add `buildGhost` to the existing `./relief` import; `surface` is already imported from `./surface` since Task 5 — do not add a second import line; `isClosed`, `triangleCount` are already there):

```ts
describe('[design § Ghost] buildGhost', () => {
  it('is the raw raster on the model’s mapping: the blurred field’s hMin, the raw heights', () => {
    const raw = raster(3, 1, (x) => 10 * x)
    const p: ReliefParams = { ...P, smoothSigma: 1, form: 'smooth' }
    const prep = prepare(raw, p)
    const ghost = buildGhost(raw, p)
    expect(prep.hMin).toBeGreaterThan(0)          // the blur lifts the west end: raw 0 → about 3.58 m
    expect(ghost.hMin).toBe(prep.hMin)
    expect(ghost.plateauCount).toBe(prep.plateauCount)
    // NW corner of cell 0: raw 0 m on the model's mapping sits below the base plane by (hMin / stepM) · plateMM.
    expect(ghost.positions[1]).toBeCloseTo(P.baseMM - (prep.hMin / P.stepM) * P.plateMM, 5)
    // …which is not where the model's own (blurred) surface puts it: there the west end is the minimum, y = base.
    expect(surface(prep, p).positions[1]).toBeCloseTo(P.baseMM, 5)
    expect(isClosed(ghost.positions, ghost.indices)).toBe(true)
    expect(triangleCount(ghost)).toBe(2 * (3 + 3 * 4))
  })
  it('is independent of form: without blur it is the smooth surface of the same raster under either form, buffer for buffer', () => {
    const raw = raster(2, 2, (x, y) => 10 * (x + y))
    const terraced = buildGhost(raw, P)
    const smooth = buildGhost(raw, { ...P, form: 'smooth' })
    expect(Array.from(terraced.positions)).toEqual(Array.from(surface(prepare(raw, P), P).positions))
    expect(Array.from(smooth.positions)).toEqual(Array.from(terraced.positions))
  })
})
```

Append to `src/worker/handle.test.ts`:

```ts
  it('[design § Ghost] a ghost request returns a ghosted surface with three transferable buffers, and a build after it still returns in order', () => {
    const g = handle({ type: 'ghost', id: 11, raster, params })
    expect(g.type).toBe('ghosted')
    if (g.type !== 'ghosted') return
    expect(g.id).toBe(11)
    expect(g.geometry.indices.length / 3).toBe(2 * (2 * 2 + 3 * (2 + 2)))
    expect(g.geometry.hMin).toBe(0)
    const t = transferables(g)
    expect(t).toHaveLength(3)
    expect(t[0]).toBe(g.geometry.positions.buffer)
    expect(t[1]).toBe(g.geometry.indices.buffer)
    expect(t[2]).toBe(g.geometry.uvs.buffer)
    const b = handle({ type: 'build', id: 12, raster, params })
    expect([g.id, b.id]).toEqual([11, 12])
  })
```

Run: `pnpm vitest run src/core/relief.test.ts src/worker/handle.test.ts`
Expected: FAIL — `buildGhost` is not exported; `'ghost'` is not a `WorkerRequest`.

- [ ] **Step 2: Implement `buildGhost` and the worker message**

`src/core/relief.ts` — the `./surface` import becomes `import { cornerHeights, surface } from './surface'`; append:

```ts
/**
 * Design § Ghost: the raw raster — before the blur — on the model's height mapping and the model's hMin, so the
 * ghost overlays the relief exactly and shows the total loss, blur and terracing together. `prepare` is run for
 * its hMin and plateau count only; the field it smooths is discarded and the surface reads the raw corners.
 * `p.form` is never read: the ghost is the same under either form.
 * ponytail: two corner tables per ghost — prepare's, discarded, then the raw one — about 3 ms at 594², once per
 * toggle or mapping change. Split `prepare` into blur/quantise if that ever shows in `pnpm bench`.
 */
export function buildGhost(input: Raster, p: ReliefParams): ColumnGeometry {
  const { hMin, hMax, plateauCount } = prepare(input, p)
  return surface({ raster: input, corners: cornerHeights(input), hMin, hMax, plateauCount }, p)
}
```

`src/worker/handle.ts`:

```ts
import { build, buildGhost, generate, prepare } from '../core/relief'
import type { ColumnGeometry, Raster, ReliefGeometry, ReliefParams } from '../core/types'
```

```ts
export type BuildRequest = { type: 'build'; id: number; raster: Raster; params: ReliefParams }
/** Design § Ghost: the raw raster on the model's mapping. Its own message so a view toggle never rebuilds the relief (§5 UC7). */
export type GhostRequest = { type: 'ghost'; id: number; raster: Raster; params: ReliefParams }
export type ExportRequest = { type: 'export'; id: number; raster: Raster; params: ReliefParams; name: string; plan: TilePlan }
export type WorkerRequest = BuildRequest | GhostRequest | ExportRequest
export type BuildResponse = { type: 'built'; id: number; geometry: ReliefGeometry; fidelity: Fidelity }
export type GhostResponse = { type: 'ghosted'; id: number; geometry: ColumnGeometry }
```

`WorkerResponse = BuildResponse | GhostResponse | ExportResponse`. In `handle`, add a case before `'export'`:

```ts
    case 'ghost':
      return { type: 'ghosted', id: req.id, geometry: buildGhost(req.raster, req.params) }
```

In `transferables`, add before the final `return [res.file]`:

```ts
  if (res.type === 'ghosted') {
    const g = res.geometry
    return [g.positions.buffer, g.indices.buffer, g.uvs.buffer] as ArrayBuffer[]
  }
```

- [ ] **Step 3: Run everything**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm lint && pnpm vitest run --coverage`
Expected: all PASS; `buildGhost` and the `ghost` / `ghosted` branches covered. `src/store/worker-client.test.ts`'s `StubWorker` and `src/worker/relief.worker.test.ts` compile unchanged (`WorkerRequest` grew a variant; nothing there narrows on it).

- [ ] **Step 4: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/core/relief.ts src/core/relief.test.ts src/worker/handle.ts src/worker/handle.test.ts && git commit -m "feat(core): buildGhost and the ghost worker message"
```

---

## Task 8 — Ghost, store and scene: `rebuildGhost`, `<Ghost />`, the App effect

**Files:**
- Create: `src/scene/Ghost.tsx`
- Modify: `src/store/terrain.ts` (`ghost`, `rebuildGhost`), `src/App.tsx:19-38,68-73`
- Test: `src/store/terrain.test.ts`

**Interfaces:**
- Consumes: the `ghost` / `ghosted` worker message (Task 7); `view.ghost` from `src/store/settings.ts` (Task 4); `ask` from `src/store/worker-client.ts`; `handle` from `src/worker/handle.ts` (in the test's stand-in only).
- Produces: store `ghost: ColumnGeometry | null` and `rebuildGhost: () => void` whose cache key **excludes `form`** (controller ruling: the ghost's mapping `baseMM + (elev − hMin)/stepM × plateMM` and `hMin` have no `form` term, so a form switch must not re-ask); `<Ghost />` in the scene; the App effect. Task 10's E2E drives these through the `ghost` switch.

Toggling the ghost never rebuilds the relief: the ghost has its own message, its own store slot and its own effect, and is cleared when off.

- [ ] **Step 1: Write the failing store tests**

**Use the `InlineWorker` below unless `src/store/terrain.test.ts` already has a class that runs `handle()` and replies.** Do not reuse `src/store/worker-client.test.ts`'s `StubWorker`: it records and never replies, so every `await settle()` below would hang. At `3fdfc2d` `terrain.test.ts` has no stand-in at all. Add to `src/store/terrain.test.ts`:

```ts
import { afterEach, vi } from 'vitest'
import { handle, type WorkerRequest } from '../worker/handle'

/** The one browser global `worker-client.ts` needs and node lacks. It runs the real `handle()` and replies on a
 *  microtask, the way a worker replies asynchronously — a platform seam, not a double: nothing is asserted on it
 *  except which request types the store chose to post. `handle()` runs synchronously inside `postMessage`, i.e.
 *  inside `ask`'s Promise executor, so a throwing build rejects the ask — the same path `breakNextBuild` drives in E2E. */
const posted: WorkerRequest['type'][] = []
class InlineWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e: { message: string }) => void) | null = null
  onmessageerror: (() => void) | null = null
  postMessage(msg: WorkerRequest) {
    posted.push(msg.type)
    const res = handle(msg)
    queueMicrotask(() => this.onmessage?.({ data: res }))
  }
}
const settle = () => new Promise((r) => setTimeout(r, 0))
```

and the cases:

```ts
describe('useTerrain.rebuildGhost', () => {
  const rasterReady = { data: new Float32Array([0, 10, 20, 30]), width: 2, height: 2 }
  const ready = (raster: { data: Float32Array; width: number; height: number }) =>
    ({ status: 'ready', mosaic: gradientMosaic(), raster, hMin: 0, hMax: 30, tileCount: 0, bytes: 0, missing: 0, partial: false }) as const
  beforeEach(() => {
    vi.stubGlobal('Worker', InlineWorker)
    posted.length = 0
    useSettings.setState(parseSettings(''))
    useTerrain.setState({ terrain: ready(rasterReady), ghost: null, geometry: null, fidelity: null, buildError: null })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('[§5 UC7] does nothing while the terrain is not ready', async () => {
    useTerrain.setState({ terrain: { status: 'idle' } })
    useSettings.getState().set({ view: { ghost: true } })
    useTerrain.getState().rebuildGhost()
    await settle()
    expect(useTerrain.getState().ghost).toBeNull()
    expect(posted).toEqual([])
  })

  it('[design § Ghost] asks once per raster and height mapping while on, never on a form switch, clears when off, and never posts a build', async () => {
    useTerrain.getState().rebuildGhost()                // off by default: nothing to do
    await settle()
    expect(useTerrain.getState().ghost).toBeNull()
    expect(posted).toEqual([])

    useSettings.getState().set({ view: { ghost: true } })
    useTerrain.getState().rebuildGhost()
    await settle()
    const ghost = useTerrain.getState().ghost
    expect(ghost).not.toBeNull()
    expect(ghost!.indices.length / 3).toBe(2 * (2 * 2 + 3 * (2 + 2)))   // the smooth surface of a 2×2 raster
    expect(ghost!.plateauCount).toBe(4)
    expect(posted).toEqual(['ghost'])

    useTerrain.getState().rebuildGhost()                // same raster, same mapping: the guard holds
    await settle()
    expect(posted).toEqual(['ghost'])

    useSettings.getState().set({ relief: { form: 'smooth' } })
    useTerrain.getState().rebuildGhost()                // a form switch changes nothing the ghost reads: not asked
    await settle()
    expect(useTerrain.getState().ghost).toBe(ghost)
    expect(posted).toEqual(['ghost'])

    useSettings.getState().set({ relief: { stepM: 20 } })
    useTerrain.getState().rebuildGhost()                // a mapping change: asked again
    await settle()
    expect(useTerrain.getState().ghost!.plateauCount).toBe(2)
    expect(posted).toEqual(['ghost', 'ghost'])

    useSettings.getState().set({ view: { ghost: false } })
    useTerrain.getState().rebuildGhost()
    await settle()
    expect(useTerrain.getState().ghost).toBeNull()
    expect(posted).toEqual(['ghost', 'ghost'])

    useSettings.getState().set({ view: { ghost: true } })
    useTerrain.getState().rebuildGhost()                // off → on: the guard was reset, asked again
    await settle()
    expect(useTerrain.getState().ghost).not.toBeNull()
    expect(posted).toEqual(['ghost', 'ghost', 'ghost'])
    expect(useTerrain.getState().building).toBe(false)  // the ghost is not a build
  })

  it('[design § Ghost] a worker failure clears the ghost, reports it as the build error, and lets the next call retry', async () => {
    // An empty raster makes `quantise` throw inside `handle()`, which InlineWorker runs inside `ask`'s executor: the ask rejects.
    useTerrain.setState({ terrain: ready({ data: new Float32Array(0), width: 0, height: 0 }) })
    useSettings.getState().set({ view: { ghost: true } })
    useTerrain.getState().rebuildGhost()
    await settle()
    expect(useTerrain.getState().ghost).toBeNull()
    expect(useTerrain.getState().buildError).toMatch(/empty raster/)
    expect(posted).toEqual(['ghost'])
    useTerrain.getState().rebuildGhost()                // the guard was cleared on failure: asked again, not swallowed
    await settle()
    expect(posted).toEqual(['ghost', 'ghost'])
  })
})
```

(`gradientMosaic`, `useSettings`, `useTerrain`, `parseSettings`, `beforeEach`, `describe`, `expect`, `it` are already in that file.)

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/store/terrain.test.ts`
Expected: FAIL — `rebuildGhost` is not a function.

- [ ] **Step 2: Implement the store slot and `rebuildGhost`**

`src/store/terrain.ts`:

```ts
import type { ColumnGeometry, Mosaic, Raster, Region, ReliefGeometry, ReliefParams } from '../core/types'
```

In `TerrainStore`, after `fidelity`:

```ts
  /** Design § Ghost: the raw raster on the model's mapping, view-only. `null` whenever `view.ghost` is off. */
  ghost: ColumnGeometry | null
```

and after `rebuild: () => void`: `rebuildGhost: () => void`. Module-level, after `lastBuild`:

```ts
/** Same guard as `lastBuild`, for the ghost. Reset when the ghost is switched off, so on → off → on asks again. */
let lastGhost: { raster: Raster; key: string } | null = null

/** What the ghost actually reads: the height mapping and the blur that fixes hMin. `form` is deliberately absent —
 *  the ghost is the same under either form, and re-asking on a form switch would be a rebuild UC7 forbids. Any new
 *  mapping-relevant param must be listed here. */
const ghostKey = ({ stepM, plateMM, baseMM, cellMM, smoothSigma }: ReliefParams) => JSON.stringify({ stepM, plateMM, baseMM, cellMM, smoothSigma })
```

Initialiser: `ghost: null,` after `fidelity: null,`. After `rebuild`:

```ts
  /** §5 UC7: a view toggle never rebuilds the relief. The ghost is its own message and its own slot; off clears it. */
  rebuildGhost: () => {
    const t = get().terrain
    if (t.status !== 'ready') return
    if (!useSettings.getState().view.ghost) { lastGhost = null; set({ ghost: null }); return }
    const p = params()
    const key = ghostKey(p)
    if (lastGhost && lastGhost.raster === t.raster && lastGhost.key === key) return
    lastGhost = { raster: t.raster, key }
    void ask({ type: 'ghost', raster: t.raster, params: p })
      .then((res) => { if (res.type === 'ghosted') set({ ghost: res.geometry }) })
      /** The same worker and the same `prepare` as the build, so the build's error covers the cause; the guard is cleared so the next toggle retries. */
      .catch((err: unknown) => { lastGhost = null; set({ ghost: null, buildError: err instanceof Error ? err.message : String(err) }) })
  },
```

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm vitest run src/store/terrain.test.ts && pnpm typecheck`
Expected: PASS, the failure case included.

- [ ] **Step 3: The scene component and the App effect**

`src/scene/Ghost.tsx`:

```tsx
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useTerrain } from '../store/terrain'

/** The raw terrain over the relief (design § Ghost): translucent, `depthWrite` off — the `TileCuts` pattern — so the
 *  model stays legible through it. Present only while `view.ghost` is on: the store clears the slot when it is off.
 *  Flat-shaded like the relief so the two surfaces read the same way; no UVs, nothing is mapped onto it. */
export function Ghost() {
  const ghost = useTerrain((s) => s.ghost)
  const geo = useMemo(() => {
    if (!ghost) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(ghost.positions, 3))
    g.setIndex(new THREE.BufferAttribute(ghost.indices, 1))
    g.computeBoundingBox()
    return g
  }, [ghost])
  /** R3F disposes what it made; this geometry was made behind its back, so each rebuild would leak a buffer set. */
  useEffect(() => () => geo?.dispose(), [geo])
  if (!geo) return null
  /** Same footprint and the same centring as `Relief.tsx`, so the two overlay exactly. */
  const size = geo.boundingBox!.max.x
  return (
    <mesh geometry={geo} position={[-size / 2, 0, -size / 2]}>
      <meshStandardMaterial color="#4a7c59" transparent opacity={0.35} depthWrite={false} flatShading roughness={0.9} />
    </mesh>
  )
}
```

Confirm `meshStandardMaterial`'s `transparent` / `opacity` / `depthWrite` / `flatShading` props against Context7 (three r182) before committing — quote the sentence in the commit body.

`src/App.tsx`:

```ts
import { Ghost } from './scene/Ghost'
```

```ts
  const ghostOn = useSettings((s) => s.view.ghost)
  const rebuildGhost = useTerrain((s) => s.rebuildGhost)
```

After the `rebuild` effect (line 38):

```ts
  /** Design § Ghost: same inputs as the relief plus the toggle; never `rebuild` — the ghost has its own message, and its
   *  own key ignores `form`, so a form switch re-runs this effect and asks nothing (§5 UC7). */
  useEffect(() => { rebuildGhost() }, [rebuildGhost, raster, relief, cellMM, ghostOn])
```

Inside `<DragGroup>`, after `<Contours />`: `<Ghost />`.

- [ ] **Step 4: Run everything**

Run: `cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm lint && pnpm vitest run --coverage && pnpm build`
Expected: all PASS; `test/architecture.test.ts` still green (`scene → store`; the test file's `store → worker` import is a test file, which the architecture walk skips). Coverage: every `rebuildGhost` path — idle, off, on, guard hold, form switch, mapping change, off → on, and the `.catch` through the empty-raster case — is driven above; nothing in this task is left uncovered for the report.

- [ ] **Step 5: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/store/terrain.ts src/store/terrain.test.ts src/scene/Ghost.tsx src/App.tsx && git commit -m "feat: terrain ghost in the store and the scene — raw raster on the model's mapping, translucent"
```

---

## Task 9 — Relief tab: Form, Detail, derived rows, Ghost toggle

**Files:**
- Modify: `src/ui/tabs/ReliefTab.tsx` (whole file), `e2e/settings.spec.ts` (line 26, and the smoothing spec from `feat/test-gates` **if it exists**, updated in place), `src/core/relief.test.ts`, `src/store/url.test.ts`
- Test: `src/core/relief.test.ts`, `src/store/url.test.ts`, `e2e/settings.spec.ts` (run), one screenshot look (Step 5)

**Interfaces:**
- Consumes: `relief.form`, `view.ghost` (Task 4); `fidelity` from `useTerrain` (Task 6); `formatFidelity` from `src/core/fidelity.ts` (Task 6); `deriveFromGeometry` (Task 5); `Segmented`, `Stepper`, `Toggle`, `Field`, `Derived`, `Note`, `Section` from `src/ui/kit/`.
- Produces the controls the E2E in Task 10 drives: radiogroup `aria-label="form"` with radios `Terraced` and `Smooth`; stepper input `#detail` (`0`–`10`, step `0.5`, 1 decimal, suffix `cells`); switch `aria-label="ghost"`; derived rows labelled `Vertical`, `Height` (the true model height in both forms, Task 5), `Exaggeration`, `Plateaus` (terraced only, value = the count alone), `Fidelity` (value = `formatFidelity`).

Layout (design § UI as ruled), one `Shape` section then `View`:

```
Form          [Terraced] [ Smooth ]
Step          10 m
Plate height  5.0 mm
Base          3.0 mm
Detail        1.5 cells          ← was Smoothing / Sigma: one stepper, 0 = off (§4.1)
Vertical      5.0 mm per 10 m    ← derived, always
Height        88.0 mm            ← derived, always; smooth = base + (hMax − hMin)/step · plate
Exaggeration  13.5×
Plateaus      18                 ← derived, terraced only
Fidelity      12.4 m RMSE · 48 m max · -6.1 m bias
```

`Base` and `Exaggeration` are kept (spec §4.1 and §6 require them; the design block was illustrative). The `Smoothing` toggle is folded into the `Detail` stepper because the design shows one row and §4.1 already defines `0` as off — and **`Detail = 0` must be exactly the old toggle-off path**, pinned by the unit test in Step 1 (same buffers, not merely similar).

- [ ] **Step 1: Pin that Detail 0 is smoothing off, buffer for buffer**

Append to `src/core/relief.test.ts` (extend the existing `./surface` import line — it already has `surface` since Task 5 — with `cornerHeights`; `quantise`, `columns`, `prepare`, `buildRelief` are already imported):

```ts
describe('[design § Decisions 3] Detail 0 is smoothing off', () => {
  it('skips the blur stage and builds exactly what quantising the raw raster builds — the old toggle-off path, buffer for buffer', () => {
    const spike = raster(11, 11, (x, y) => (x === 5 && y === 5 ? 200 : 0))
    const off: ReliefParams = { ...P, smoothSigma: 0 }
    expect(prepare(spike, off).raster).toBe(spike)   // the same object: no blur ran, not even a σ = 0 copy
    const built = buildRelief(spike, off)
    // A Prepared assembled by hand with no blur call at all — what "off" must mean whatever control writes the 0.
    const direct = columns({ raster: spike, corners: cornerHeights(spike), ...quantise(spike, off.stepM) }, off)
    expect(Array.from(built.positions)).toEqual(Array.from(direct.positions))
    expect(Array.from(built.indices)).toEqual(Array.from(direct.indices))
    expect(Array.from(built.uvs)).toEqual(Array.from(direct.uvs))
    expect(built.plateauCount).toBe(21)
    expect(buildRelief(spike, { ...off, smoothSigma: 0.5 }).plateauCount).toBeLessThan(21)   // the first notch above 0 does blur
  })
})
```

Append to `src/store/url.test.ts` (imports `LIMITS` from `../core/settings`):

```ts
describe('[design § Decisions 3] Detail 0 is smoothing off', () => {
  it('the stepper’s floor is 0, and smooth=0 round-trips as 0 — the value the old toggle wrote', () => {
    expect(LIMITS.smoothSigma[0]).toBe(0)
    expect(parseSettings('?smooth=0').relief.smoothSigma).toBe(0)
    expect(serializeSettings(parseSettings('?smooth=0'))).toContain('&smooth=0&form=terraced')
  })
})
```

Run: `pnpm vitest run src/core/relief.test.ts src/store/url.test.ts`
Expected: PASS — these pin existing behaviour before the control that relies on it changes. (If either fails, stop: the equivalence the ruling requires does not hold today and the controller must hear it before the toggle goes.)

- [ ] **Step 2: Write the new tab**

Replace `src/ui/tabs/ReliefTab.tsx` with:

```tsx
import { derive, deriveFromGeometry } from '../../core/derive'
import { formatFidelity } from '../../core/fidelity'
import { LIMITS } from '../../core/settings'
import { useSettings, useSettingsValue } from '../../store/settings'
import { useTerrain } from '../../store/terrain'
import { Derived, Field, Note, Section } from '../kit/Field'
import { Segmented } from '../kit/Segmented'
import { Stepper } from '../kit/Stepper'
import { Toggle } from '../kit/Toggle'
import { TEXTURES } from '../Toolbar'

/** Design § Decisions 3: exclusive, and a `relief` setting because it changes the STL. */
const FORMS = [{ value: 'terraced', label: 'Terraced' }, { value: 'smooth', label: 'Smooth' }] as const

export function ReliefTab() {
  const settings = useSettingsValue()
  const set = useSettings((s) => s.set)
  const geometry = useTerrain((s) => s.geometry)
  const fidelity = useTerrain((s) => s.fidelity)
  const textureStatus = useTerrain((s) => s.texture.status)
  const { relief, view } = settings
  const d = derive(settings)
  const g = geometry ? deriveFromGeometry(settings, geometry) : null
  return (
    <>
      <Section title="Shape">
        <Field label="Form">
          <Segmented ariaLabel="form" options={FORMS} value={relief.form} onChange={(form) => set({ relief: { form } })} />
        </Field>
        <Field label="Step" htmlFor="step">
          <Stepper id="step" value={relief.stepM} min={LIMITS.stepM[0]} max={LIMITS.stepM[1]} step={5} suffix="m" onChange={(stepM) => set({ relief: { stepM } })} />
        </Field>
        <Field label="Plate height" htmlFor="plate">
          <Stepper id="plate" value={relief.plateMM} min={LIMITS.plateMM[0]} max={LIMITS.plateMM[1]} step={0.5} decimals={1} suffix="mm" onChange={(plateMM) => set({ relief: { plateMM } })} />
        </Field>
        <Field label="Base" htmlFor="base">
          <Stepper id="base" value={relief.baseMM} min={LIMITS.baseMM[0]} max={LIMITS.baseMM[1]} step={0.5} decimals={1} suffix="mm" onChange={(baseMM) => set({ relief: { baseMM } })} />
        </Field>
        {/* Design § Decisions 3: the blur sigma, renamed so nothing else in the app is called smoothing. 0 is off (§4.1) —
            exactly the value the former toggle wrote, pinned in relief.test.ts. */}
        <Field label="Detail" htmlFor="detail">
          <Stepper id="detail" value={relief.smoothSigma} min={LIMITS.smoothSigma[0]} max={LIMITS.smoothSigma[1]} step={0.5} decimals={1} suffix="cells" onChange={(smoothSigma) => set({ relief: { smoothSigma } })} />
        </Field>
        <Derived label="Vertical" value={`${relief.plateMM.toFixed(1)} mm per ${relief.stepM} m`} />
        <Derived label="Height" value={g ? `${g.totalHeightMM.toFixed(1)} mm` : '—'} />
        <Derived label="Exaggeration" value={`${d.exaggeration.toFixed(1)}×`} />
        {/* `plateauCount` is populated in both forms — it counts the contour intervals — but the row is a terraced reading. */}
        {relief.form === 'terraced' && <Derived label="Plateaus" value={geometry ? String(geometry.plateauCount) : '—'} />}
        <Derived label="Fidelity" value={fidelity ? formatFidelity(fidelity) : '—'} />
      </Section>
      <Section title="View">
        <Field label="Texture">
          <Segmented ariaLabel="texture" options={TEXTURES} value={view.texture} onChange={(texture) => set({ view: { texture } })} />
        </Field>
        {/* Design § Error handling: `Map` selected but no map on the tops has two causes and the user can see
            neither — a fetch in flight (the tops are plain until it lands) and a mosaic that never arrived.
            Under `Plain` there is nothing to report: the store never fetches, so it sits `idle` by design. */}
        {view.texture === 'map' && textureStatus !== 'ready' && (
          /* Not `Note`: its `mt-2` would float the line between two bordered rows, where it reads as a
             caption for the next control. Padding below instead, so it hangs off the Texture row. */
          <p className="pb-2 text-[11px] leading-snug text-derived">
            {textureStatus === 'loading' ? 'Loading map…' : 'Map texture unavailable.'}
          </p>
        )}
        <Field label="Contour lines">
          <Toggle ariaLabel="contour lines" checked={view.contours} onChange={(contours) => set({ view: { contours } })} />
        </Field>
        {/* Design § Ghost: most useful in terraced mode, where it shows what a step discards. Roughly doubles viewport triangles while on. */}
        <Field label="Ghost">
          <Toggle ariaLabel="ghost" checked={view.ghost} onChange={(ghost) => set({ view: { ghost } })} />
        </Field>
        <Note>View settings do not affect the export.</Note>
      </Section>
    </>
  )
}
```

- [ ] **Step 3: Update `e2e/settings.spec.ts` — this task owns it**

Both edits in place; do not add a second spec file or a duplicate test:

1. Line 26 (UC6) — the Plateaus row no longer carries the height:

```ts
  // Anchored: an unanchored `9` also matches a "19" cell. The Height row carries the millimetres now.
  await expect(relief.panel.getByText(new RegExp(`^${after.plateauCount}$`))).toBeVisible()
```

2. The smoothing spec `feat/test-gates` Task 6 writes into this file (grep it for `'smoothing'` and `#sigma`) is against today's DOM. **If it exists**, update its selectors to the new control and keep **every pinned value** it asserts — the `smooth` URL value, the exact rebuild count, the exact derived readout: `getByRole('switch', { name: 'smoothing' }).click()` (turning off) → `await relief.setStepper('detail', 0)`; turning on / setting a sigma → `await relief.setStepper('detail', <the same value the spec used>)`; every `#sigma` → `#detail`. Its title and its `[§…]` citation stay. If it asserted `aria-checked` on the switch, replace that one line with `await expect(page.locator('#detail')).toHaveValue('0')` (or the set value) — the same fact, read from the control that now carries it. **If no such spec exists** (at `3fdfc2d` it does not — it lands with a `feat/test-gates` task still in flight), do nothing here and say so in your report; do not write one.

- [ ] **Step 4: Typecheck, lint, unit suite, build, run `settings.spec.ts`**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && pnpm typecheck && pnpm lint && pnpm vitest run && uptime && pnpm build && ( set -o noclobber; echo settings > /private/tmp/claude-501/pw-lock ) && pnpm exec playwright test --project=chromium --workers=1 --output=/private/tmp/claude-501/pw-out-settings e2e/settings.spec.ts; rm -f /private/tmp/claude-501/pw-lock
```

Expected: every spec in `settings.spec.ts` passes — the updated smoothing spec included if it exists, with its original pinned values.

- [ ] **Step 5: One look at contour lines over the smooth surface — a report, not a geometry change**

Contours interpolate between cell centres (`contours.ts`) while the surface interpolates corners, so the 0.1 mm `CONTOUR_LIFT_MM` no longer guarantees a line sits above the surface everywhere in smooth form; a line may dip under it locally. Display-only, and the design leaves contours unchanged in both forms — so look once and record what you see, nothing more. Playwright's own CLI browser, never the MCP one; the preview serves `dist`, so build first; the look fetches live Terrarium and OSM tiles, which is what `pnpm dev` does every day and is fine for a look (not for a test):

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && uptime && pnpm build && ( set -o noclobber; echo look > /private/tmp/claude-501/pw-lock ) && (pnpm preview:e2e > /dev/null 2>&1 &) ; sleep 3; pnpm exec playwright screenshot --browser chromium --viewport-size=1280,800 --wait-for-timeout=20000 "http://localhost:2101/?foot=100&form=smooth&contours=1&step=30" /private/tmp/claude-501/smooth-contours.png; pkill -f "vite preview --port 2101"; rm -f /private/tmp/claude-501/pw-lock
```

(If port 2101 is already served by another session, `preview:e2e` exits on `--strictPort` and the screenshot uses the running server; do not kill it then.) Open `/private/tmp/claude-501/smooth-contours.png` with Read and put one sentence in your report: whether the contour lines read as lines over the smooth surface, and if they sink under it in places. Either answer is acceptable; the point is that it is recorded, not fixed here.

- [ ] **Step 6: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add src/ui/tabs/ReliefTab.tsx e2e/settings.spec.ts src/core/relief.test.ts src/store/url.test.ts && git commit -m "feat(ui): Form control, Detail stepper, derived rows and Ghost toggle in the Relief tab"
```

---

## Task 10 — E2E: form switch, ghost toggle, smooth tiled export

**Files:**
- Create: `e2e/smooth.spec.ts`
- Modify: `e2e/helpers/expected.ts` (oracle fields), `e2e/helpers/hooks.ts` (probe `ghosts`)
- Test: `e2e/smooth.spec.ts`, then `e2e/export.spec.ts` and `e2e/load.spec.ts` as regressions

**Interfaces:**
- Consumes: `generate`, `prepare` from `src/core/relief.ts` (Task 5); `deriveFromGeometry` from `src/core/derive.ts` (Task 5); `fidelity`, `formatFidelity` from `src/core/fidelity.ts` (Task 6); the controls of Task 9 (`form` radiogroup, `ghost` switch, `Plateaus`/`Height`/`Fidelity` rows); the `ghost` worker message (Task 7) and store (Task 8); `isClosed`, `parseStl`, `signedVolume`, `volumeOffOrigin` from `test/stl-utils.ts`.
- Produces: `Expected` gains `heightMM: number` (the true height for the query's form, via `deriveFromGeometry`), `fidelity: string` (formatted exactly as the row) and `entries[].volumeMM3: number`; `Probe` gains `ghosts: number` counting `type: 'ghost'` worker messages.

Design § E2E: switching `Form` puts `form=smooth` in the URL, triggers exactly one rebuild, updates the derived rows, and the download yields one closed STL per tile. Toggling `ghost` changes the URL and causes **no** rebuild, no export and no new tile requests — UC7's contract — and (sharper) exactly one `ghost` message on, none off, and **none on a form switch while the ghost is on** (controller ruling on the ghost key).

- [ ] **Step 1: Extend the oracle and the probe**

`e2e/helpers/expected.ts`:

```ts
import { deriveFromGeometry } from '../../src/core/derive'
import { fidelity, formatFidelity } from '../../src/core/fidelity'
```

`Expected` type:

```ts
export type Expected = {
  z: number
  tiles: string[]
  hMin: number
  hMax: number
  plateauCount: number
  /** The Height row for the query's form: base + (plateauCount − 1) · plate terraced, base + (hMax − hMin) / step · plate smooth. */
  heightMM: number
  /** The Fidelity row, formatted exactly as the tab prints it. */
  fidelity: string
  gridN: number
  plan: TilePlan
  name: string
  filename: string
  entries: { name: string; triangles: number; volumeMM3: number }[]
}
```

In `expectedFor`, the tile loop body:

```ts
      const g = generate(tile, params)
      entries.push({ name: `${suffix ? `${name}-${suffix}` : name}.stl`, triangles: g.indices.length / 3, volumeMM3: g.volumeMM3 })
```

and the return gains:

```ts
    heightMM: deriveFromGeometry(s, { plateauCount: prep.plateauCount, volumeMM3: 0, hMin: prep.hMin, hMax: prep.hMax }).totalHeightMM,
    fidelity: formatFidelity(fidelity(raster, prep, params)),
```

`e2e/helpers/hooks.ts` — `Probe` gains `ghosts: number` after `exports`; the initial object gains `ghosts: 0`; in the `postMessage` hook, after the `export` line:

```ts
      if (m && m.type === 'ghost') probe.ghosts += 1
```

- [ ] **Step 2: Write the spec**

`e2e/smooth.spec.ts`:

```ts
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { isClosed, parseStl, signedVolume, volumeOffOrigin } from '../test/stl-utils'
import { expect, test } from './helpers/app'
import { expectedFor } from './helpers/expected'

/** A 100 mm footprint builds a 200² grid: these are wiring scenarios, and the smaller build keeps each inside the cap on software GL. */
const Q = '?foot=100'
const toBuffer = (u8: Uint8Array): ArrayBuffer => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer
const headerCount = (u8: Uint8Array) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(80, true)

test('[design § E2E] switching Form to Smooth writes form=smooth, builds exactly once and swaps the derived rows', async ({ relief, page }) => {
  await relief.open(Q)
  const terraced = expectedFor(Q)
  const smooth = expectedFor(`${Q}&form=smooth`)
  // Falsifiable: the forms must disagree where a row or a file can show it, or the swap below proves nothing.
  expect(smooth.fidelity).not.toBe(terraced.fidelity)
  expect(smooth.entries[0]!.triangles).not.toBe(terraced.entries[0]!.triangles)
  expect(smooth.plateauCount).toBe(terraced.plateauCount)
  const requests = relief.tiles.requests.length
  const { builds } = await relief.probe()

  await relief.tab('Relief')
  await expect(relief.panel.getByText(terraced.fidelity, { exact: true })).toBeVisible()
  await expect(relief.panel.getByText(`${terraced.heightMM.toFixed(1)} mm`, { exact: true })).toBeVisible()
  await expect(relief.panel.getByText(String(terraced.plateauCount), { exact: true })).toBeVisible()
  await page.getByRole('radiogroup', { name: 'form' }).getByRole('radio', { name: 'Smooth' }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('form'), { timeout: 2_000 }).toBe('smooth')
  await expect(relief.panel.getByText(smooth.fidelity, { exact: true })).toBeVisible()
  // The true smooth height (§4.2 v1.6): base + (hMax − hMin) / step · plate, from the same prepare the worker ran.
  await expect(relief.panel.getByText(`${smooth.heightMM.toFixed(1)} mm`, { exact: true })).toBeVisible()
  await expect(relief.panel.getByText('Plateaus', { exact: true })).toHaveCount(0)
  // The overlay still counts plateaus: `plateauCount` is populated in both forms.
  await expect(relief.overlay).toContainText(`${smooth.plateauCount} plateaus`)
  await page.waitForTimeout(500)
  expect((await relief.probe()).builds, 'one form switch, one build').toBe(builds + 1)
  expect(relief.tiles.requests.length, 'no refetch').toBe(requests)

  await page.getByRole('radiogroup', { name: 'form' }).getByRole('radio', { name: 'Terraced' }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('form'), { timeout: 2_000 }).toBe('terraced')
  await expect(relief.panel.getByText(terraced.fidelity, { exact: true })).toBeVisible()
  await expect(relief.panel.getByText('Plateaus', { exact: true })).toHaveCount(1)
  await page.waitForTimeout(500)
  expect((await relief.probe()).builds).toBe(builds + 2)
})

test('[design § Ghost][§5 UC7] the ghost toggle is display-only: one ghost message on, none on a form switch, none off; no build, no export, no tile request', async ({ relief, page }) => {
  await relief.open(Q)
  await expect(relief.overlay).not.toContainText('building…')
  const text = await relief.overlay.innerText()
  const requests = relief.tiles.requests.length
  const { builds, exports, ghosts } = await relief.probe()
  expect(ghosts, 'ghost is off by default: nothing was asked').toBe(0)

  await relief.tab('Relief')
  const ghost = page.getByRole('switch', { name: 'ghost' })
  await ghost.click()
  await expect(ghost).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => new URL(page.url()).searchParams.get('ghost'), { timeout: 2_000 }).toBe('1')
  await page.waitForTimeout(500)
  await expect(relief.overlay).not.toContainText('building…')
  const on = await relief.probe()
  expect(on.ghosts, 'toggling on asks the worker for the ghost once').toBe(1)
  expect(on.builds).toBe(builds)
  expect(on.exports).toBe(exports)
  expect(relief.tiles.requests.length).toBe(requests)
  expect(await relief.overlay.innerText()).toBe(text)

  // The ghost is form-independent: a form switch rebuilds the relief once and asks for no new ghost.
  await page.getByRole('radiogroup', { name: 'form' }).getByRole('radio', { name: 'Smooth' }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('form'), { timeout: 2_000 }).toBe('smooth')
  await page.waitForTimeout(500)
  const switched = await relief.probe()
  expect(switched.builds, 'the relief rebuilt once').toBe(builds + 1)
  expect(switched.ghosts, 'the ghost was not re-asked').toBe(1)

  await ghost.click()
  await expect(ghost).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => new URL(page.url()).searchParams.get('ghost'), { timeout: 2_000 }).toBe('0')
  await page.waitForTimeout(500)
  const off = await relief.probe()
  expect(off.ghosts, 'toggling off asks nothing').toBe(1)
  expect(off.builds).toBe(builds + 1)
  expect(off.exports).toBe(exports)
})

test('[design § Tiled export][§5 UC9] a smooth 2 × 2 plan downloads four closed STLs whose volumes agree with the oracle from both origins', async ({ relief, page }) => {
  test.setTimeout(180_000)
  const q = '?foot=100&tiles=2x2&form=smooth'
  await relief.open(q)
  const e = expectedFor(q)
  expect(e.entries.map((x) => x.name)).toEqual([`${e.name}-sw.stl`, `${e.name}-se.stl`, `${e.name}-nw.stl`, `${e.name}-ne.stl`])

  const button = relief.toolbar.getByRole('button', { name: 'Download ZIP · 4 tiles' })
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(download.suggestedFilename()).toBe(e.filename)
  await expect(button).toBeEnabled()

  const zip = unzipSync(new Uint8Array(readFileSync(await download.path())))
  expect(Object.keys(zip)).toEqual(e.entries.map((x) => x.name))
  for (const { name, triangles, volumeMM3 } of e.entries) {
    const entry = zip[name]!
    expect(headerCount(entry), name).toBe(triangles)
    expect(entry.byteLength, name).toBe(84 + 50 * triangles)
    const { positions, indices } = parseStl(toBuffer(entry))
    // Per tile: each tile carries its own centre-apex fan, and the seam between tiles is skirt against skirt on the shared table.
    expect(isClosed(positions, indices), `${name} is closed`).toBe(true)
    // Both origins, per tile: the fan lies in the y = 0 plane, where `signedVolume` cannot see it.
    // 1e-6 relative — three orders above float32 round-off, far below any face being wrong (test/stl-utils.ts).
    const v = signedVolume(positions, indices), off = volumeOffOrigin(positions, indices)
    expect(Math.abs(v - volumeMM3) / volumeMM3, `${name} volume vs oracle`).toBeLessThan(1e-6)
    expect(Math.abs(off - v) / volumeMM3, `${name} volume from both origins`).toBeLessThan(1e-6)
  }
  expect((await relief.probe()).exports).toBe(1)
})
```

- [ ] **Step 3: Run the spec under the E2E rules**

```bash
pnpm typecheck && uptime && pnpm build && ( set -o noclobber; echo smooth > /private/tmp/claude-501/pw-lock ) && pnpm exec playwright test --project=chromium --workers=1 --output=/private/tmp/claude-501/pw-out-smooth e2e/smooth.spec.ts; rm -f /private/tmp/claude-501/pw-lock
```

Expected: 3 passed. If the form test fails on the row text, compare the browser's row against `smooth.fidelity` / `smooth.heightMM` in the failure output: a mismatch beyond the last decimal is a real wiring fault (the oracle and the worker run the same `fidelity` and the same `prepare` on the same raster).

- [ ] **Step 4: Regression: the specs that read the oracle's `entries`**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && uptime && ( set -o noclobber; echo export > /private/tmp/claude-501/pw-lock ) && pnpm exec playwright test --project=chromium --workers=1 --output=/private/tmp/claude-501/pw-out-export e2e/export.spec.ts e2e/load.spec.ts; rm -f /private/tmp/claude-501/pw-lock
```

Expected: 6 passed (terraced exports are byte-identical to before: `generate` with `form: 'terraced'` is `columns`).

- [ ] **Step 5: Commit**

```bash
cd /Users/lovos/Documents/Coding/Personal/relief && git add e2e/smooth.spec.ts e2e/helpers/expected.ts e2e/helpers/hooks.ts && git commit -m "test(e2e): smooth form, ghost toggle and smooth tiled export"
```

---

## Self-review

**Spec coverage.** Data model (`form`, `ghost`, `ReliefGeometry` unchanged, `plateauCount` in both forms) → Tasks 4, 5, 9. Height mapping → Task 3 (`surface`, the height-mapping test). `cornerHeights` with edge clamping and the `(w+1)×(h+1)` rejection of `(w−1)×(h−1)` → Task 1. `surface` tops/skirt/centre-apex fan, the four `Sink` methods, the triangle-split volume rule, the fan's winding pinned by signed area → Task 3 (on the `Sink` Task 2 moved). Closedness with the unchanged `isClosed`, per tile → Tasks 3, 5, 7, 10. Tiled export sharing the corner table → Tasks 1 and 5 (crop, seam and size-invariant tests; Σ-of-tiles test; E2E). Ghost on the raw raster with the model's mapping, translucent `depthWrite: false`, view-only, form-independent (key without `form`, store test and E2E), no rebuild, failure path covered → Tasks 7, 8 and 10. Fidelity definition, raw reference surface, three numbers, metres, worker cost, always-visible row → Tasks 6 and 9. True smooth Height (controller ruling) → Task 5 (`deriveFromGeometry`, unit test where the forms differ: 13 vs 15.5), the geometry pinned at the vertex in Task 3, the row asserted in Task 10's E2E, spec §4.2 in Task 4. UI block as ruled (Base and Exaggeration kept, one Shape section, Detail one stepper with the off-equivalence pinned) → Task 9. Smoothing E2E spec updated in place if it exists → Task 9. Contours over the smooth surface looked at once, not changed → Task 9. Error handling (empty raster keeps failing in `quantise` with its message, flat region closed) → Tasks 1, 3, 6. Testing table: corner interpolation, height mapping, quad count, closedness, volume from both origins, UV orientation, flat region, cross-form, fidelity literal and analytic fixtures, both E2E scenarios → Tasks 1, 3, 6, 10. Spec §7.1 / §11 Q3 amendment → Task 4, its own `docs:` commit.

**Green at every boundary.** Task 3's cross-form test pins the true height at the vertex and nothing that depends on Task 5; Task 4's code commit precedes its docs commit; Task 5's fixture sweep commits green before `form` is read anywhere; Task 7's core/worker tests need nothing from Task 8; Task 8's store test drives every branch including `.catch`. No task's suite waits on a later task.

**Placeholder scan.** No TBD/TODO; every code step carries the code; no "similar to Task N".

**Type consistency.** `Prepared.corners` (Task 1) is read by `surface` (3), `cropPrepared` (1), `fidelity` (6), `buildGhost` (7). `checkPrepared` (1) is called by `prepare` (1) and `cropPrepared` (1) only. `surface(prep: Omit<Prepared, 'plateaus'>, p)` (3) is called with a full `Prepared` by `generate` (5) and with an explicit object by `buildGhost` (7). `ReliefParams.form: Form` (5, type from 4) is what `generate`, `fidelity`, `ghostKey` and the fixtures use. `deriveFromGeometry(s, { plateauCount, volumeMM3, hMin, hMax })` (5) is what the tab (9) and the oracle (10) call. `Fidelity` and `formatFidelity` (6) are what the store (6), the tab (9) and the oracle (10) import. `relief.test.ts`'s `./surface` import is one line grown across Tasks 5 (`surface`) and 9 (`cornerHeights`); its `./relief` import grows across Tasks 1 (`checkPrepared`), 5 (`generate`), 7 (`buildGhost`). Probe `ghosts` (10) counts the `'ghost'` request type defined in (7). `expectVolume` / `expectOriginsAgree` / `volumeOffOrigin` / `isClosed` come from `feat/test-gates` or `main`, never redefined. Triangle counts everywhere use `2 · (w·h + 3(w + h))`.

---

## Spec amendments this plan requires

Rulings of 2026-09-07 on this plan's open questions. The design doc (`docs/superpowers/specs/2026-09-07-smooth-surface-design.md`) is the controller's to edit; `docs/spec.md` is amended by Task 4 to match.

1. **Bottom: centre-apex fan, not one quad.** The design's "bottom (one quad; the footprint is a rectangle) | 1" becomes a fan from the centre of the base over the perimeter — `w + h` quads, `2w + 2h` triangles — because a single quad's long edges are never matched by the per-cell skirt and the mesh fails spec §8's closedness for any `w > 1` or `h > 1`. Totals: `w·h + 3(w + h)` quads, **356,400 quads = 712,800 triangles at 594²** (was `w·h + 2w + 2h + 1`, 355,213 / 710,426). Verified closed and volume-exact at 200², 594² and per cropped tile in `docs/research/2026-09-07-pipeline-benchmark.md` §2. Decision 4's "one shared `cornerHeights` table makes the mesh manifold by construction" stands as written, and `test/stl-utils.ts`'s `isClosed` is used unmodified. The rejected alternative — keeping one quad and teaching the oracle to expect a designed T-junction — preserved a number in the spec at the cost of the property the spec exists to protect; for a 3D-printing product a deliberately non-manifold STL is worse than 0.33% more triangles, because slicers differ on non-manifold input and some repair it by changing geometry. The design's out-of-scope "fan-bottom optimisation for **terraced** mode" is untouched — `columns` does not change; this is the new generator's own bottom, which the design already permits.
2. **Height is the true model height.** Decision 2's "the same height as the terraced model" is right about scale and mapping, wrong about the literal number: the smooth surface passes through the plateau tops and keeps climbing to the raw maximum, up to one plate height taller. The Height row (Relief and Print tabs, `TileCuts` clearance) reports `baseMM + (hMax − hMin) / stepM × plateMM` in smooth form; spec §4.2 gains the second formula (Task 4); Task 5 pins 13 vs 15.5 on one raster.
3. **`Sink` gains four methods** (`top4`, `skirtX`, `skirtZ`, `bottomFan`), not "one new method": the skirt's top edge is sloped and the fan needs an arbitrary planar quad. The "one" was an estimate.
4. **`cornerHeights` lives on `Prepared`**, computed unconditionally in `prepare` on the full raster and cropped per tile — the only way "adjacent tiles read the same table" is true. Terraced builds pay ~3 ms / 1.4 MB at 594² for a table they do not read; deferred, `pnpm bench` is the arbiter. No `form` flag in `prepare`.
5. **UI block:** `Base` and `Exaggeration` stay (spec §4.1 / §6); one `Shape` section. `Detail` is a single stepper with `min = 0` and the former `Smoothing` toggle is dropped; `Detail = 0` is pinned identical to the old toggle-off build, buffer for buffer.
6. **URL key `smooth` is unchanged**; the rename is label-only.
7. **The ghost is form-independent**: its cache key excludes `form`, a form switch never re-asks it, and spec §5 UC7 says so (Task 4).
8. **`e2e/settings.spec.ts`'s smoothing spec** (from `feat/test-gates`) is updated in place by Task 9 for `#detail`, keeping its pinned values — if it exists by then.

## Open questions for the controller

None. All eight questions of the first draft, plus the Height row, were ruled on 2026-09-07; the plan review's fifteen findings and four splits are applied; the rulings are recorded above and applied in the tasks.
