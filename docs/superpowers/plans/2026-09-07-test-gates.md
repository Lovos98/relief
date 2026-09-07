# Plan — tiered test gates for `relief` (PR B)

Date 2026-09-07. Branch `feat/test-gates`, cut from `main` `6660dfc`.
Source brief: `.superpowers/sdd/2026-09-07-relief-gates/prB-brief.md` (git-ignored scratch; this
plan supersedes it and is the binding text).

## Goal

The tiered gates festilog runs: **commit costs seconds, push costs nothing locally, CI runs
everything** — plus a coverage threshold that actually breaks the build, and a volume oracle that
is not blind to the one face the next feature replaces.

## Why this PR goes first

`docs/superpowers/specs/2026-09-07-smooth-surface-design.md` replaces the terraced model's 352,836
per-cell bottom quads with **one** quad. Today's `signedVolume` in `test/stl-utils.ts` integrates
about `(0,0,0)` and every bottom face lies in that plane, so bottom triangles contribute exactly
zero: a missing, doubled or reverse-wound bottom is invisible to the entire geometry suite.
Building smooth surface before Task 1 lands would mean swapping the bottom out while the only
instrument that can see it is switched off. That is the shape of the May 2026 failure recorded in
`docs/research/2026-09-07-edge-smoothing-postmortem.md`.

## Starting measurements (taken 2026-09-07, on `main` `6660dfc`)

116 unit tests over 19 files, 1.5 s. 33 E2E over 9 specs. Coverage over `src/core/**` +
`src/store/**` + `src/worker/**`:

| area | % stmts | % branch | % funcs | % lines | uncovered |
| --- | --- | --- | --- | --- | --- |
| `src/core` | 99.22 | 98.18 | 100 | 99.61 | `relief.ts:44,143`, `texture.ts:45` |
| `src/core/export` | 100 | 85.71 | 100 | 100 | `stl.ts:15` |
| `src/store` | 43.86 | 58.33 | 46.15 | 47.64 | see Task 3 |
| `src/worker` | 76.92 | 100 | 60 | 75 | `relief.worker.ts:5-11` |

The configured threshold today is `lines: 90` over `src/core/**` only.

**Controller ruling (2026-09-07).** The source brief named 95% for `src/store/**` and
`src/worker/**` without having measured them; store is at 43.86%. The targets stand and Task 3
writes the tests to reach them. Lowering the threshold to fit today's number produces a gate that
certifies the status quo, which is the opposite of this PR's stated goal, and the user's global
rules mandate 80%+ with TDD. Cost if wrong: PR B is one task larger than the brief assumed.

## Global Constraints

Binding on every task. A reviewer checks these.

- **Working directory.** Every Bash command starts with
  `cd /Users/lovos/Documents/Coding/Personal/relief &&`. The cwd is shared between parallel calls.
- **Branch.** All work lands on `feat/test-gates`. Never commit to `main`.
- **TDD.** Write the failing test first and confirm it fails *for the right reason*, then implement.
  A test that passes the moment it is written pins nothing.
- **No `v8 ignore` on reachable code.** Every line this plan names is a real error path. Cover it
  with a test that drives the path; do not annotate it away.
- **Assert outcomes, not calls.** `expect(fn).toHaveBeenCalled()` is never the only assertion in a
  test. Assert the returned value, the thrown message, or the resulting state.
- **Literal fixtures, no snapshots.** Hand-computed expected values, written in the test.
- **Immutable data.** New objects, never mutation of an input.
- **Files stay small.** 200–400 lines typical, 800 hard maximum.
- **Conventional commits** (`test:`, `chore:`, `ci:`, `docs:`). No attribution trailers.
- **Scratch outside the repo.** Screenshots, JSON dumps and Playwright output go to the session
  scratchpad, never into the repo or into `Coding/`.
- **Clean tree when you finish.** Everything committed.
- **No subagents.** You are the implementer; do the work yourself.

### E2E rules (Task 6 only)

- Run one spec: `pnpm exec playwright test --project=chromium --workers=1 --output=<scratch dir> e2e/<name>.spec.ts`.
  **NEVER** `pnpm e2e -- …` — pnpm forwards the `--` and the entire suite runs.
- Serialise with `( set -o noclobber; echo <name> > /private/tmp/claude-501/pw-lock )`; 15 minutes
  is stale. Remove the lock when done.
- **Chromium only locally.** WebKit is CI-only (Playwright 1.63 + macOS 26).
- Check `uptime` before any browser run and wait for load under ~15. Do **not** parse `uptime` with
  an unquoted `$l` — zsh does not word-split it, the parsed value comes out empty and the gate
  passes vacuously. Use `${=var}` or an array, and echo the raw `uptime` beside your parsed value.
- **Stale-build trap.** `playwright.config.ts` sets `reuseExistingServer` locally. A long-lived
  `vite preview` on port 2101 keeps serving an old `dist`, so Playwright skips its own build and
  runs new specs against the pre-change bundle. It presents as a genuine spec failure. Run
  `pnpm build` first; preview reads `dist` per request and needs no restart.
- **Transition timing.** A screenshot immediately after a tab click captures the *previous* pill
  mid-`transition-colors`. Settle ~600 ms before any colour assertion.
- Never the Playwright MCP browser — it is shared with other sessions on this Mac.

---

## Task 1 — an off-plane volume origin, so the bottom face can fail

**Files:** `test/stl-utils.ts`, plus the geometry tests that consume it.

`signedVolume` integrates about `(0,0,0)`. Every bottom face lies in the `y = 0` plane through that
point, so its scalar triple products are identically zero and the bottom contributes nothing to the
result. A missing, doubled or reverse-wound bottom passes every volume assertion in the suite.

Add to `test/stl-utils.ts`:

```ts
/**
 * Signed volume about a point `dy` below the base instead of about the origin.
 *
 * `signedVolume` integrates about (0,0,0), and every bottom face lies in the y = 0 plane through
 * that point, so its scalar triple products are identically zero: the volume check cannot see the
 * bottom face at all. Translating the mesh makes those terms non-zero; for a closed surface the
 * result is unchanged, so requiring both origins to agree is a real test of the bottom.
 */
export function volumeBelowBase(positions: Float32Array, indices: Uint32Array, dy = 1): number {
  let v = 0
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3
    const ax = positions[a]!, ay = positions[a + 1]! + dy, az = positions[a + 2]!
    const bx = positions[b]!, by = positions[b + 1]! + dy, bz = positions[b + 2]!
    const cx = positions[c]!, cy = positions[c + 1]! + dy, cz = positions[c + 2]!
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
  }
  return v / 6
}
```

Verbatim, including the comment. Ported from the `bench` harness on branch
`worktree-agent-afc33b6066d661b1b` (`test/bench/experiments.ts`), where it was validated at
gridN 200 / 594 / 2000 and per cropped export tile, agreeing with `signedVolume` to `0.0e+0`
everywhere.

Then:

1. **A test that proves the blindness was real.** Take a small built geometry, delete its bottom
   quad's two triangles from `indices`, and assert that `signedVolume` is **unchanged** while
   `volumeBelowBase` **differs**. This is the test that documents why the second origin exists;
   without it the helper looks like duplication and a later reader deletes it.
2. **Wire it in.** Every existing assertion that compares a mesh volume against an analytic or
   expected value in `src/core/relief.test.ts` and `src/core/export/stl.test.ts` must also assert
   `volumeBelowBase` agrees with `signedVolume`. Relative tolerance `1e-6` (three orders above
   float32 round-off on a 1e8 mm³ sum, far below any real face being wrong). Prefer one shared
   helper — e.g. `expectVolume(geometry, expectedMM3)` in `test/stl-utils.ts` — over repeating the
   pair at each site.

Do **not** change any production code in this task. If the new origin makes an existing test fail,
that is a real geometry bug the old oracle was hiding: stop, report it in your report file as a
`DONE_WITH_CONCERNS`, and do not paper over it.

---

## Task 2 — four unit tests for the uncovered core lines

**Files:** `src/core/relief.test.ts`, `src/core/texture.test.ts`, `src/core/export/stl.test.ts`.

These are real error paths, not dead code. Read each line and the function around it before writing
the test.

| line | what to drive |
| --- | --- |
| `src/core/relief.ts:44` | a `Sink` that emits more quads than it counted — construct a `Sink` with a quad count lower than the number of quads pushed into it, and assert the thrown message |
| `src/core/relief.ts:143` | the `columns` count mismatch |
| `src/core/texture.ts:45` | the `return 0` when the zoom loop runs out — reachable with `maxTiles` 0 |
| `src/core/export/stl.ts:15` | the `\|\| 1` guarding a zero-length normal — feed a degenerate triangle (three collinear or three identical vertices) and assert the emitted normal is finite, not `NaN` |

Assert the observable outcome in each: the exact thrown message, or the exact returned value. After
this task `src/core/**` must be at **100%** on statements, branches, functions and lines. Verify
with `pnpm vitest run --coverage --coverage.include='src/core/**' --coverage.thresholds.lines=0`
and paste the table into your report.

---

## Task 3 — bring `src/store/**` and `src/worker/**` to 95%

**Files:** new `src/store/tiles.test.ts`, `src/store/texture.test.ts`,
`src/store/worker-client.test.ts`, `src/worker/relief.worker.test.ts`; extend
`src/store/terrain.test.ts` and `src/store/settings.test.ts`.

Current gaps, from the measurement table above:

| file | lines | uncovered |
| --- | --- | --- |
| `src/store/terrain.ts` | 190 | 51-52, 93-118, 137-141, 158-187 |
| `src/store/texture.ts` | 47 | 10-20, 37-46 |
| `src/store/tiles.ts` | 24 | 9-22 |
| `src/store/worker-client.ts` | 43 | 13-14, 21-41 |
| `src/store/settings.ts` | 51 | 38-39, 46, 50 |
| `src/store/nominatim.ts` | 58 | 54-57 |
| `src/worker/relief.worker.ts` | 12 | 5-11 |

**These are platform seams, not domain services.** The project's testing rules forbid mocking a
domain service or adapter; they do not forbid stubbing a browser global that does not exist in the
node test environment. Stub `fetch`, `createImageBitmap`, `OffscreenCanvas`, `Worker` and `self` as
needed, and restore them in `afterEach`. Follow whatever pattern `src/store/nominatim.test.ts` and
`src/store/terrain.test.ts` already establish — read them first and match it rather than inventing
a second style.

What must actually be pinned, per file:

- **`tiles.ts`** — the three-branch contract in its own doc comment: a 404 yields
  `{ data: null, bytes: 0 }`; a non-ok status retries **twice** with backoff and then throws; a
  success decodes and reports `blob.size` as `bytes`. Assert the retry *count*, not just that it
  eventually threw.
- **`worker-client.ts`** — `ask` resolves with the matching reply; a `progress` message with the
  same id invokes `onProgress` and does **not** settle the promise; `onerror` and `onmessageerror`
  reject **every** in-flight ask (drive two concurrent asks and assert both reject); ids increment;
  an unknown id is ignored. The lazy `getWorker` is the documented seam — a `Worker` stub installed
  on `globalThis` before the first `ask` is the intended way in.
- **`relief.worker.ts`** — stub `self` with `onmessage`/`postMessage`, import the module, dispatch a
  build request, and assert the reply message and that progress messages carry the request id.
- **`terrain.ts`**, **`texture.ts`**, **`settings.ts`**, **`nominatim.ts`** — read the uncovered
  ranges and pin the behaviour they implement. Every test asserts resulting store state or a
  returned value.

Target: **95%** on statements, branches, functions and lines for `src/store/**` and for
`src/worker/**`. Paste the coverage table into your report.

If a specific line is genuinely unreachable from a test — not merely awkward — say so explicitly in
your report with the reason, and leave it uncovered rather than contorting the code. Do not lower
the target yourself; the controller rules on any shortfall.

---

## Task 4 — widen the coverage scope, add per-glob thresholds, wire CI

**Files:** `vite.config.ts`, `.github/workflows/ci.yml`.

**Verify the per-glob threshold syntax against the installed Vitest before writing it.** The
installed version is **vitest 4.1.11** with `@vitest/coverage-v8` 4.1.11 (confirmed in
`node_modules`). The shape of `coverage.thresholds` changed across majors. Use Context7:
`resolve-library-id` for `vitest`, then `get-library-docs` with topic `coverage thresholds`. Do not
write it from memory. Record in your report which syntax the docs confirmed.

`vite.config.ts`: coverage `include` goes from `['src/core/**']` to
`['src/core/**', 'src/store/**', 'src/worker/**']`, with thresholds per glob:

| glob | lines | statements | functions | branches |
| --- | --- | --- | --- | --- |
| `src/core/**` | 100 | 100 | 100 | 100 |
| `src/store/**` | 95 | 95 | 95 | 95 |
| `src/worker/**` | 95 | 95 | 95 | 95 |

Prove the gate bites, both directions, and put both outputs in your report:

1. `pnpm vitest run --coverage` passes on the branch as it stands.
2. Temporarily delete one test from Task 2 or Task 3, re-run, and confirm the run **fails** on the
   threshold. Restore the test.

`.github/workflows/ci.yml`: the unit-test step runs `pnpm vitest run --coverage` so the threshold
can break the build. Everything CI does today it keeps doing: typecheck → lint → unit → e2e on
chromium and webkit. Do not restructure the workflow beyond this one change.

---

## Task 5 — the pre-commit hook

**Files:** new `.githooks/pre-commit`, `CLAUDE.md`.

`.githooks/pre-commit` runs, over the **staged** files only:

1. `pnpm typecheck`
2. `pnpm exec vitest related --run <staged .ts/.tsx files>`

Seconds, not minutes. Requirements:

- Executable (`chmod +x`), `#!/usr/bin/env bash`, `set -euo pipefail`.
- Derive staged files with `git diff --cached --name-only --diff-filter=ACMR`.
- **Exit 0 when no `.ts`/`.tsx` file is staged.** A docs-only commit must not pay for a typecheck.
- `vitest related` with no matching test files must not fail the commit — guard for the empty case.
- **Push runs nothing locally.** Do not add a `pre-push` hook. The full suite belongs to CI.

`CLAUDE.md`: document the gate tiers and the one-line activation
(`git config core.hooksPath .githooks`) — a hook nobody activates is not a gate. State plainly what
each tier costs: commit seconds, push nothing, CI everything.

Verify the hook by staging a file and running `.githooks/pre-commit` directly, and separately by
making a real commit on the branch with the hook path configured. Put both outputs in your report.

---

## Task 6 — the missing `smoothing` E2E spec

**Files:** `e2e/settings.spec.ts` (or a new spec beside it, matching the existing layout).

`smoothing` is the only labelled control with no E2E coverage. Every other control — contour and
cut toggles, footprint, tiles, steppers, texture, search, download — is exercised. Read
`e2e/settings.spec.ts` first and match its style exactly.

**Pin a value, not a sign.** That is the plan-level lesson from the final review of plan 2b: an
assertion that a number merely went *down* passes for a hundred wrong implementations. Assert the
URL key's exact value after the change, and assert an exact derived readout where one exists.

Cover: changing `smoothing` writes the expected key and value into the URL, triggers exactly one
rebuild, and the geometry changes. Follow the existing specs' rebuild-counting helper rather than
introducing a new mechanism.

Obey every E2E rule in Global Constraints — especially the lock file, the `pnpm build` before the
run, and the load gate.
