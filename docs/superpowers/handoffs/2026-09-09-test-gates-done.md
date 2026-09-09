# Handoff — PR B (test gates) complete, and the one lesson worth carrying out of it

Date 2026-09-07, session 18:20 → 21:11. Branch `feat/test-gates`, **58 commits off `main` `6660dfc`**,
plan committed as `aeba6b2`. All six tasks closed and reviewed; the whole-branch review is the only
thing left before merge. Working tree clean.

Ordering was deliberate: PR B ran **before** smooth surface because the smooth-surface design replaces
352,836 per-cell bottom quads with one, and `test/stl-utils.ts`'s volume oracle was structurally blind
to exactly that face. Building it first would have meant swapping the bottom out while the only
instrument that can see it was switched off — the shape of the May 2026 failure recorded in
`docs/research/2026-09-07-edge-smoothing-postmortem.md`.

## What the branch delivers

| | before | after |
| --- | --- | --- |
| `src/core/**` | 99.22 stmt / 98.18 br | **100 / 100 / 100 / 100** |
| `src/store/**` | 43.86 stmt / 58.33 br | **100 / 100 / 100 / 100** |
| `src/worker/**` | 76.92 stmt / 100 br | **100 / 100 / 100 / 100** |
| unit tests | 116 | **182** |
| E2E | 33 | **13 in the two specs touched**, suite unchanged otherwise |
| enforced threshold | `lines: 90` on core only | per-glob, four metrics, **CI fails the build** |

Targets were core 100 / store 95 / worker 95. All three overshot.

## Three production bugs, all found *by* the test-writing

- **`Sink` accepted an overcount.** Its doc comment claimed it "checks the count both ways"; `push`
  only guarded overflow, and the overcount case (fewer quads emitted than allocated, leaving zeroed
  vertices as degenerate triangles) was caught by `columns`' own inline check, *outside* the exported
  class. `finish(label)` is now the only route to the buffers and validates on the way out;
  `pos`/`uv`/`idx` are private, enforced by `tsc` across `src`, `test` and `e2e`. This mattered because
  the smooth generator is `Sink`'s second consumer.
- **`Sink(0)` returned three empty buffers with no error.** `0 === 0` is the one wrong answer the count
  check validates. Unreachable from `columns` (it counts an unconditional `2 +` per cell, and
  `quantise` rejects an empty raster) but reachable from the smooth generator, whose emitters are
  per-perimeter and whose `Prepared` carries a differently-sized corner table. Rejected now, as a
  precondition rather than a later behaviour change.
- **`worker-client` handed out a dead worker — a permanent hang.** `failAll` cleared `pending` but
  `getWorker()` kept the cached instance, so after a worker load failure every later `ask` sat
  unresolved and `building` stayed true forever: a spinner that never stops, no error, nothing to
  retry. Fixed as `failAll(message, dead)` with `if (worker !== dead) return` guarding the *whole*
  function — an earlier version guarded only the slot assignment, which turned the hang into a
  spurious "The relief worker failed" on a build that was fine.

## The lesson, which is the reason to read this file

Six separate gates on this branch **reported success while doing nothing**:

1. `signedVolume` integrates about `(0,0,0)`, so any face in a coordinate plane through the origin has
   an identically-zero triple product — the bottom (`y=0`), the west wall (`x=0`) and the north wall
   (`z=0`) were all invisible. Now `volumeOffOrigin(positions, indices, dx=1, dy=2, dz=3)`; unequal on
   purpose, since equal offsets can leave a diagonal face degenerate.
2. A coverage glob matching nothing passes: an empty map summarises as `pct: "Unknown"` and
   `"Unknown" < 100` is `false`. `test/coverage-config.test.ts` exists to make that fail loudly.
3. That guard checked *disk* while vitest matches the *coverage map*, so narrowing `coverage.include`
   left two thresholds vacuous with the guard green.
4. `--passWithNoTests=false` guards "no test *files* selected", not "no tests *executed*" —
   `-t 'zzz'` over five files gave `27 skipped`, exit 0.
5. The commit hook's `--diff-filter=ACMR` excluded `D`, so a **deletion-only commit ran nothing** —
   and deleting a module is the change most likely to break `tsc` project-wide.
6. An E2E falsification proved the test detects "σ did not change" and was read as proving "σ is
   exactly right". The URL and stepper assertions that actually pin the value had never been mutated.

Every one was found by *probing*, never by reading. And underneath them all, one habit, in the
implementer's own words at the head of its six-row premise table in the Task 4 report:

> "This cannot be done" and "I could not do this safely here" are different claims, and I asserted the
> stronger one. Every row below is the same move — the confident general statement written where a
> checked specific one belonged. Four were about how vitest works; one was about what a threshold value
> does; one was in defence of a limitation. **The subject changes, the habit does not.**

Six false premises in `test/coverage-config.test.ts` alone, every one attached to *correct code*, every
one about source the author already had open. Three more in `CLAUDE.md` §15 — one of which its author
created by "fixing the sentence rather than the claim". The cheap fix, every time: **run it and print
the value.**

Consequences now in the tree: `test/coverage-config.test.ts` states its own boundary and no longer
claims completeness, `CLAUDE.md` §15 states what each tier does *not* catch, and both accepted commit-hook
residuals name CI as their owner.

## What is gated now, and what is not

**`vite.config.ts`** — per-glob thresholds, four metrics each, verified against the installed resolver
rather than the docs. Proven both directions: passes at exit 0, and trips at exit 1 with *all tests
passing*, which is the proof it failed on the threshold and not on a broken test.

**`test/coverage-config.test.ts`** — seven assertions. Reads `enabled`, `include`, `exclude`, threshold
keys **and** values, and derives test-file exclusion from `test.include` + `setupFiles` rather than
hardcoding `*.test.ts`. Its claim is deliberately smaller than "complete":

> This fails when a glob in `include` or `thresholds` matches no source file on disk, and when
> `exclude` removes them by a pattern `globSync` also matches.

Known and unchecked, stated at the site: `coverage.provider`/`reporter`, CLI `--coverage.*` overrides,
a bare `exclude: ['core']`, and the fact that three different matchers are in play
(`pm.isMatch(abs, glob, {contains:true})` for include, bare `pm(glob)` on a relative path for
thresholds, `node:fs globSync` in the guard). Chasing that divergence was declined three times — it
means vendoring vitest internals, and a guard that breaks on a patch bump gets deleted.

**`.githooks/pre-commit`** — typecheck + `vitest related` over staged files, activated by
`git config core.hooksPath .githooks` (**already set in Laurens's checkout**; `git config --unset
core.hooksPath` reverts). Checks the *outcome* (`numPassedTests` from the JSON report), not the
invocation — every escape found on this branch came through arguments that were present but useless.
Two residuals documented and assigned to CI: an empty related-set rides the canary to green, and
`numPassedTests > 0` is weaker than "the staged files' tests ran".

## Two decisions that need Laurens, not code

1. **`core.hooksPath` is set in this checkout**, so the commit hook now runs on his own commits.
2. **Two commit gates overlap.** `.claude/hooks/pre-commit-checks.sh` (pre-existing, harness config,
   deliberately untouched) runs typecheck + lint + the **full** suite on every Claude-session commit.
   Measured: typecheck 2.41 s, full suite 1.49 s, `related` 0.16 s — **the full suite is cheaper than
   the typecheck**, `tsc` is ~76 % of the gate and is not selective, and two gates cost ~7–9 s per
   commit with the duplication *entirely* in `tsc`. Narrowing tests reclaims none of it. If the tiering
   should actually bite, the change is narrowing that hook to related tests and leaving the full suite
   to CI. Not done here: it is his harness and a subagent's report is not authorisation to edit it.

## Deferred to the whole-branch review

Twelve minors, in `2026-09-09-test-gates-ledger.md`. The two that matter:

- **`e2e/helpers/expected.ts` is the E2E oracle, runs `src/core` logic, and is neither unit-tested nor
  coverage-measured.** A bug in it makes every E2E assertion agree with a wrong answer — the same shape
  as the blind volume oracle this branch opened with. Gating `e2e/**` starts near zero and is a task
  larger than PR B. The pattern to generalise when it happens is already in `e2e/settings.spec.ts`:
  **assert *through* the oracle, pin the oracle *at* the fixture.**
- **Nothing geometric observes σ = 0** (`e2e/settings.spec.ts:80-81`). An app that writes `smooth=0`,
  disables the stepper and rebuilds at σ 1.5 would pass — off and default both read 13 plateaus on that
  fixture. Fix is the move that already worked once: `step=7` was chosen to make σ=5 discriminating; the
  same search for a step where σ 0 and σ 1.5 part puts the toggle-off state back into the geometry.

Plus a measured anomaly, safe but unexplained: the mini-map bound's model predicts equal ratios on both
axes (a size-square region *is* square in Leaflet pixels — `geo.ts` uses `METERS_PER_DEG_LAT` for both
with a single `cos(lat)` on longitude, cancelling Mercator's y-stretch exactly). Box measured 85 × 84 px;
lon lands within 0.07 % of prediction, lat is **1.13 % below** — ~0.11 px on the 10 px drag, which the
40 px axis divides into noise. `round6` (0.006 %) and Mercator (0.01 % over this drag) are orders of
magnitude too small. The 2 % pad is therefore **load-bearing on the lat axis, not decorative**, and the
comment retracts the earlier one-sided-error claim. Explain it before tightening either bound.

## Next

1. Whole-branch review on a **freshly built** package (`review-package <plan> $(git merge-base main HEAD) HEAD`).
   A stale package contradicted itself once on this branch and a reviewer caught it — do not reuse one.
   Point it at the deferred list so it can triage what must be fixed before merge.
2. `superpowers:finishing-a-development-branch`.
3. Then **smooth surface**: `docs/superpowers/plans/2026-09-07-smooth-surface.md` is ready — 2072 lines,
   ten tasks, open questions "None", every review finding applied. Cut `feat/smooth-surface` from `main`
   *after* this branch merges. Its Task 3 inherits the hardened `Sink`.
4. Then PR A (`feat/centre-input`) and fase 6 publiek — the Cloudflare CNAME still needs `op signin`.

## Process notes for the next parallel run

- **`git add <path>` does not scope a commit.** `git commit` takes the whole index. Two agents each
  swallowed the other's staged file within minutes. Use `git commit -- <paths>` — and note `--` goes
  *after* `-m`, or git reads the message as a pathspec.
- **A shared worktree makes the commit tier collective.** `tsc` is project-wide, so a committer is
  gated on the union of everyone's uncommitted state and can be blocked for reasons they cannot see.
  Twice, on another agent's mid-edit file. Argues for worktrees over one checkout next time; the
  single-checkout ruling here was made to avoid duplicate `node_modules`.
- **A background `until` loop cannot wake an agent.** One held the Playwright lock idle for ~40 minutes
  with uncommitted work, believing it would be woken. The controller must poll.
- **A scripted revert must be as anchored as the mutation it undoes, and must not run when the mutation
  did not apply.** An unanchored revert silently rewrote a different, pre-existing assertion; the spec
  still passed because the run failed earlier and never reached it. A green run would have committed a
  weakened assertion. `git diff --stat` caught it.
