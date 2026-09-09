# SDD ledger — PR B (test gates), raw working record

Committed verbatim from the session workspace (`.superpowers/sdd/`, which is git-ignored) so the
rulings survive. This is the working record, not a curated document — read
`2026-09-09-test-gates-done.md` first. Its value is the **47 `Ruling:` entries**: every decision taken
on Laurens's behalf while he was away, each with its reasoning and what it costs if wrong.

Two rulings in here were later reversed by the people executing them, and both reversals were right;
they are left in place with their corrections following, because a ledger that hides its wrong turns
is worth less than one that shows them.

---

# SDD ledger — plan: docs/superpowers/plans/2026-09-07-test-gates.md

Branch `feat/test-gates`, cut from `main` `6660dfc`. Plan committed as `aeba6b2`.

## Setup rulings

Ruling: work on a feature branch in the primary checkout, not a git worktree — the three PRs in
this session are strictly sequential, the dev server on :2100 and the e2e preview on :2101 both
point at this checkout, and a second worktree means a second `node_modules` (41 GB of them cost
festilog real disk). Cost if wrong: PRs cannot be run in parallel, which the user's stated order
already forbids.

Ruling: the brief's 95% targets for `src/store/**` and `src/worker/**` stand, and Task 3 writes the
tests to reach them. Store measures 43.86% stmts today; the brief named 95% without having
measured. Lowering the number to fit the status quo would produce a gate that certifies it — the
opposite of this PR's goal. Cost if wrong: PR B is one task larger than the brief assumed,
delaying smooth surface.

## Pre-flight conflict scan

| pair | shared surface | produced vs consumed | finding |
| --- | --- | --- | --- |
| 1 ↔ 2 | `src/core/relief.test.ts`, `src/core/export/stl.test.ts` | T1 adds volume assertions to existing tests; T2 adds new tests to the same files | no conflict — different tests in the same file, sequential execution |
| 1 ↔ 3 | none | — | disjoint |
| 2 ↔ 4 | core coverage | T2 produces 100% core; T4 sets the 100% core threshold | ordered correctly: T4 after T2 |
| 3 ↔ 4 | store/worker coverage | T3 produces 95%; T4 sets the 95% threshold | ordered correctly: T4 after T3 |
| 4 ↔ 5 | gate tiers | T4 owns CI + thresholds; T5 owns the commit hook and documents both tiers | T5 must not add a pre-push hook — stated in T5 |
| 4 ↔ 6 | none | T6 is E2E, outside the coverage include globs | disjoint |
| 5 ↔ 6 | none | — | disjoint |

| task | self-consistency | finding |
| --- | --- | --- |
| 1 | helper text vs the tests that consume it | consistent; "no production code" rule makes a hidden geometry bug a report, not a silent fix |
| 2 | four named lines vs the 100% core target | consistent — those four lines are the entire core gap per the measurement table |
| 3 | seven named files vs the 95% target vs the no-mocking rule | resolved in the task text: platform globals are seams, domain services are not |
| 4 | per-glob thresholds vs the Context7 verification mandate | consistent; version pinned in the task text (vitest 4.1.11) |
| 5 | "seconds not minutes" vs `pnpm typecheck` on the whole project | typecheck is project-wide by nature; measured at ~2 s on this repo. Accepted. |
| 6 | "pin a value not a sign" vs "the geometry changes" | the geometry-changed assertion is secondary; the URL value is the exact-value pin |

Scan clean apart from the T4/T5 boundary, which the task text already states.

## Progress

Task 1: dispatched (impl-gates-t1, opus, BASE aeba6b2) — off-plane volume origin.
Note: plan-smooth-surface (fable) runs in parallel on a docs-only deliverable; it touches no
source and cannot collide with any task on this branch.
Task 1: implementer reported DONE_WITH_CONCERNS (commit c3998ad). 6 sites wired, 4 volumeMM3-only
sites correctly skipped. 117 tests pass; no existing test failed under the new origin, so the old
oracle was hiding a capability gap and not a live geometry bug.

Ruling: `src/worker/handle.test.ts:55-57` gets the same treatment, even though it is outside the
two files the brief named. It sums `signedVolume` over separately-cropped export tiles, each with
its own bottom, so it is blind in exactly the way Task 1 exists to end — and the tiled export path
is where the smooth-surface spec's one-quad bottom lands ("adjacent tiles read the same
cornerHeights table"). Leaving it would ship a gate with a hole precisely under the next feature.
Cost if wrong: a handful of extra assertions in a test file the brief did not name.
Task 1: fix round 1/5 (concern addressed in-scope before review; commits c3998ad..6ac236d).
  Per-tile `expectOriginsAgree` inside handle.test.ts's existing loop plus an aggregate sum;
  `expectVolume` split rather than bent. `tiling.test.ts` has zero mesh-volume sites (claim to be
  verified by the reviewer). Implementer flags that `isClosed` independently catches its RED
  probe's corruption, so the new check is not a strictly larger catch set — reviewer asked to
  evaluate that honestly rather than accept it.
Task 1: review dispatched (review-gates-t1, opus, aeba6b2..6ac236d).
Task 1: review returned. Spec ✅ compliant; 2 Important, 1+ Minor.
  Important 1 — the blind class is wider than the brief said. It is not "the bottom lies in y = 0"
  but "any face in a coordinate plane through the integration origin has an identically-zero
  triple product". `columns` lays out x0 = j*c and z0 = i*c from zero, so the west wall (x = 0)
  and south wall (z = 0) are equally invisible, and `volumeBelowBase`'s y-only offset does not
  restore either. Every exported tile has both, because `columns` runs on a cropped `Prepared`
  whose coordinates restart at zero.
  Important 2 — the new check overlaps `isClosed` at six of seven wired sites; only
  relief.test.ts:52 has no `isClosed` beside it. Not a code defect: a framing defect, so the
  controller does not bank redundancy as new coverage.

Ruling: generalise the offset to all three axes in this task. Same defect class, same helper, a
two-line change, and the brief's verbatim-body mandate does not survive contact with a case the
brief got wrong — the brief's own stated purpose is an oracle that can see faces the origin hides.
Cost if wrong: a slightly larger helper than the brief specified.

Ruling: Minor items stay deferred to the final whole-branch review, per process.

CARRY TO SMOOTH SURFACE (load-bearing, not a PR B item): the reviewer argues that once the bottom
becomes one continuous quad, its perimeter edges span the full footprint while the skirt stays
per-cell, so `isClosed`'s rounded-coordinate edge keys cannot match and it returns false for a
CORRECT mesh. If that holds, the spec's own closedness test and its `w·h + 2w + 2h + 1` quad-count
claim are in conflict. Confirmation requested from the reviewer; must reach the smooth-surface plan
before that plan is executed.

## Smooth-surface spec defect — resolved (carried out of PR B)

Confirmed: `isClosed` returns false for a CORRECT spec-conformant smooth mesh at any w>1 or h>1.
The one-quad bottom's perimeter edge spans the footprint; the skirt contributes w short segments on
the same line; the long key's reverse has count 0.

Ruling: neither obvious remedy. Triangulating the bottom kills the spec's `w·h + 2w + 2h + 1` count
claim and needs ear-clipping (a corner fan emits w+h-2 zero-area triangles). Relaxing `isClosed`
weakens the shared oracle under six existing sites. Instead invert it — `openEdges()` returns the
imbalance set, `isClosed` becomes a one-liner over it, and the smooth test asserts the open-edge set
is EXACTLY the designed T-junction. Count claim survives, blast radius zero, strictness increases.
Cost if wrong: ~15 lines in test/stl-utils.ts and a hand-computed expected set.

Ruling: `openEdges` lands in the smooth-surface plan, NOT PR B. It has no consumer until the smooth
generator exists; a gate with no mesh to gate is speculative. Cost if wrong: smooth surface's first
task is slightly larger.

Ruling: the spec's Decision 4 ("one shared cornerHeights table makes it manifold") is overstated —
there is a designed T-junction around the bottom perimeter. Not a reason to change the design: the
May 2026 failure was two geometries from two sources drifting with nothing forcing agreement,
whereas this is a single coplanar gap-free seam lying entirely in y=0, below every slicing plane.
Spec needs a one-line wording amendment. Cost if wrong: the spec keeps a claim stronger than the
geometry, which is exactly the class of thing that made May's failure invisible.

Tiled export unaffected — the seam is between two separate STL files, no edge map spans them, and
what butts is skirt against skirt driven by the shared cornerHeights table.
Task 1: fix round 2/5 (2 Important + 2 Minor addressed, 0 open; commits 6ac236d..f058b91).
  volumeBelowBase -> volumeOffOrigin(positions, indices, dx=1, dy=2, dz=3). West-wall mutation
  probe added (118 tests). No existing test failed under the wider origin — west and north walls
  became visible at all seven sites at once and all still pass, so again a capability gap and not
  a live bug. Implementer's correction: relief.ts:140 is the NORTH boundary (i===0 is row 0), not
  south; plane is z=0 either way.
Task 1: scoped re-review dispatched (rereview-gates-t1, opus, 6ac236d..f058b91).
Task 1: complete (commits aeba6b2..f058b91, re-review clean — all 4 findings ADDRESSED, no new
  breakage). Re-reviewer independently re-derived both probe expectations from the divergence
  theorem and confirmed them: bottom removal raises the integral by 2/3 (1 mm^2 face, normal -y,
  translated to y=2), west-wall removal by exactly 1 (3 mm^2 face, normal -x, translated to x=1).
Task 1: minor (deferred): test/stl-utils.test.ts:142 — duplicate assertion; closed-mesh
  volumeOffOrigin ~= baseMM already pinned at :125.
Task 1: minor (deferred): test/stl-utils.ts:90 — stripPlane's `value = 0` parameter is never
  passed a non-default (unused flexibility).
Task 1: minor (not deferred, workspace-only): task-1-report.md:3 commit list stale (names the
  pre-amend 5568c67, missing f058b91). The report dies with the workspace; no action.
Task 2: dispatched (impl-gates-t2, opus, BASE f058b91) — four uncovered core lines to 100%.

## Smooth-surface plan rulings (2026-09-07) — supersede the openEdges ruling above

RETRACTED: the `openEdges` ruling. Verified in `test/bench/variants.ts:70-98` on branch
worktree-agent-afc33b6066d661b1b that the bench fan bottom's apex is at the CENTRE of the base,
strictly interior — so no triangle is degenerate. The reviewer's objection assumed a corner apex.
With a centre apex the fan bottom is genuinely manifold, `isClosed` needs no change, and the cost
is 2w+2h triangles (2,376 at 594^2 = 0.33% of the mesh). My route preserved a number in the spec
at the cost of the property the spec cares about; the fan preserves the property. Spec Decision 4's
manifold claim stands as written; my instruction to soften it is withdrawn.

Ruling OQ1: centre-apex fan bottom. Spec amendment: "bottom (one quad)" and the 355,213 quad /
710,426 triangle totals update. The spec's terraced fan-bottom exclusion is untouched — `columns`
does not change. Cost if wrong: 2,376 extra triangles.
Ruling OQ2: four Sink methods, not the spec's estimated one. Cost if wrong: none.
Ruling OQ3: `corners` computed unconditionally in `prepare` on the full raster, cropped per tile.
  Computing from a cropped raster clamps at the tile edge and breaks butting. No form flag — prepare
  sits above the fork and stays form-agnostic. Cost if wrong: ~3 ms / 1.4 MB per terraced rebuild,
  deferred to bench.
Ruling OQ4: keep Base and Exaggeration; the spec's UI block was illustrative.
Ruling OQ5: Detail min 0, toggle dropped, PLUS a test pinning Detail=0 as buffer-identical to the
  old toggle-off path. Cost if wrong: a silent behaviour change at the control's boundary.
Ruling OQ6: the e2e collision resolves in PR B's favour by design — smooth Task 7 explicitly owns
  updating e2e/settings.spec.ts rather than duplicating it.
Ruling OQ7: URL key `smooth` unchanged, label-only rename. Same reason `cuts` survived the
  cut-lines move: renaming breaks shared links.
Ruling OQ8: drop `form` from the ghost cache key — the ghost's height mapping has no form term, so
  re-asking on a form switch is waste and muddies UC7. E2E must assert no ghost rebuild on switch.
Ruling (spec gap, not an OQ): the Height derived row must report the TRUE height in smooth mode,
  `baseMM + (hMax - hMin)/stepM * plateMM`. The smooth surface passes through the plateau tops and
  keeps climbing to the raw maximum, so it is up to one plate taller than terraced. Height is a
  printing figure (bed clearance, filament commitment); understating it is a defect. Spec Decision
  2 is right about scale, wrong about the literal number. Cost if wrong: a derived row that differs
  from the spec's literal formula.
Task 2: implementer reported DONE (commit 57577a0). core at 100/100/100/100 (438 stmts, 117
  branches, 53 funcs, 289 lines); 122 tests. Per-line mutation evidence for all four.

Ruling: `Sink`'s overcount hole is fixed in this task, as production code. relief.ts:19-24 claims
the sink "checks the count both ways"; push() only guards overflow, and the overcount case is
caught by columns' own line 143 — outside the exported class. The smooth-surface plan adds a second
Sink consumer with four emitters; one that forgets its own final check ships zeroed vertices as
degenerate triangles, silently. Fix is structural: a `finish(label)` that validates and is the only
route to the buffers, with columns returning through it and its inline check deleted (message
preserved verbatim, so the existing :143 test passing unchanged is the behaviour-preservation
evidence). Cost if wrong: a small production refactor inside a test-gates PR.

Ruling: concern 1 (the `counted NaN quads` message) gets no length check — the guard fails safe and
the path needs a Prepared that `prepare` cannot produce. The test must assert the NaN message
verbatim so the next reader meets it in a test. Cost if wrong: an ugly message on an unreachable path.
Concerns 3 and 4 verified-negative, recorded, no action.
Task 2: fix round 1/5 (Sink.finish landed; commits 57577a0..a029a5a). `finish(label)` is the only
  exit and validates on the way out; pos/uv/idx private (grep found exactly one outside reader,
  columns' return). columns' inline :143 check deleted, message preserved verbatim — the unchanged
  round-1 test still asserting 'columns: counted NaN quads, emitted 7' is the behaviour-preservation
  evidence. core 439/439 stmts, 117/117 branch, 54/54 funcs, 290/290 lines. 123 tests.
Task 2: review dispatched (review-gates-t2, opus, f058b91..a029a5a). Reviewer asked to keep the
  report under 400 lines — the Task 1 reviews were truncated three times in transit.
Task 2: review returned. Spec ✅ compliant on all five items, each re-derived independently
  (including hand-deriving `emitted 7` from columns' second pass, and re-running the coverage
  command because the report's per-file table was the one unverifiable claim — 100% confirmed,
  output pristine). Reviewer enumerated every route to a filled-but-wrong buffer set: undercount,
  overcount, NaN, non-integer, negative, Infinity, push-after-finish, zero. All throw except
  quads=0. No third silent path. `private` is enforced across src/test/e2e by tsconfig, so a bypass
  is a compile error.
  3 Important: (1) 57577a0 bundles the 1778-line smooth-surface plan doc into a `test:` commit;
  (2) nothing pins that `finish` interpolates its `label` — both tests pass 'columns', so a
  hard-coded message would pass; (3) `Sink(0)` returns three empty buffers with no error, and
  `0 === 0` is the one wrong answer the count check validates.

Ruling: fix all three in this task. (1) is aggravated beyond what the reviewer knew — the committed
plan is the SUPERSEDED openEdges design, and the plan agent is rewriting that file concurrently, so
the branch is carrying a design I have overruled. Rewrite both commits without it, preserving the
two-commit split (it is the behaviour-preservation evidence). Branch is unpushed with no upstream;
pre-rewrite shas 57577a0/a029a5a recorded for reflog recovery; plan doc backed up to the session
scratchpad and must end untracked with working-tree content untouched.
Ruling: `Sink(0)` rejected now, not after the smooth generator exists — now it is a precondition,
later a behaviour change to a shipped emitter. The smooth generator's per-perimeter emitters and
its (w+1)x(h+1) corner table make a degenerate cropped tile reach `new Sink(0)` plausibly.
Cost if wrong: one branch and one test.
Task 2: fix round 2/5 (4 addressed, 0 open; shas e9f1471, 1e944c0, 3fdfc2d — rounds 1-2 rewritten
  from 57577a0/a029a5a to drop the plan doc, round 3 kept as a separate commit so rounds 1-2 stay
  exactly as the reviewer read them). Controller verified independently: plan doc is `??` untracked
  at 1899 lines (the agent has since grown it past the 1778 that were committed, so the committed
  copy was stale as well as foreign), no commit names it, both original subjects intact.
  `finish` now opens with a zero-quad rejection; overcount test finishes with 'surface' and a
  hard-coded-label mutation fails it. core 441/441 stmts, 119/119 branch, 54/54 funcs, 291/291
  lines. 124 tests.
  Implementer's own root cause: a round-1 `git add -A`. Explicit paths from here.
Task 2: scoped re-review dispatched (rereview-gates-t2, opus). Package hand-built to exclude the
  1778-line deletion — the generated one was 110 KB of noise.
Task 2: re-review returned — all 4 findings ADDRESSED with citations. Re-reviewer correctly scoped
  its own limits: `??` proves tracking, not byte-identity, and it declined to borrow the
  controller's verification for a claim it could not check itself. It also confirmed the zero guard
  must precede the count check (0 === 0 would otherwise fall through to `return`) and that no
  legitimate caller loses a valid outcome — columns counts an unconditional 2+ per cell, quantise
  rejects an empty raster first, and the NaN-desync path is unaffected since NaN === 0 is false.
Task 2: complete (commits f058b91..3fdfc2d, re-review clean).
Task 3: dispatched (impl-gates-t3, opus, BASE 3fdfc2d) — store/worker to 95%.
Task 2: minor (deferred): src/core/relief.ts:24-25 — JSDoc reflow, orphaned short line.
Task 2: minor (deferred): src/core/relief.ts:32 — `finish` returns the internal buffers, not
  copies, so a caller can mutate post-validation. Deliberate (copying ~350k floats); noted only
  because `private` closed every other route.
Task 2: minor (deferred): src/core/relief.ts — `columns: counted NaN quads` remains the message for
  the plateaus-desync bug. Ruled out of scope in round 1, still true.
Task 2: minor (deferred, AND carried to smooth surface): `Prepared` is a plain object type whose
  `raster` and `plateaus` are sized independently, so any tiling path assembling one field-by-field
  can desync them with no type error. The smooth-surface plan adds a THIRD independently-sized
  field, `corners` at (w+1)x(h+1) — which widens exactly this surface, and is the same shape as the
  Sink(0) hazard already ruled on.

## Usage-limit interruption 2026-09-07 ~17:15

plan-smooth-surface and impl-gates-t3 both killed by the session limit. Repo verified clean at
3fdfc2d; Task 3 had written nothing, so it restarts from scratch (impl-gates-t3b). The plan file
survived at 1914 lines with the nine rulings and the Sink/finish integration already folded in —
only the Prepared size invariant was outstanding, and plan-smooth-surface was resumed for just that.

Process change for Task 3: the dispatch now requires committing each file's tests as they go
rather than accumulating one commit at the end, so a second interruption cannot cost the whole task.
Smooth-surface plan complete (1914+ lines, untracked, backed up to the session scratchpad — it is
git-ignored-adjacent and a `git clean -fdx` would destroy it; it belongs on feat/smooth-surface,
cut from main after PR B merges). Prepared size invariant landed as a shared `checkPrepared(prep,
label)` in relief.ts, used by both `prepare` and `cropPrepared`. The plan honestly records what a
size check cannot see: a wrong stride inside a correctly sized crop.
Plan review dispatched (review-smooth-plan, fable) — independent read against the spec.

## Plan review (smooth surface) — verdict "Ready with fixes"

1 Blocking, 6 Important, 8 Minor, plus task splits. Findings written to
.superpowers/sdd/2026-09-07-smooth-surface/plan-review-findings.md and sent to the plan agent.

Blocking, and CONFIRMED INDEPENDENTLY BY THE CONTROLLER: `.claude/settings.json` wires
`.claude/hooks/pre-commit-checks.sh` on every Bash `git commit`; the script runs the FULL `pnpm test`
and returns `decision: "block"` on failure, with a `.tdd-red-commit` sentinel as the only bypass.
The plan left a Height assertion deliberately red from Task 2 until Task 4, so Tasks 2 and 3 could
not have committed at all.

Ruling: general rule added to the plan — no task may leave a test red across a task boundary.

## Ruling on PR B Task 5, given the existing Claude hook

The reviewer's read: the `.githooks/pre-commit` Task 5 plans (typecheck + `vitest related`) is
redundant for agent commits (the Claude hook already runs tsc + full vitest), complementary only for
human terminal commits the Claude hook never sees, and harmful under parallel implementers — tsc x2
+ related + full per commit is the festilog "commit-hook fountain" shape this repo's own tiering
memory exists to prevent. The two encode opposite theories (seconds vs everything) and the slower
one wins, so the tiering is moot while both are active.

Ruling: build Task 5's `.githooks/pre-commit` as the user specified — it is user instruction, and it
is the portable actor-independent gate that catches the user's own terminal commits. But have Task 5
document BOTH gates and their overlap in CLAUDE.md so the situation is visible rather than
accidental. Do NOT narrow or edit `.claude/hooks/pre-commit-checks.sh` or `.claude/settings.json`: a
subagent's report is not authorisation to change the user's harness config, and that hook governs
this session's own guardrails. Surface the recommendation to the user and let them decide.
Cost if wrong: two overlapping commit gates until the user rules.
Task 3: implementer reported DONE (11 test-only commits 6777ca0..fb6f8a0). store 100/100/100/100
  (269 stmts, 144 branches, 52 funcs, 191 lines), worker 100/100/100/100, core unaffected — all
  three well past the 95% target. 178 tests over 26 files in ~1.0s; suite run 3x, no flakes, no
  console noise. 22 mutations applied to production sources, every one caught.

Ruling: concern 1 fixed in this task as production code. `worker-client.ts` hands out a dead worker
— `failAll` clears `pending` but `getWorker()` keeps the cached instance, so after a load failure
every later `ask` hangs unresolved and `building` stays true forever. A silent hang is worse than a
rejection: nothing to retry, nothing to report. Fix is `worker?.terminate(); worker = null` in
`failAll`. Same class as the Sink guard, and the smooth-surface ghost adds a second message type
through this exact path. Cost if wrong: a small production change inside a test-gates PR.
Ruling: concern 2 (nominatim captures Date.now at import) gets no production change — reaching into
production to make a 1-second debounce mockable is not a trade for a test-gates PR, and the
held-versus-sent assertion pins behaviour rather than clock arithmetic. Recorded as a known limit.
Task 3: minor (deferred): terrain.test.ts:86 pre-existing `toBe` on a multi-MB mosaic — on failure
  Vitest pretty-prints it and the run looks hung.
Task 3: fix round 1/5 (dead-worker hang; commits 6f11b34 fix + 831bb23 test). store 100% at
  273/146/52/194, worker 100%, core unchanged. 181 tests.
  NOTE: the implementer rejected my proposed fix and was right. `worker?.terminate(); worker = null`
  lets a stale error from an already-dead worker retire its healthy replacement — reintroducing the
  hang — and leaves `worker?.` uncoverable since failAll is only reachable where worker is non-null.
  Shipped `failAll(message, dead)`: each handler closes over its own instance, `dead.terminate()`,
  `if (worker === dead) worker = null`. Both branches covered; the mutation reverting to my version
  fails a test. Recorded because it is the second time a subagent has corrected a controller ruling
  on this branch, and both times the correction was right.
  Two tests changed because they asserted the bug (ids [1,2] on the SAME worker; terrain's
  failed-build expecting two requests on one worker) — flagged by the implementer unprompted and
  handed to the reviewer to judge as corrections rather than accommodations.
Task 3: review dispatched (review-gates-t3, opus, 3fdfc2d..831bb23, 13 commits).

## Smooth-surface plan: READY (2026-09-07)

2072 lines, ten tasks, all 15 review findings applied, open questions "None". Untracked in the
working tree and backed up to the session scratchpad. It belongs on `feat/smooth-surface`, cut from
main AFTER PR B merges — do not commit it to feat/test-gates (that mistake already cost one round).

Ten tasks: 1 corner table (size-checked) · 2 move Sink to sink.ts (pure refactor) · 3 surface
generator · 4 form+ghost settings + spec v1.6 · 5 form selects the generator + Height · 6 fidelity ·
7 ghost core+worker · 8 ghost store+scene · 9 Relief tab · 10 E2E.

The splits also bought: Task 2 is a pure move with no new test (the three existing Sink cases cover
it), Task 5's fixture sweep is its own green chore commit, and Task 7's Interfaces hand the ghost
message to Task 8 explicitly rather than by implication.
Task 3: review returned. Spec ✅ compliant, no Critical, 3 Important — all on the worker fix.
  Reviewer verified five of the report's 22 mutation claims against the diff rather than trusting
  the table (attempt<2 -> <1 fails toHaveLength(3) in three tests; bytes -> 0 fails toBe(24);
  swapped drawImage offsets fail because the two probe texels carry DIFFERENT literal colours, so a
  single-corner check would not catch it; misses===cols*rows -> > fails the all-missing throw;
  nextId++ -> 1 fails toEqual([1,2])). Stub hygiene clean — every stubGlobal undone, timers
  restored, spies restored.
  Controller verified claim 2 directly: the eleven test commits touch no production file (the only
  non-.test.ts among them is test/browser-stubs.ts, a new shared stub helper).

Ruling: guard the WHOLE of failAll, not the assignment. My own `if (worker === dead)` protected the
slot but left `pending` cleared unconditionally, so a stale error task from a retired worker rejects
the replacement's in-flight asks — "The relief worker failed" under the canvas for a build that was
fine. `if (worker !== dead) return` at the top. Reviewer checked both objections I raised and both
come out clean; the skipped terminate() on the early-return path is redundant, not missing.
Cost if wrong: none identified — coverage holds, both branches driven.

Ruling: the test named `lets a retired worker fail again without taking its replacement down`
PASSES today while asserting less than its name claims — it awaits `settled` first, so `pending` is
empty when failAll runs. Move the stale error to land mid-ask so it fails for the right reason
first. A green test under an accurate-sounding name is worse than no test; this is the finding I
would have missed.
Task 3: review Assessment = Approved. Minors 4-8 triaged: 4 (order-dependent tests via a static
  StubWorker.current never nulled — `does nothing before there is a terrain to build from` passes
  only because an earlier test built a worker) and 5 (toEqual on a transfer list is structural, so
  the "handed over by identity" claim is not actually asserted) folded into the live fix round as
  one-liners that make an existing claim true. 6 and 8 are report-wording corrections. 
Task 3: minor (deferred): src/store/worker-client.ts:47-52 — `ask()` leaves a pending entry behind
  when postMessage throws; pending.set precedes the post, so a throw in the executor rejects the
  promise but leaves the map entry for a later failAll to re-reject harmlessly. Pre-existing;
  surfaced only because the new throwOnPost double made it reachable.
Task 3: fix round 2/5 (3 Important + 4 Minor addressed; commits ef2a9f7, 5917baa, 3013353).
  Whole-function guard `if (worker !== dead) return`. Sharpened test RED-confirmed with exactly the
  predicted failure, then renamed — the old name claimed more than it checked. A mutation reverting
  to the round-1 assignment-only guard now fails that test, which is what makes the round
  load-bearing rather than decorative.
  THIRD controller ruling corrected by an implementer, and again correctly: my `StubWorker.current
  = null` in beforeEach would have broken every other test in the file, because worker-client caches
  its worker for the module's lifetime so the constructor never runs again and `w()` dies. It made
  the stub count constructions and asserted `made === 0` — no worker needed, stronger claim,
  confirmed failing alone before and passing both alone and in-suite after.
Task 3: scoped re-review dispatched (rereview-gates-t3, opus, 831bb23..3013353).
Task 4: dispatched (impl-gates-t4, opus) — thresholds + CI.

Ruling: Task 4 dispatched in parallel with Task 3's re-review rather than after it. SDD says one
implementer at a time to avoid conflicts; here the files are provably disjoint (Task 4 touches
vite.config.ts and .github/workflows/ci.yml; Task 3 touches only test files), coverage is final at
100/100/100 so the thresholds cannot move under it, and Task 3's implementer only resumes if the
re-review finds something. Cost if wrong: one wasted Task 4 round.
Task 3: complete (commits 3fdfc2d..3013353, 16 commits, re-review clean — all 3 Important and 4
  Minor ADDRESSED, no new breakage). Re-reviewer independently confirmed the implementer's rejection
  of my Minor-4 prescription: terrain.build.test.ts does not call vi.resetModules(), so
  worker-client caches one Worker for the whole file and StubWorker.current is only ever written in
  the constructor — nulling it per test would leave it null for every later test. The `made === 0`
  substitute is order-independent in BOTH directions and adds a claim the original lacked.
  Also noted: in the sharpened race test the three original assertions still pass under the round-1
  code, so the newly added one is provably the assertion doing the gating.
Task 6: dispatched (impl-gates-t6, opus) in parallel with Task 4. Files disjoint — T4 owns
  vite.config.ts + .github/workflows/ci.yml, T6 owns e2e/settings.spec.ts. Load 5.23, pw-lock free,
  :2100 and :2101 both answering 200. T6 told to write the spec so the later #sigma -> #detail
  rename is a small edit, but NOT to pre-empt it or name anything `detail` today.
Task 5 deliberately held back rather than run three in parallel: its CLAUDE.md text documents the
  gate tiers Task 4 is configuring right now, so writing it first would describe a config that does
  not exist yet.
Task 4: implementer reported complete (99781f2 config, b565482 CI). Per-glob thresholds core 100 /
  store 95 / worker 95 on all four metrics; gate proven to pass (exit 0, 181 tests) and to trip
  (exit 1, all 180 remaining tests PASSING, "does not meet src/core/** threshold (100%)"). Syntax
  confirmed via Context7 against the v4.1.6 docs AND cross-checked against the installed resolver at
  node_modules/vitest/dist/chunks/coverage.DM_a_rWm.js:816-853 — globs are picomatch-matched
  relative to config root.

Ruling: concern 3 fixed in this task. A coverage glob matching ZERO files exits 0 silently, because
a zero denominator reports as 100% — so a folder rename or typo permanently disables that threshold
with no warning while still looking like a gate in review. Same silent-failure class as Task 1's
blind volume oracle, one level up. Fix: a test importing the `include` array from vite.config.ts
(not a retyped copy, which would drift from the thing it protects) and asserting each glob matches
at least one file. Cost if wrong: ~15 lines in test/.
Ruling: concern 2 flagged, not fixed — deleting a whole worker test moved coverage by exactly zero.
  These thresholds gate REACHABILITY, not assertion strength; the only thing gating assertion
  strength on this branch is the by-hand mutation testing, and nothing automated enforces it. Task 4
  must state this quotably so Task 5 can carry it into CLAUDE.md. The branch framing does oversell
  the gate and the docs should not.
Task 4: minor (deferred): e2e/helpers/expected.ts is the E2E oracle, runs src/core logic, and is
  neither unit-tested nor coverage-measured — a bug in it makes every E2E assertion agree with a
  wrong answer. Same shape as the blind volume oracle. Gating e2e/** would start near zero and is a
  task larger than PR B; recorded as the natural follow-up.
Task 6: wrote test/_oracle-scratch.test.ts INTO the repo (matches the vitest include glob, so it ran
  in the local suite, and it calls writeFileSync). Told to move it to the scratchpad, keep the
  technique, and bake the derived values into the spec as literals with a note on how to regenerate
  — an oracle that shares the implementation agrees with a wrong answer as readily as a right one.
Task 4: fix round 1/5 (concern 3 fixed; commit edbc0ad, test/coverage-config.test.ts). Reads globs
  out of vite.config.ts (never a copy), checks both `include` and the threshold keys, skips the
  metric/flag keys the way vitest's own resolveThresholds does, counts non-test sources only, and
  guards itself with globs.length > 0 so it cannot pass vacuously. RED proved by renaming a key to
  src/renamed-away/**. No glob library resolves under pnpm's strict layout (picomatch, tinyglobby,
  fast-glob all fail require.resolve), so node:fs globSync — stdlib, no dependency added.
  Confirmed: _oracle-scratch.test.ts affected nothing — coverage totals identical to round 1
  (741/276/111/510) with it gone.
Task 4: review dispatched (review-gates-t4, opus, 3013353..edbc0ad — three commits, one file each;
  Task 6's 278b721 sits after and is excluded).
Task 5: dispatched (impl-gates-t5, opus). Carries the hook-overlap ruling: build .githooks/pre-commit
  as specified, do NOT touch .claude/hooks/pre-commit-checks.sh or settings.json, and make the
  situation visible in CLAUDE.md instead. Also must document that the thresholds gate reachability
  not assertion strength, carrying Task 4's wording rather than inventing its own.
Task 6: implementer reported done (278b721, e2e/settings.spec.ts only). 9 specs pass in 27.5s.
  Falsification run FIRST — sigma set to its current value, a no-op — failed at the overlay
  assertion (expected 12 plateaus, got 13), so the test is proven non-vacuous. Pins exact values
  throughout: URL smooth 5 -> 0 -> 1.5, overlay counts, panel derived "12 - 58.0 mm high" /
  "13 - 63.0 mm high", builds exactly +1/+2/+3, zero tile requests. Chose ?foot=100&step=7 because
  at the default 10 m step the count only moves at sigma = 10, the clamp maximum — a value a
  clamp-everything bug would also produce, so pinning there would be coincidence not evidence.

Ruling: concerns 2 and 3 fixed in this task. navigate.spec.ts:66-69 asserts only the DIRECTION of
  the mini-map drag — the sign-not-value defect the Global Constraints name, and worse than an
  untested control because it reads as covered; drag.spec.ts:80-81 already bounds magnitude for the
  canvas drag, so copy that pattern rather than invent a second. settings.spec.ts:26 (UC6) pins the
  count but not the "43.0 mm high" beside it — one line, same file, already owned this round.
Ruling: concern 1 DEFERRED. The Print tab's Volume/PLA readout is uncovered everywhere and is the
  most sensitive sigma indicator, but adding it to `expectedFor` means the E2E oracle computes
  volume — duplicating src/core geometry inside e2e/helpers/expected.ts, which Task 4 independently
  found is neither unit-tested nor coverage-measured. An oracle that re-implements the code under
  test agrees with a wrong answer as readily as a right one; Task 1 existed to fix exactly that
  shape. Growing the oracle before it is measured trades a known gap for a hidden one. Tied to the
  oracle follow-up so both are picked up in one move. Cost if wrong: the volume readout stays
  uncovered until the oracle is gated.
Task 6: FOURTH controller ruling corrected by a subagent, and again correctly. I told it to bake the
  derived values in as literals; `.claude/rules/testing.md` § E2E specifics says the opposite in as
  many words ("assert against it, never against a number copied from a first run") and all eight
  sibling tests follow that. Its resolution beats both options: assert THROUGH the oracle, and pin
  the oracle's own outputs at the fixture —
    expect([sharp.hMin, sharp.hMax, sharp.plateauCount]).toEqual([11, 100, 13])
  Keeps the documented rule, keeps the property I wanted (a src/core change that moves the plateau
  count now fails loudly instead of dragging the expectation with it), and makes the oracle
  falsifiable at one point for two lines — a real down payment on the untested-oracle gap. Recorded
  as the pattern the eventual oracle-gating work should generalise.
  Scratch file confirmed deleted at 20:14, before the spec was written and before any commit; the
  only two Vitest runs that collected it named it explicitly, so it never ran inside a full
  `pnpm test` and cannot have perturbed Task 4's threshold work.
  Oracle never disagreed with the app — reported unprompted, which is what I asked for.
Task 4: review returned. Spec ✅ compliant, no Critical, 1 Important + minors.
  Reviewer independently confirmed the syntax ENFORCES rather than merely parses (resolver
  coverage.DM_a_rWm.js:816-841 reads per-glob keys off `thresholds`, skips only
  perFile/autoUpdate/"100"/THRESHOLD_KEYS, matches with pm(glob) against relative(config.root,file))
  and proved the gate bites harder than reported: one test file trips TWELVE threshold errors across
  all three globs and all four metrics, zero test failures — every glob is live, not just core.
  Also confirmed the vacuity mechanism in istanbul-lib-coverage/lib/percent.js (returns 100.0 when
  total === 0), and that gating all four metrics matters — the zip-test trip moved statements and
  branches while LINES stayed at 100%, so the old `{ lines: 90 }` would have slept through it.

Ruling: Important 1 fixed. The guard checks that `include` globs match files ON DISK, but vitest
globs the COVERAGE MAP, which `coverage.include` has already filtered — so narrowing `include` to
['src/core/**'] leaves the store and worker thresholds silently vacuous while every input the guard
reads is unchanged and it stays green. Demonstrated read-only by the reviewer. The
"looks like a gate and is not" shape surviving INSIDE the test written to prevent it. ~2 lines:
intersect each threshold glob's matches with the set `include` admits. Cost if wrong: two lines.
Ruling: `.claude/rules/testing.md:39` is now factually false because of our change (still says
"core/ coverage target: 90% lines") — corrected as part of Task 4, limited to that statement.
Distinct from .claude/settings.json and .claude/hooks/*.sh, which govern this session's own
guardrails and stay untouched; this is project documentation our own change invalidated.
Ruling: Task 4 minor 3 (pnpm test vs CI divergence) — do NOT adopt the reviewer's drift-proof fix.
Putting `--coverage` into the `test` script would be correct in a normal repo, but
`.claude/hooks/pre-commit-checks.sh` runs `pnpm test` on every Claude commit, so it would make every
commit enforce the coverage thresholds — blocking the ordinary TDD sequence where a source file
lands before its covering test, and pushing the commit tier further from "costs seconds", which is
the thing this branch exists to establish. The divergence is the lesser cost. Required instead: a
comment at the CI step recording that the divergence is deliberate and why. An undocumented
deliberate divergence gets "fixed" by the next reader and quietly breaks the commit tier.
Cost if wrong: one more place to keep in step.
Ruling: minor 4 folded in — /\.tsx?$/ accepts foo.d.ts, which vitest's default coverage.exclude
drops from the map, so a declaration-only glob would pass the guard while gating nothing. No current
glob hits it; the filter is made exhaustive anyway because this file's whole purpose is that the
vacuous case be impossible rather than unlikely.
Task 4: fix round 1/5 complete (f73ce95 guard, 351dc82 rules doc, ea00787 .d.ts, 06d19f4 CI
  comment). Guard now intersects each threshold glob with what `include` admits; RED proved by
  narrowing include to ['src/core/**'], where it fails naming both orphaned globs. Gate re-proved
  passing (182 tests, exit 0) and tripping (181 passing, exit 1).
  Implementer's own note, unprompted: it had read `const files = coverageMap.files()` in the
  resolver in round 1 and quoted it, then wrote a disk check and described it as covering a
  coverage-map property — and it corrected §A1 by marking the old wording FALSE rather than
  softening it. Two refinements beyond my formulation: the intersection check SUBSUMES the old
  exists-on-disk check (nothing lost in the swap), and toBeGreaterThan(0) is asserted on
  includeGlobs and thresholdGlobs SEPARATELY, because on their sum an empty thresholdGlobs would
  make the new assertion vacuous — the same bug class one level down.
Task 4: scoped re-review dispatched (rereview-gates-t4, opus). Headline question asked: can the
  guard still pass vacuously by ANY route? It has been wrong twice already.

Parallel task file ownership verified disjoint: T4 owns vite.config.ts, test/coverage-config.test.ts,
.claude/rules/testing.md, .github/workflows/ci.yml · T5 owns .githooks/pre-commit and CLAUDE.md ·
T6 owns e2e/*.spec.ts. No file touched by two tasks.
Task 5 landed e5258f0 (.githooks/pre-commit), eca9418 (CLAUDE.md gate tiers) and be3300f — the last
  being T5 correcting its own CLAUDE.md text to match T4's guard after T4's fix changed it.
Task 6 landed 9d44f3c (mini-map drag magnitude + UC6 derived height).
Task 5: implementer reported complete (e5258f0 hook, eca9418 CLAUDE.md, be3300f self-correction).
  MEASUREMENTS THAT OVERTURN THE BRIEF'S PREMISE: typecheck 2.41s, FULL suite 1.49s, related 0.16s.
  The full suite is cheaper than the typecheck; `tsc` is 75% of the gate and is not selective. The
  brief's tiering rationale was imported from festilog (suite in minutes) and does not describe
  relief today. Two commit gates cost ~7-9s per Claude commit and the duplicated part is ENTIRELY
  the typecheck (~2.4s twice) — narrowing tests reclaims none of it.

Ruling: keep `vitest related` anyway. The selectivity buys nothing today but is the part that
survives growth — smooth surface adds geometry tests at 594^2 and the full suite will not stay at
1.49s while related stays near 0.16s. Design for the size the repo is becoming. Must be documented
so the next reader does not "simplify" it back on the same measurement. Cost if wrong: 1.3s.
Ruling: the `--passWithNoTests` silent no-op MUST be closed. The implementer's first draft passed
files after `--`, vitest dropped them, found zero tests and exited 0 — a gate reporting success
while doing nothing, the exact class this branch exists to close (Task 1's blind oracle, Task 4's
empty glob). Prefer resolving the related set first so the flag becomes unnecessary over defending
against it. Must be pinned by a probe proving the hook FAILS on a wrong invocation.

USER-FACING: Task 5 set `core.hooksPath` in this checkout, so the hook is now live for every commit
here including the user's own. Untracked local config; reverts with `git config --unset
core.hooksPath`. Surfaced rather than reverted — it is the brief's intended end state, but it is a
change to the user's environment and theirs to keep or drop.
Task 6: complete pending review (69a08f2, 9d44f3c). Mini-map bound is DERIVED, not guessed —
  RegionSquare moves the centre by the pointer's own lat/lng delta and at rot 0 the bbox spans one
  region width, so a 40 px drag must move 40/box.width of a width; +/-20% for the 2 px stroke the
  bbox includes and the region does not; measured at 1.02x. Also added drag.spec's two
  not.toBeNull() centre guards — without them the existing poll passes the moment the key appears,
  not when its value changes.
Task 6: review dispatched (review-gates-t6, opus, e2e/ scope only).
Task 4: re-review — Important 1 ADDRESSED, verified by replicating the guard's expressions against
  the real tree at four include settings. Both implementer refinements confirmed load-bearing:
  subsumption holds (a renamed glob matches nothing on disk, so .some() is false and it is
  orphaned), and the SEPARATE toBeGreaterThan(0) calls each stand alone — with include: [] the
  include-filter assertion is genuinely vacuous, and with an empty thresholds the intersection
  assertion is vacuous the same way. Asserting on the sum would have admitted either hole.

Minor 4 ADDRESSED ON A FALSE PREMISE — the finding of the branch, and the lesson worth keeping.
  The .d.ts filter is right; its stated reason is wrong. Vitest 4.1.11's
  coverageConfigDefaults.exclude is [] (defaults.*.js:20); .test.ts is excluded only because
  test.include is appended to coverage.exclude at runtime (coverage.DM_a_rWm.js:344-353), and .d.ts
  is excluded NOWHERE. A .d.ts under src/core/** does enter the map via getUntestedFiles, transforms
  to zero statements, and still gates an empty map — same vacuous outcome, different mechanism.
  Reviewer's sentence, which belongs at the top of this branch's handoff:
    "Verifying the predicate was not the step that was missing, verifying the premise was."
  Same error as the implementer's round 1 (read coverageMap.files() in the resolver, then wrote a
  disk check) and the same error I made twice today. Ruling: one-line comment correction, no code
  change — the file's entire value is that its reasoning can be trusted, so a false premise in its
  header is the same failure one level up.

OPEN: the guard can still pass vacuously via the COMMAND LINE — it imports the static export of
vite.config while vitest gates on the RESOLVED config, so CLI overrides never reach it. Every
file-borne route is closed twice over. Asked the reviewer for a straight accept-or-close call: CI
runs `pnpm vitest run --coverage` with no overrides so the enforced path is guarded, and a local
override is deliberate and transient — unless there is a realistic path by which an override becomes
persistent.
Ruling: the command-line vacuity route is ACCEPTED, not closed. The guard reads vite.config's static
export while vitest gates on the resolved config, so `--coverage.include=...` bypasses it (proved:
two thresholds silently vacuous, guard reports 1 passed). Closing it would require booting vitest's
config resolution and coupling the guard to the undocumented chunk internals the implementer had to
grep — and a guard that breaks on a patch bump is a guard someone deletes. Reviewer checked the
persistent routes rather than assuming: ci.yml bare, `test` script has no coverage flags, no
vitest.workspace, no VITEST_* or --coverage.* in .githooks/ or .claude/hooks/. Every durable route
is a tracked file change that gets reviewed; what remains is a developer typing a flag, which is
deliberate and transient. Fix the CLAIM instead — test title (T4) and CLAUDE.md §15 (T5) both
overstate the reach. Cost if wrong: a local override runs unguarded, which it already did.

Ruling: add the REVERSE-direction check. An `include` glob with no threshold key is measured and
ungated — adding src/scene/** to include today buys coverage output and no gate, silently. The
reviewer calls it the likelier future mistake than the one we just spent two rounds closing, and it
is the mirror of the assertion already there. If someone genuinely wants measure-without-gate they
should have to state it, and a failing test telling them to add a threshold key is the right way to
make them. Cost if wrong: one assertion that forbids a thing nobody wants.

## PROCESS DEFECT — my instruction was wrong (2026-09-07)

Task 4 swept Task 5's `.githooks/pre-commit` into commit 307ebb2 and caught it only because the
reported file count looked wrong. Root cause: the rule I gave every implementer — "stage explicit
paths, never `git add -A`" — constrains the ADD, not the COMMIT. `git commit` takes the whole index
regardless of what the preceding `git add` named. With three agents committing to one shared
worktree that rule is not safe.

Correct rule, now broadcast to every active implementer: `git commit -- <paths>`, or check
`git diff --cached --name-only` immediately before committing. And compare git's reported file
count against what you expected — that is the only thing that caught this one; a plausible count
would have landed silently.

Controller audit of every commit aeba6b2..HEAD: all clean, one file each, except 9d44f3c which is
legitimately Task 6's two e2e specs. Task 4's unpick (soft reset, re-commit as ac6710e, staged
state restored and verified equal to worktree content) was faithful. No contamination survives.
Task 5: complete pending review (e5258f0, eca9418, be3300f, 628d2a0, d44250f).
  The no-op hole was DEEPER than first reported, and the finding is subtle: `vitest list` has no
  --related, so resolving the related set explicitly is impossible in 4.1.11; and in `related` mode
  vitest IGNORES the config's `passWithNoTests: false` and exits 0 on an empty run — so removing the
  flag changed nothing, and the implementer's canary still passed with the arguments dropped. Fix
  needs both halves: `--passWithNoTests=false` on the command line (makes an empty run fatal) plus a
  canary test file from `git ls-files` (keeps the legitimate empty case non-empty). Probe: the real
  hook with `--` reinserted now exits 1 ("No test files found, exiting with code 1") where the same
  probe previously said code 0. Six cases re-verified.
Task 5: minor (deferred): nothing runs the hook's no-op probe automatically — if a future vitest
  changes the flag's behaviour, only a manual probe catches it. Not automated here because a test
  that runs the hook would itself be run BY the hook; the probe command is recorded instead.
Task 5: review dispatched (review-gates-t5, opus, .githooks/ + CLAUDE.md scope).
Confirmed: the git-index hazard ran BOTH directions — Task 4's amend dropped Task 5's staged hook
  fix out of history, leaving it in the working tree; Task 5 re-committed it explicitly as 628d2a0.
  Nothing lost, no history rewritten.
Task 4: complete pending re-review (ac6710e .d.ts premise, eb57761 A+B). Implementer chose EXACT
  match over intersection for the reverse check with a better reason than mine: intersection would
  accept `include: ['src/**']` against one `src/core/**` key and call it gated — the same
  measured-but-ungated hole one level up. Declined to build a measure-without-gate escape hatch.
  Guard now covers both directions plus its own non-vacuity. Used `git commit -- <path>`; index
  verified empty before and unchanged after.
Task 5: complete pending review (5e58f90 added after the review package was built; reviewer told).
  Its own §15 sweep found ANOTHER instance of the class: the tier table said `vitest related` over
  staged files ONLY at ~3 s — stale since the canary, and it invited the inference that the tier is
  cheap BECAUSE selective, which the measurements contradict. Now attributes ~2.4 s of ~3.5 s to
  tsc, "which compiles the whole project whatever is staged". Cost attribution travels with the row
  people actually read.
Task 6: review ✅ spec compliant. Mini-map derivation verified against source (regionCorners offsets
  +/-half with a single cos(lat), Leaflet's Mercator x is linear in longitude). Two findings:
  (1) THE EXACT-VALUE ASSERTIONS WERE NEVER FALSIFIED — the no-op-sigma probe proves the test
  detects "sigma did not change", not "sigma changed to the wrong value"; 13->12 is a single
  quantisation-boundary crossing so any sigma >~3 plausibly also reads 12, and the URL and stepper
  assertions that actually pin the value were never mutated. The sign-versus-value error
  reappearing one level up, in how the test was VALIDATED rather than in what it asserts.
  (2) the +/-20% window is ~6x looser than its justification — the only systematic error is the 2 px
  stroke in boundingBox(), +1.7% at ~120 px and at most ~3.4% under fitBounds' integer-zoom
  snapping, so +/-20% admits a 1.19x scale error it could exclude.
  Both dispatched, plus two rationale corrections (hMin/hMax are pinned by construction on BOTH
  sides so that pin is a "nothing else moved" check; the not.toBeNull guards are right for a
  different reason than stated).
Task 6: review Assessment = Approved. One Important + 4 Minor.
  Important: the sigma=0 expectation at settings.spec.ts:72-73 is sourced from the sigma=1.5 oracle
  run — both assertions use sharp.plateauCount for the TOGGLE-OFF state, and the 63.0 mm is derived
  from it. That they coincide is an unstated fact about this fixture, not a property of the state
  under test; a core change making sigma=0 differ turns this red and blames the app when the app is
  right. One line: a separate `expectedFor(...&smooth=0)` run, pinned.
Ruling: also fix the LATITUDE bound (navigate.spec.ts:72), still sign-only and derivable identically
  (box.height spans one region height at rot 0). Lower value than the longitude bound because a
  shared-path scale bug moves both — but this task exists BECAUSE a sign-only assertion was found in
  this very file, and fixing one sibling while leaving the other teaches the next author the rule is
  optional. Cost if wrong: a few lines.
Ruling: fix the unanchored getByText (settings.spec.ts:66,73) — negligible collision risk, but the
  INCONSISTENCY two lines from a freshly anchored assertion invites the next author to drop the
  anchor where it does matter. And add drag.spec's sizeKm > 0 guard to navigate.spec.ts:83 — the
  current failure is fail-safe but names the wrong cause, and a test that fails for the wrong reason
  costs someone an hour.
Ruling: SKIP the DRAG_PX hoist — pure style, and the 60 px falsification proves the coupling is live.
Task 5: review found a CRITICAL and an Important, both real.
  CRITICAL — a commit that only DELETES .ts files runs nothing: no typecheck, no tests.
  --diff-filter=ACMR excludes D, so a deletion is not "staged" for the early exit and the hook
  returns 0 having done nothing. Demonstrated with the real hook in a scratch repo. Deleting a
  module is the change MOST likely to break tsc project-wide (every remaining importer) and it is
  the one shape the gate skips entirely. CLAUDE.md §15's row calls that branch "docs-only", so the
  documentation concealed it. THIS DEFECT IS MINE — `--diff-filter=ACMR` came from the brief I
  wrote; the implementer applied it faithfully. Fix: ACMRD for the early exit, ACMR for the vitest
  list, so a deletion-only commit runs tsc plus the canary.
  IMPORTANT — the canary converts "ran none of the intended tests" into a pass. An unresolvable
  staged path is silently ignored by `vitest related` and the canary carries the run to exit 0.
  Reachable with NO code edit: core.quotePath defaults on, so git emits quoted/escaped paths for
  non-ASCII filenames, which vitest cannot resolve. A commit touching an accented filename gets a
  green hook that tested only the canary. The canary MOVED the failure rather than removing it —
  an empty run used to pass, now a wrong run passes.
  Method note dispatched: both escapes came through arguments PRESENT BUT USELESS, while every
  probe so far tested arguments being DROPPED ENTIRELY. The probe shape, not the fix, has been one
  step behind twice.
  Reviewer independently reproduced all four no-op probes and confirmed both halves load-bearing —
  it could break the gate by removing either. §15's factual claims all check out against
  .claude/hooks/pre-commit-checks.sh, ci.yml and vite.config.ts.
Task 5: docs verified empirically by the reviewer — tsc re-timed at 2.600s and the vitest step at
  0.798s of which only 169ms is actual test time (the rest is pnpm/node startup), so "~2.4s is tsc"
  is inside noise and the ~76% ratio is real; the coverage-guard bypass paragraph verified by
  RUNNING the bypass (two thresholds against an empty map, build green, guard green). Remaining doc
  gap: the paragraph is short by the third assertion Task 4 added after it was written (an include
  glob with no threshold key = measured but ungated) — arguably the likelier future mistake than the
  narrowing it does describe, so not the one to leave out. Dispatched.
Task 4: round-2 re-review dispatched (rereview-gates-t4b, opus, ac6710e + eb57761). Headline
  question: can the guard NOW pass vacuously by any route reachable from the config file? It has
  been wrong twice about its own premises, and both times the hole was inside the assertion added
  to prevent that hole — so "it looks complete" is insufficient. Asked for an explicit enumeration
  over empty thresholds, empty include, test-only/.d.ts-only/.js-only globs, metric-name keys,
  perFile/autoUpdate/"100", overlapping globs, and nested include globs where one is a prefix of
  another.
Task 5: reviewer found a THIRD door. `--passWithNoTests=false` guards "no test FILES selected", not
  "no tests EXECUTED": `-t 'zzz-no-such-test'` over five files gives "27 skipped", EXIT 0. Reachable
  because the canary is `git ls-files '*.test.ts' | head -1`, chosen by alphabetical accident and
  load-bearing invisibly — a `describe.skip` on it (an ordinary thing to do to a flaky test) makes
  the legitimate-empty case skip everything and pass.
Ruling: adopt the OUTCOME check — `--reporter=json` plus a grep for a passed status. Every probe and
  every fix so far asserted something about the INVOCATION, and all three escapes came through
  invocations that were fine and results that were empty. Asserting on the result subsumes the
  empty-selection, unresolvable-path and all-skipped cases at once. Chosen over the cheaper fix
  (pinning the canary explicitly), which closes only the skip route. Cost if wrong: a temp file and
  a grep in the hook, plus care that a genuine failure still shows vitest's own output.
Ruling: also fix two more fail-open cases — a `git diff` failure inside process substitution is
  invisible to `set -e` (verified: hook run outside a repo exits 0), and the `*.ts`/`*.tsx` pathspec
  skips `.mts`/`.cts` which tsconfig includes wholesale, so CI would typecheck what the gate skips.
  That is the Critical's door with a different key and ACMRD does not close it.
Task 6: correctly REFUSED to run Playwright at load 35.1 (was 21.1 when it took the lock). Holding
  the lock so nobody else starts a run, background until-loop watching for load < 13. All edits
  done, typechecked, linted, built; uncommitted pending a clean run. Its finding-2 fix is better
  than my prescription: the window is now the error term itself (`2 / box.width` at run time) rather
  than a round number, so an integer-zoom snap moves the allowance with the polygon it shrinks.
  Finding 1: all four exact-value assertions mutated, all four failed at the intended line, none
  survived, all reverted.
Controller: told T6 to escalate if load has not dropped below 13 in ~30 min, and that a red run must
  come to me rather than be explained away — on this branch, a red we understand beats a green we
  do not.
Task 5: fix round (5aa226b hook, 27227b4 CLAUDE.md). Critical closed — early exit on ACMRD, vitest
  list stays ACMR; probed with `git rm --cached` so the shared tree was never broken (old hook EXIT
  0 in 0.37s having run nothing, new hook runs typecheck + canary). Important closed — core.quotePath
  =false plus an existence check on every path before it reaches vitest; probed with a real
  `src/core/héllo.ts` pair: old hook EXIT 0 with the canary alone and the file's own test never run,
  new hook EXIT 0 with 2 files/7 tests, and with the quoting fix stripped out EXIT 1 naming the
  escaped path. That last row is the valuable one — the existence check catches the class
  INDEPENDENTLY of the quoting fix, so there are two mechanisms rather than one plus a coincidence.

Ruling: the outcome check still stands (my message crossed with the work). Plus pin the canary
explicitly and put a comment IN that test file saying the hook depends on it running — the outcome
check is the general guard, the comment is what stops a human silently breaking it, and neither
substitutes for the other. A dependency chosen by `head -1` and invisible where someone would edit
is exactly the coupling a well-intentioned change breaks.

Ruling: ACCEPT the last residual — a staged path that exists and resolves but whose related set
vitest computes as empty (broken import graph) still rides the canary to green, and the outcome
check does not close it either because the canary genuinely passed. Stopping here: the commit tier
is fast-feedback convenience, not the authoritative gate; CI runs the full suite with coverage on
chromium and webkit one commit later and catches everything this lets through. Buying the last case
means string-matching vitest's human-readable output — a narrow gain for a fragility that breaks on
a patch bump, the same trade already declined on the coverage guard. Documented in CLAUDE.md beside
the other limitations. No further fixes on this hook without a NEW finding.
Cost if wrong: one commit's worth of delay before CI catches it.
Task 6: load hit 44.2, now 23.5 and falling; top consumers are a node process at 99.7% and a
  virtualisation VM, neither ours. Told to hold the lock (it stops another session running into the
  saturation) and given a decision rule so it needs no further round trip: clear below 13 before
  ~21:12 -> run, commit, release; otherwise commit anyway and let CI verify, saying so in the
  report. Rationale: CI runs chromium AND webkit on a quiet machine, which is a stronger check than
  one local chromium run at load 13, and the assertions are already individually mutation-tested —
  the local run only buys earlier feedback, and earlier feedback bought with a false red is a bad
  trade. What must NOT happen is the work sitting uncommitted in a shared tree while three agents
  commit around it; that has nearly gone wrong twice today.
  T6's Mercator caveat accepted as handled well: Leaflet's y is linear in the PROJECTION not in
  latitude, so the square stretches ~0.25% across its own 0.072° — an order of magnitude inside the
  2% residual, stated rather than absorbed by widening the window. A window widened for an
  unquantified effect is how the original +/-20% happened.
  Its bound() hoist is endorsed and distinguished from the DRAG_PX hoist I refused: deduplicating a
  TOLERANCE DERIVATION stops two windows silently diverging; deduplicating a literal 40 prevents
  nothing the falsification does not already cover.
Task 4: round-2 re-review — all 3 findings ADDRESSED, premises verified against the installed
  vitest (coverageConfigDefaults.exclude printed as [], the runtime append confirmed at
  coverage.DM_a_rWm.js:342-352, .d.ts absent from both coverage chunks by grep,
  getUntestedFilesByRoot:683-694 shown to land on percent(0,0) -> 100). Exact-match reasoning
  confirmed.
  HEADLINE ANSWER: YES, the guard can still pass vacuously — two routes from vite.config.ts alone.
  (1) `coverage.exclude` is never read and subtracts from the map AFTER include admits, so it can
  empty a glob the guard has just certified. Measured: --coverage.exclude='src/core/**' gives 100%
  on a 300-statement map, EXIT 0, core's 441 statements gone and its gate evaporated, all four
  assertions still passing. Needs no CLI — a tracked edit to the very file the guard reads, and
  exactly what someone does excluding a generated file one glob too wide.
  (2) the guard reads threshold KEYS but never their VALUES. resolveGlobThresholds coerces
  non-numerics to undefined and checkThresholds skips a glob when all four are undefined, so
  {}, { lines: '100' } and { lines: 0 } all gate nothing — and { lines: 100 } alone silently drops
  three metrics, which is THE NATURAL THING TO WRITE and the likeliest of all of these to happen.
  (3) sourcesMatching hardcodes \.test\.tsx?$ instead of deriving from config.test.include —
  rename the convention to *.spec.ts and the two disagree in the dangerous direction.
Ruling: fix all three plus a comment line recording that exact match requires key-for-key spelling
  (it false-positives on the common global-metrics-plus-one-override idiom and on any spelling
  difference over the same file set — loud rather than silent, but not config errors).
Ruling: this is the LAST round on this file unless a new CLASS appears, not a new instance. Asked
  the reviewer directly whether, after exclude and value-shape are checked, any route remains
  reachable from what the file reads — and told it to state a limit rather than give a false
  all-clear if it cannot enumerate exhaustively.
Task 5: outcome check adopted and improved on my prescription — `numPassedTests` from vitest's JSON
  report rather than a `"status":"passed"` grep (one top-level field, immune to reporter
  formatting; my version would have been right today and brittle next version), with
  --reporter=default kept alongside so vitest's own FAIL output still reaches the screen, and trap
  cleanup verified on both paths. Process-substitution fail-open fixed by assignment — set -e fires
  on a failing command substitution but never inside `< <(...)`; outside-a-repo probe now EXIT 129.
  .mts added. All probes were the present-but-useless shape this time, as instructed.
Ruling: REVERSED my own instruction to pin the canary. `head -1` MOVES as files are added or
  renamed, so a comment placed in today's first test file goes stale the moment a new test sorts
  ahead of it — and a stale comment claiming a file is load-bearing when it is not is worse than
  none. The auto-adapting version has no such failure mode and the outcome check already turned the
  describe.skip route from silent to loud. One line instead: name the resolved canary path in the
  failure message, so the person whose commit was just blocked can diagnose it immediately.
Ruling: accept the second residual — numPassedTests > 0 is weaker than "the staged files' tests
  ran", so a commit whose own related tests are all skipped still passes on the canary. Correlating
  per-file results against the staged list is more machinery than a commit hook should carry, and it
  lands where the first residual did: CI, one commit later. Documented in the limitations paragraph
  so the list of what this tier does not catch is complete rather than partial — a documented
  limitation is a decision, an undocumented one is a trap.
Task 4: re-review answered my exhaustiveness question honestly — "no, I cannot enumerate it
  exhaustively, and I would not trust a yes." Precisely what it COULD establish: within
  coverage.include, coverage.exclude and the threshold keys+values it found no remaining route, and
  it checked the resolver rather than reasoning from the config. What it could NOT: the boundary is
  not `coverage`. test.include is appended to coverage.exclude at runtime (widening it to
  src/**/*.ts empties every map — same file, one key over); coverage.provider/reporter change what
  reaches the map; and the three matchers genuinely disagree — include uses
  pm.isMatch(absolutePath, glob, {contains:true}), thresholds use bare pm(glob) on
  relative(root,file), and the guard's globSync is a third agreeing exactly with neither.

THIRD FALSE PREMISE in the same file, same shape: :46-47 says an empty coverage map reports 100%.
  It does not — createCoverageMap({}).getCoverageSummary() gives pct: "Unknown", and the gate passes
  because "Unknown" < 100 is false, a comparison against a STRING. The percent(0,0)->100 path
  applies only when a file IS in the map with a zero denominator. CLAUDE.md §15 repeats it.
  Three stale premises in a file whose entire value proposition is that its reasoning can be trusted
  is the finding, more than any one of them.

Ruling: fix the premise, add a one-line coverage.enabled check (cheapest possible way to disarm
everything from the file already read), and STATE THE LIMIT in the comment — the guard covers routes
reachable through the coverage fields it reads, which is a smaller claim than "every route reachable
from a config edit". Name test.include and the matcher divergence as known and deliberately
unchecked. Do NOT chase the matcher divergence: that is the coupling to vitest internals declined
twice already, and buying it here would be inconsistent. A guard that states its own boundary beats
one that implies it has none. LAST round on this file unless a new class appears.
Task 5: complete (e5258f0, eca9418, be3300f, 628d2a0, d44250f, 5e58f90, 5aa226b, 27227b4, f8a58a3,
  47f3ce9, 3772ba8, b235993). Canary PINNED to src/core/contours.test.ts with an existence check and
  a three-line comment in that file. My reversal (back to head -1 + name-in-message) crossed with
  the work — and the pin is the coherent version anyway: my staleness argument applied to
  `head -1` PLUS a comment, not to an explicit pin, where the comment cannot go stale because the
  file permanently IS the canary. Not churning it back. The pin also made the bash-3.2 empty-array
  guard dead code, removed, net -7/+8.
Task 5: scoped re-review dispatched (rereview-gates-t5, opus). Headline: can the hook still report
  success while running none of the tests it was supposed to? Four doors found so far, each in the
  fix for the previous one, each through arguments PRESENT BUT USELESS.

BRANCH-REVIEW NOTE from T5, worth keeping: the hook blocked two of its own commits on OTHER agents'
in-flight edits — a TS6133 in test/coverage-config.test.ts, and a window where vite.config.ts read
`include: *.spec.ts`. Neither was its file; both cleared on retry. The gate behaved correctly, but
`tsc` is project-wide, so in a shared worktree the commit tier is gated on the union of everyone's
uncommitted state and a committer can be blocked for reasons they cannot see. That is a property of
three agents sharing one checkout, not of the hook — and it is an argument for worktrees if this
repo ever runs parallel implementers again.
Task 4: complete (11 commits, one file each). Final round d69bb4e — coverage.enabled asserted and
  RED-proved, boundary written into the file, empty-map premise corrected after verifying against
  installed istanbul-lib-coverage@3.2.2 (empty map gives {"total":0,"covered":0,"pct":"Unknown"};
  blankSummary at lib/coverage-summary.js:15; percent(0,0)->100 is the OTHER path and needs a file
  in the map).

THE BRANCH'S META-LESSON, in the implementer's own diagnosis (report §B19):
  round 1 — "the guard covers a narrowed include" (it globbed the disk)
  round 3 — ".d.ts is dropped by the default coverage.exclude" (that default is [])
  round 5 — "an empty map reports 100%" (it reports "Unknown")
  Conclusion right, premise wrong, three times. Common thread is mechanical: EACH PREMISE CONCERNED
  CODE IT HAD ALREADY OPENED, and each time it wrote the PLAUSIBLE mechanism instead of re-reading
  the one in front of it. What worked was cheap — run it and print the value, one command.
  I made the same error twice today (the fan bottom, the literals rule), and so did the reviewers.
  This belongs at the top of the branch handoff.

Routed to Task 5: CLAUDE.md §15 still repeats the "zero denominator reports as 100%" premise.
  Task 4 correctly refused to edit a file another agent was mid-round in, and flagged it instead.
  Told T5 to match test/coverage-config.test.ts's now-accurate wording rather than paraphrase, and
  gave it the general rule: where §15 states a MECHANISM rather than a BEHAVIOUR, either verify it
  the cheap way or state the behaviour and leave the mechanism out — a reader can act on "a glob
  matching nothing passes silently"; they cannot act on a mechanism that is wrong.
Task 4: final scoped re-review dispatched (rereview-gates-t4c, opus, a2a077c + d69bb4e). Headline:
  is EVERY mechanism asserted in the file's comments actually true of vitest 4.1.11 and
  istanbul-lib-coverage 3.2.2 — checked by running and printing, not by reasoning.
Task 5: complete at 55da012 — §15's empty-map premise corrected, and BOTH mechanisms §15 asserts
  that T5 owns were verified by RUNNING them (numPassedTests against real JSON output, blankSummary
  against the installed istanbul-lib-coverage@3.2.2), thirty seconds each. Everything else in the
  section is behaviour, a quoted measurement, or read out of the file it describes. It also matched
  the guard description to the file AS READ rather than to my summary, and consequently documents
  five failure conditions where §15 had listed three, plus the guard's stated boundary.
  That is the method Task 4 identified as the fix for the three-premise pattern, adopted immediately
  by a different agent in a different file. Worth noting in the handoff: the lesson transferred.
Task 4: complete at d69bb4e, 11 commits, one file each. It also supplied the exact §15 replacement
  wording for routing rather than editing another agent's file mid-round.
CONTROLLER DEFECT: rereview-t5.diff was built before a4aee74 landed, so its `## Diff` hunk showed
the pin while its "hook in full" block showed head -1 — a package that contradicted itself. The
reviewer caught it rather than picking the convenient half. Same class as everything else on this
branch: an artifact that looks authoritative and is stale. The final whole-branch review's package
must be built fresh, after all tasks close.

Ruling: canary STAYS as `git ls-files '*.test.ts' | head -1`, over the reviewer's mild objection,
and its objection is recorded because it is good. Its argument: the pin plus `[[ -f $canary ]]`
fails LOUDLY on a rename (the opposite of a stale comment), whereas head -1 can go SILENT — add
src/core/aabb.test.ts and the gate's dependency moves with no diff and no review line. Correct, and
my staleness argument does not survive it. What decides it: the drift is functionally inert — the
canary's only job is to keep the run non-empty so numPassedTests > 0 can distinguish "ran nothing"
from "ran something", and any test file discharges that. The one real cost, undiagnosability, is
closed by the resolved path now appearing in the failure message. Against that, the pin is a second
thing to maintain in a hook whose brief was to stay small, and this line has already changed three
times today. Cost if wrong: the gate's dependency moves silently; the final review can overrule.

Recorded for the handoff: `--passWithNoTests=false` is NOT vestigial next to the JSON check —
measured, it catches the no-files-selected case ahead of it, so the two guards are layered rather
than redundant. Exactly the line someone deletes in a year on the assumption it is dead.
CONTROLLER NOTE: impl-gates-t6 went IDLE while holding the pw-lock with uncommitted e2e work — its
background `until` loop did not wake it, because a background Bash loop does not re-invoke an agent.
Caught by a ListAgents reconciliation rather than by waiting. Woke it with the load news (10.57).
Lesson for future SDD runs: an agent that says "a background loop is watching and will wake me" is
describing something that cannot happen; the controller must poll for it. Its work sat uncommitted
in a shared worktree for ~40 minutes, which is exactly the state I told it to avoid.

Task 5: re-review — reviewer WITHDREW its canary objection with better reasoning than my ruling:
  a rename under head -1 silently re-points the canary at another REAL, PASSING test file, which is
  a correct canary rather than a broken one — so the pin bought loudness for a failure mode that
  does not exist, at the cost of a comment the hook cannot enforce. That is the argument I should
  have made. All findings ADDRESSED, every mechanism measured rather than read.
  Recorded unprobed: the hook greps numPassedTests and never numFailedTests, so it leans entirely on
  `set -e` for failures; a vitest crash that exits 0 is the one shape the reviewer could not
  construct without writing into the repo. Stated as unprobed rather than fabricated — correct call.
  Also measured: with ZERO test files the hook fails CLOSED (vitest selects nothing,
  --passWithNoTests=false exits 1), not silently green. Unreachable here with 27 test files.
Task 5: re-review VERDICT — all findings addressed. Every mechanism measured, not read. Hook probed
  against every door: -t filter (exit 0 with numPassedTests:0, grep refuses), quotePath (escaped vs
  literal, [[ -f ]] refuses the escaped), ACMRD vs ACMR on a git rm, git failure inside both
  substitutions (exit 128 under set -e + pipefail, no line after), numPassedTests occurring exactly
  once at top level compact, missing/empty/truncated report failing the grep, spaces surviving
  read -r into a quoted array, newline-in-path dying at the existence check, nothing exposed to IFS.
Task 5: minor (deferred): .githooks/pre-commit:37 — `git ls-files | head -1` under pipefail fails
  the hook on SIGPIPE if the listing outgrows the pipe buffer. Unreachable at 27 test files,
  fail-closed if it fires.
Task 5: minor (deferred): .githooks/pre-commit:55 — no numFailedTests assertion; failures rest
  entirely on set -e catching vitest's exit code. Sound for every reachable failure mode; a vitest
  crash that exits 0 is the one shape nobody could construct without writing into the repo.
  RECORDED AS UNPROBED, not as covered.
Task 5: two doc nits routed (failure list undercounts by omitting the coverage.enabled assertion;
  "three picomatch call sites" where one of the three is node:fs globSync). Both understate, so the
  safe direction — but accuracy is this branch's entire thesis, so both get fixed.
Task 4: final re-review found a REAL HOLE and a FOURTH false premise. New class, so it clears my
  stopping rule.
  HOLE — `coverage.exclude: ['src/core']`, a bare directory and the shape most people write (vitest's
  own source documents it as supported), empties the map at runtime because vitest matches exclude
  with picomatch `ignore` under {contains:true} — but `globSync('src/core')` returns the DIRECTORY,
  not its files, so notCovered never contains src/core/a.ts and the guard passes. So the assertion I
  asked for closes the glob-shaped exclude and leaves the likelier directory-shaped one open.
  PREMISE 4 — `:94-96` says an explicit `enabled: false` would switch every gate off and pass
  silently. Measured: config enabled:false PLUS `vitest run --coverage` (verbatim the CI command)
  collects coverage, reports all four thresholds and exits 1. The CLI flag overrides the config key
  — which the file's OWN boundary bullet states eight lines up. Correct assertion, false
  explanation, and this time the correct mechanism was already written down by the same author.
  Also: `> 0` rejects NEGATIVE thresholds, a valid vitest gate (max-uncovered-count), undisclosed.
  And `:80` "Within those it is believed complete" is false as written given the hole.

Reviewer BUILT the RED the implementer called impossible — a throwaway project with
test.include: ['test/**/*.spec.ts'] and a coverage glob over the test-only folder, where vitest
exits 0 with an empty map, the derived guard flags it, and the old hardcoded filter passes. So the
derivation is load-bearing AND proven. It then separated the claims cleanly: declining to fabricate
that fixture inside a shared worktree was still right; claiming it could not be done at all was not.
"I could not do this safely here" and "this cannot be done" are different statements.

Asked the reviewer the question that decides a fifth round: after the hole is fixed, is "believed
complete within the coverage fields it reads" a sentence it would SIGN — or does the matcher
divergence make any completeness claim unsafe at any scope? Told it I would rather the file assert
something smaller and true than something larger and defended.
Task 5: CLOSED at b484f49, 14 commits. Both doc nits fixed; the two vacuity guards deliberately left
  out of the user-facing failure list as plumbing rather than a config mistake a reader can make.
CONTROLLER ERROR: I relayed a reviewer's claim that `src/scene/` does not exist in this tree. It
  does — `ls src/` gives core, scene, store, ui, worker. Task 5 checked and pushed back rather than
  editing on my say-so. That is the premise pattern a FIFTH time, this round originated by a
  reviewer and passed on by me without verification. The cheap fix was one `ls`.
Task 6: verified and complete (69a08f2, 9d44f3c, e76bff3). 13 passed in 41.0s at load 8.64, lock
  released. Four mutations, four intended failure lines, none survived. Ratios logged per run:
  lon 1.0248, lat 1.0128, both above 1 by about their own 2/spanPx stroke term exactly as the
  derivation predicts, ceiling ~1.045.
  Practical note worth keeping: `git commit -m … -- <paths>` requires the `--` AFTER `-m`, or git
  reads the message as a pathspec.
Task 4: re-reviewer delivered a FIFTEEN-PREMISE AUDIT TABLE, each premise RUN rather than reasoned,
  against installed vitest 4.1.11 / istanbul-lib-coverage 3.2.2 / @vitest/coverage-v8 4.1.11. That
  table is the most valuable artifact this file produced — worth more to the next reader than the
  assertions. Two premises came back false or misattributed:
    - `enabled: false` switches every gate off — FALSE, exit 1 with the CI command (CLI wins).
    - `{ lines: 0 }` gates nothing "because non-numbers become undefined and an all-undefined glob
      is skipped" — MISATTRIBUTED. 0 IS a number so the glob is not skipped; `pct < 0` is simply
      never true. Fifth wrong mechanism in this one file.
  New: :42 omits setupFiles and the config files, which vitest also appends to coverage.exclude —
  none under src/** today but the same silent hole. And vite.config.ts:15-17 STILL carries the
  round-1 "reports 100% and passes silently" wording that :74 now corrects — two files, two
  mechanisms for one fact, and the wrong one is in the file people read first.

Ruling: adopt the reviewer's SIGNED SENTENCE and drop the completeness claim. Asked whether
"believed complete within the coverage fields it reads" is defensible after the directory-exclude
fix; answer was no — not because of an enumerable residual but because globSync and
picomatch-with-{contains:true} are different matchers, so the claim ranges over every glob a person
might write. The ['src/core'] hole is one instance with no basis to call it the last, and the file
cannot prove the matchers agree — its own bullet says they do not. Signed sentence:
  "This fails when a glob in `include` or `thresholds` matches no source file on disk, and when
   `exclude` removes them by a pattern `globSync` also matches."
Smaller, checkable, every word proven in the audit. Gives up "complete", which is the point: a guard
that overstates its reach is the defect this branch has found six times, and this file would be the
seventh. Cost if wrong: the file claims less than it delivers.
Ruling: this is the LAST round on the file regardless of what a further review finds. Anything left
goes to the whole-branch review as a documented limit, not another round.
Task 4: 93d1f70 — directory-shaped exclude closed by expansion (`${glob}/**` alongside the bare
  path), RED across all three spellings ('src/core', 'src/core/', 'src/core/**'). Chose expansion
  over vendoring picomatch's contains:true — that coupling declined a THIRD time, consistently. Bare
  'core' remains uncovered and is disclosed AT `expand`, not in a report. "believed complete" is
  gone; the comment now says it is not complete even within the fields it reads, and why.

THE PATTERN, GENERALISED — the implementer's own words, and this belongs at the head of the handoff:
  "'This cannot be done' and 'I could not do this safely here' are different claims and I asserted
   the stronger one. Same failure mode as the other four, this time defending a limitation rather
   than a mechanism."
  That takes the premise pattern past mechanisms entirely: the error is asserting the stronger claim
  when only the weaker one was checked. Five instances in this file, plus two of mine (the fan
  bottom, the literals rule), plus one relayed by me unverified (src/scene).

Still open on T4 and dispatched: :42 omits setupFiles and the config files (same silent hole one
list-element over from the test.include derivation it closed); and vite.config.ts:15-17 STILL says
"a glob that matches no file reports 100% and passes silently" — the wrong mechanism, in the file
someone opens first and the one the guard exists to protect.
Routed to T5: §15 now says `enabled: false` "switches every gate off on its own" — false, measured
against the CI command verbatim (741/741 collected, four thresholds enforced, exit 1; the CLI flag
wins). Second false mechanism §15 inherited from the guard's comments. Told T5 to do a last pass on
the whole section with the rule it already adopted: every sentence stating HOW something works is
either run or cut to WHAT it does.
Task 5: CLOSED at 299a82d, 18 commits. Its final sweep found a THIRD instance of the premise pattern
  inside §15 itself — the command-line-override paragraph still said an overridden threshold
  "reports 100% and passes", contradicting the paragraph two above it. Self-diagnosis, and it is the
  best line of the day: "in round 8 I fixed the SENTENCE rather than the CLAIM."
  It also VERIFIED an inherited claim instead of cutting it: "vitest related resolves against the
  working tree, not the index" — staged a change to zip.ts, appended a failing test to
  zip.test.ts, left it UNSTAGED, and the commit failed on a test existing only on disk. EXIT 1,
  FAIL ... > unstaged failing test. Claim right, now measured. That is the better branch of the
  rule: run it beats cut it, when the claim is load-bearing.
Task 4: CLOSED at 353e7ad, 14 commits. Reviewer's sentence adopted verbatim; "complete" dropped.
  setupFiles read alongside test.include and exclude. `{ lines: 0 }` explanation corrected to the
  real reason (0 IS a number so the glob is never skipped; it passes because `pct < 0` is never
  true) — which is now also the stated reason the check is `> 0` rather than "is a number".
  vite.config.ts's round-1 wording fixed, so the project no longer states two mechanisms for one
  fact in two files.
  NO isolated RED for setupFiles, and it did not invent one: emptying a glob through setupFiles
  means naming every file of that glob as a setup file, and vitest EXECUTES them —
  src/worker/relief.worker.ts throws "ReferenceError: self is not defined" and the suite never runs.
  It shares one expression with the two RED-proven inputs. Stated rather than dressed up, per its own
  B21 correction about asserting the stronger claim.
  Config files deliberately NOT read, with the reason at the site: root-level, so no src/** glob can
  match one — and a note that this stops being true if a glob is ever rooted higher.
  PREMISE TABLE now SIX ROWS in report §B23, every one attached to correct code, every one about
  code already open in front of the author. Its closing argument, which I am adopting for the
  handoff: a file whose prose has been wrong six times should not be the one claiming completeness.

## THE HANDOFF LINE (Task 4's premise table, promoted to its head)

"This cannot be done" and "I could not do this safely here" are different claims, and I asserted the
stronger one. Every row below is the same move — the confident general statement written where a
checked specific one belonged. Four were about how vitest works; one was about what a threshold
value does; one was in defence of a limitation. The subject changes, the habit does not.

Six rows in that table, all in one file, all attached to correct code. Plus two of mine (the fan
bottom, the literals rule), one I relayed unverified (src/scene), and three in CLAUDE.md that Task 5
found and fixed — one of which it had itself created in round 8 by "fixing the sentence rather than
the claim". The cheap fix, every time: run it and print the value.

## Branch state at Task 4 closure

57 commits. Tasks 1,2,3,4,5 complete and reviewed; Task 6 complete, re-review running.
core/store/worker all 100% on all four metrics (targets 100/95/95). 182 unit tests, 13 e2e.
Three production bugs found BY the test-writing: Sink accepting an overcount, Sink accepting a
zero-quad build, worker-client handing out a dead worker (a permanent hang with `building` stuck true).
12 deferred minors, 47 recorded rulings.

---

# RESUME — paused 2026-09-07 ~21:07

Branch `feat/test-gates`, 57 commits above `main` (`6660dfc`). Tree clean apart from the
intentionally untracked `docs/superpowers/plans/2026-09-07-smooth-surface.md`.

## State

Tasks 1-5 CLOSED and reviewed. Task 6 complete and verified (13 e2e pass), in a final
**comment-only** round — no code change pending, no spec run needed.

Two agents were in flight when paused, both small, both safe to let finish:
- `impl-gates-t6` — prose fix to navigate.spec.ts's tolerance comment (the 2% pad is load-bearing,
  not decorative; plus two overstated Mercator numbers).
- `rereview-gates-t6` — sending the tail of its report (findings 5-6, headline, verdict).

## Next action on resume

1. Collect those two reports.
2. Build the whole-branch review package FRESH (`review-package <plan> $(git merge-base main HEAD)
   HEAD`) — do not reuse an older one; a stale package already contradicted itself once today.
3. Dispatch the final whole-branch review on the most capable model, pointing it at the 12 deferred
   minors and the accepted residuals so it can triage what must be fixed before merge.
4. Then `superpowers:finishing-a-development-branch`.

## Not started

PR A (`feat/centre-input`, brief at `.superpowers/sdd/2026-09-07-relief-gates/prA-brief.md`) and
fase 6 publiek. Smooth surface plan is READY at `docs/superpowers/plans/2026-09-07-smooth-surface.md`
(2072 lines, ten tasks, untracked, backed up to the session scratchpad).

## Two things that need Laurens, not code

- `core.hooksPath` is now set in this checkout, so the commit hook runs on his own commits too.
  Revert with `git config --unset core.hooksPath`.
- The pre-existing `.claude/hooks/pre-commit-checks.sh` runs the FULL suite on every commit and
  overlaps the new tier. Measured cost of both: ~7-9s per commit, the duplication entirely `tsc`.
  Narrowing that hook is his call; I did not touch his harness config.

## Task 6 re-review landed after the pause — findings recorded, NOT acted on

All six findings ADDRESSED. Two items to pick up on resume, plus two deferred.

**1. The ~1.2% unexplained axis disagreement — there is a free one-line measurement that splits it.**
The reviewer ruled out the obvious mechanisms (Chrome's integer clientX/clientY truncation cancels
since start and end share a fractional part; Playwright lands exactly on target; no setView runs
mid-drag because the store is written only in finish(); mouseout is bound to the map not the
polygon; Mercator convexity over the span is 2.7e-7). Its proposal: **log `box.width` and
`box.height`** — the spec already has the logger.
  - If the box is NON-square, the cancellation argument is wrong somewhere, the residual lives in
    the box rather than the drag, the derivation is fine and only the prose needs the correction
    already dispatched.
  - If the box IS square (which geo.ts and the corner literals say it must be), the residual is
    ~0.1 px lost between the pointer and the URL, and THAT is worth a round.
  The log tells you which case you are in for free on the next run of that spec.

**2. UNDISCLOSED HOLE: nothing geometric observes sigma = 0.** settings.spec.ts:80-81. An app that
writes `smooth=0`, disables the stepper and rebuilds at sigma 1.5 PASSES — off and default both read
13 on this fixture, and the plateau count discriminates only because the previous state was 12. The
toggle-off state lives only in the URL. Cheap fix in the same shape as the existing one: `step=7`
was chosen to make sigma=5 discriminating; the same search for a step where sigma 0 and sigma 1.5
part would put the toggle-off state back into the geometry.

**Deferred (whole-branch review):**
- navigate.spec.ts:65 — a 40 px drag on a polygon whose half-span is ~40 px puts the pointer on the
  square's own edge. Harmless today (mouseout binds to the map), margin ~0.3 px, one fitBounds
  padding change from moving.
- navigate.spec.ts:27 — UC2's request count is a bare `toBe` with no settle-and-recheck, where
  drag.spec.ts re-reads after 500 ms precisely because expect.poll returns at the first match.
- navigate.spec.ts:69 — one loose parenthetical: a null `before` "would fail at the direction
  assertion anyway" is true for lat (50.88 < 0) and FALSE for lon (4.70 > 0 passes). Guards are
  correct and needed; only the comment over-claims.

## Task 6 CLOSED at 7e6f168 (landed after the pause)

13 passed (40.1s) at load 7.06, lock released, tree clean. `builds + 1|2|3` mutated
(`Expected: 3 / Received: 2`), so no exact-value family on this branch is now unchallenged.

**The 1.2% is measured and the reviewer's split resolved — box IS square, 85 x 84 px.** Model
predicts 1.0241 / 1.0244; lon lands within 0.07%, lat is 1.13% BELOW. So the residual is ~0.11 px on
the 10 px drag, which the 40 px axis divides into noise — the short axis is simply where it shows.
Both candidate mechanisms are orders of magnitude too small (round6 0.006%; Mercator 0.155%
edge-to-edge, 0.01% over this drag). The comment now says the pad is load-bearing on the lat axis
with 2.3% to the floor, and **explicitly retracts the one-sided claim** — something moves latitude
the other way, and that must be explained before either bound is tightened.
Per the reviewer's own criterion, the square-box branch is the one that "is worth one round". It is
NOT urgent: the window is safe, the ceiling still excludes the error class it was built for, and the
comment now states the unknown rather than papering it. Pick it up only if the lat bound ever flakes.

**Task 6's own finding, and it is this branch's exact failure mode arriving in the verification
tooling.** Its first `builds` mutation anchored on `.toBe(builds + 1)`, which occurs five times; the
`assert` caught it so the mutation never applied — but the revert in the same command ran
**unconditionally** with an **unanchored** string and silently rewrote the pre-existing toggle-off
assertion on line 84. The spec still passed, because the mutation run failed at line 76 before ever
reaching 84. **A green run would have committed a weakened assertion.** Caught by `git diff --stat`;
the file is byte-identical to e76bff3 apart from the intended comment.
Rule worth carrying: a scripted revert must be as anchored as the mutation it undoes, and must not
run when the mutation did not apply.

## ALL SIX TASKS NOW CLOSED. Next action is unchanged: fresh package, final whole-branch review.
