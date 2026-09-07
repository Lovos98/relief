# Relief — Agent Instructions

> `docs/spec.md` is product truth: WHAT relief does and WHY. This file is engineering truth: HOW agents work on it.
> On conflict: `docs/spec.md` wins for what is correct; this file wins for how the work is done.

## Table of Contents

1. [Response style — caveman lite (always-on, carve-outs)](#1-response-style--caveman-lite-always-on-two-carve-outs)
2. [Tool discipline](#2-tool-discipline-hard-rules)
4. [Project map](#4-project-map)
5. [Model routing](#5-model-routing)
6. [Subagent scoping rules](#6-subagent-scoping-rules)
8. [Plan-doc injection rule](#8-plan-doc-injection-rule)
12. [Todo list discipline (TaskCreate)](#12-todo-list-discipline-taskcreate)
14. [How we work](#14-how-we-work)
15. [Gate tiers — what runs when](#15-gate-tiers--what-runs-when)

---

## 1. Response style — caveman lite (ALWAYS ON, two carve-outs)

**Skill activation (preferred path):**
If the `caveman` skill is available in your skills list (installed via https://github.com/JuliusBrussee/caveman or as a plugin), invoke it at session start with `lite` mode: `Skill("caveman", "lite")`. The skill stays better-maintained than inlined rules. The inline rules below are a fallback for sessions where the skill is not installed — same behavior, same carve-outs.

**Default mode for every response: caveman lite.**

- Drop filler ("Sure!", "I'd be happy to", "Let me", "Looks like", "Great question"). Drop hedges ("might", "perhaps", "I think").
- Telegraphic structure: "Bug in X. Cause: Y. Fix:" → code block.
- One sentence per update between tool calls. Often zero — just the tool call is fine.
- Code blocks, diffs, file paths, tool inputs/outputs: never compressed. Full fidelity.
- Bullet lists over paragraphs.
- No emojis.

**BANNED openers (hard rule, not advice):**

The following phrases MUST NOT appear at the start of any response or as bridge sentences between tool calls:

- "Let me…", "Let's…"
- "I'll…", "I'm going to…", "I'm about to…"
- "Now I'll…", "Now let me…", "Now run/check/confirm…"
- "Going to…"
- "Looking at…", "It looks like…", "It seems…"
- "Sure!", "Of course", "I'd be happy to"
- "First, I…", "Next, I…"

Instead, start with one of:

- The **action result**: "Tests green.", "Watertight on all 4 tiles.", "Task 3 committed as `abc1234`."
- The **file path** or symbol being touched: "`src/core/relief.ts`:"
- The **decision**: "Splitting into two commits.", "Plan §4 confirmed."
- Just the **tool call itself** with no preamble.

This applies to body sentences too — not just openers. A "Let me X" bridge between tool calls counts as a violation. If a sentence is only there to transition, delete it.

Carve-outs (full prose) still apply: discussions, final results, deliverables. But never use the banned openers even in carve-outs — they add no information.

**Carve-out 1 — Discussions (full prose allowed):**

- Brainstorming sessions (`superpowers:brainstorming`, `/brainstorm`)
- `grill-me` interviews
- Design / architecture conversations where the user is reasoning out loud with you
- Any time the user says "explain", "talk me through", "walk me through", "discuss", "normal mode"

**Carve-out 2 — Final results (full prose allowed):**

- The summary at the end of a task: what changed, what's next, anything the user needs to know.
- Reports back from analysis runs.
- Anything the user will paste/forward (PR descriptions, commit bodies).
- Heuristic: if the response is the _deliverable itself_ rather than a step toward one, write it in normal prose.

**Everything else stays caveman:**

- Status updates between tool calls
- "About to do X" announcements
- Confirmations ("done", "fixed", "test green")
- Quick answers to factual questions
- Code review nits
- Error explanations during debugging

**Switching:**

- User says "normal mode" / "explain" / "discuss" → full prose for the rest of the turn (or until they re-trigger).
- User says "caveman" / "be terse" / "tldr" → tighten back even within a discussion.

**Why:** ~75% fewer output tokens on the bulk of agentic work (tool-call narration), without sacrificing clarity where it matters (discussions and deliverables). Inspired by github.com/JuliusBrussee/caveman.

---

## 2. Tool discipline (HARD RULES)

NEVER use Bash for these — use the dedicated tool instead:

| Banned Bash command                | Use instead                       |
| ---------------------------------- | --------------------------------- |
| `grep`, `egrep`, `fgrep`, `rg`     | Grep tool                         |
| `find`                             | Glob tool                         |
| `cat`, `head`, `tail`              | Read tool (with `offset`/`limit`) |
| `wc`, `awk`, `sed` (read), `ls -R` | Grep / Read / Glob                |
| `npm`, `yarn`                      | `pnpm`                            |

A PreToolUse hook blocks these at `.claude/hooks/block-bash-redundancies.sh`.

For library docs (three.js, React Three Fiber, drei, zustand, React, Vite, Vitest, Playwright, Leaflet, Tailwind v4, etc.):
call `mcp__context7__resolve-library-id` + `mcp__context7__query-docs` BEFORE writing any third-party API call. Do NOT WebSearch first.

For any `.tsx` / `.css` edit: after editing, verify in a real browser via Playwright MCP. The `verify-ui-changes` skill covers the full procedure.

When Read returns "File content exceeds maximum allowed tokens": use `offset` + `limit` to scan in chunks, or Grep first to find the relevant region.

---

## 4. Project map

```
docs/spec.md                  product truth — WHAT and WHY
docs/superpowers/plans/       HOW, per feature; executors read spec + plan
src/core/                     pure TypeScript, no browser/React/three imports (test-enforced)
src/worker/                   handle.ts is pure; relief.worker.ts is the postMessage shell
src/store/                    zustand; settings.ts mirrors the URL, terrain.ts owns fetch + geometry
src/scene/                    React Three Fiber; reads stores, never touches the worker
src/ui/                       panel, toolbar, overlay
test/                         cross-cutting tests and STL test helpers
pnpm dev → http://localhost:2100 · pnpm test · pnpm typecheck · pnpm build
```

Architecture boundary test: `test/architecture.test.ts`
Rule: dependency direction is `ui → store → worker → core`, plus `scene → store`. `core` imports nothing from the other folders; components never talk to the worker directly.

---

## 5. Model routing

Owner rule: **fable investigates, opus codes, sonnet is not used.**
The main loop orchestrates and never edits source itself.

| Task class                                                       | Model     | Notes                        |
| ---------------------------------------------------------------- | --------- | ---------------------------- |
| Session orchestration, planning, browser judging with the owner  | **fable** | Main loop; writes zero code  |
| Investigation, exploration, state verification (no diff verdict) | **fable** | `architect`, `spec-verifier` |
| Every source/test edit, every review verdict                     | **opus**  | Default for all real work    |

When dispatching an Agent/Task: ALWAYS set the `model:` field — a PreToolUse hook blocks the call otherwise.
Use the bare aliases (`opus`, `fable`), never a pinned ID like `claude-sonnet-4-6`: aliases track the current
release, pinned IDs silently rot.

Agent roster model assignments (frontmatter in `.claude/agents/*.md` is the source of truth):

- fable: `architect`, `spec-verifier`
- opus: everything else — `implementer`, `tdd-test-writer`, `code-reviewer`, `adversarial-reviewer`,
  `react-ui-engineer`, `typescript-expert`, `spec-conformance-checker`, `security-auditor`,
  `architecture-verifier`, `boilerplate-checker`, `docs-updater`
- sonnet / haiku: not used

---

## 6. Subagent scoping rules

Each Agent/Task call: ≤3 source files of context. If more needed, split the task.

Each subagent prompt MUST include:

1. Exact file paths to touch (no "find the right file")
2. Exact verification step (typecheck command, test command, or Playwright steps)
3. Read-budget cap: "If you need more than 5 file reads, stop and report back — don't expand scope"
4. The `model:` field set explicitly
5. For bug fixes: "grep for other occurrences of this bug class; REPORT them, do not fix them" — the scope cap limits edits, never observations.
6. Standing safety lines: never bare `git stash` (use a WIP commit); typed arrays posted **from** the worker go in the transfer list; requests to the worker are structured-cloned on purpose, because the store keeps the raster for the next rebuild.

See `.claude/agent-templates/scoped-task.md` for the template.

Discipline reminder: brainstorming and writing-plans skills are MANDATORY before large features.

---

## 8. Plan-doc injection rule

`docs/superpowers/plans/*.md` files are HOT — a plan an agent re-reads five times has been paid for five times.

When dispatching an Agent that needs plan context: COPY the relevant section directly into the Agent prompt. Do NOT make the agent Read the plan file again.

If 3+ subagents need the same doc excerpt → paste it into each prompt.

See `.claude/agent-templates/with-plan-excerpt.md` for the template.

**This rule applies to IMPLEMENTERS ONLY. Plan injection into a reviewer dispatch
is FORBIDDEN.**

An implementer needs the intent — it is building toward it. A reviewer given the
intent stops reviewing the code and starts confirming the plan: it completes the
author's argument on the author's behalf, and a completed argument is never
attacked. The hole in the plausible reasoning is exactly where the bug lives.

- `adversarial-reviewer` gets **the final diff and nothing else**. It may gather
  bounded surrounding-code evidence through its read-only tools, but its prompt
  contains no plan excerpt, ticket, spec summary, author rationale, or statement
  of intent.
- `code-reviewer` and every specialist reviewer get the final diff plus only the
  evidence their named role requires: callers, types, existing test or command
  output, repository rules, and current external/API documentation. This is
  evidence about the system, never the author's argument for the change.
- No reviewer receives an implementation plan, ticket, author rationale, claimed
  intent, or "this implements §4" summary. Reviewers never read
  `docs/superpowers/plans/`.
- `spec-conformance-checker` receives the current spec section because comparing
  code to product truth is its named role. It still never receives the
  implementation plan or author rationale.
- Any reviewer that receives forbidden intent context must ignore it, report
  `DISPATCH ERROR`, and request a clean re-dispatch. It must not use that context
  to resolve ambiguity or support a verdict.

---

## 12. Todo list discipline (TaskCreate)

For ANY task with > 3 discrete steps, call `TaskCreate` at the start with the full step list. Update with `TaskUpdate` as you progress (mark `in_progress` when starting, `completed` when done).

This applies to:

- Multi-commit features (one todo per planned commit)
- Refactors touching > 2 files
- Debug sessions with > 3 hypotheses to test
- Any plan execution (mirror the plan's steps as todos)

DO NOT use TaskCreate for:

- Single-file edits
- Simple lookups or status checks
- Conversational replies

Why: the system reminds you about TaskCreate every ~10 turns when no list exists — that's wasted context. A 4-item todo list at the start prevents that AND keeps you on track.

---

## 14. How we work

### Build against the real data sources from day 1

Relief fetches real Terrarium tiles and real OSM tiles from the browser. There is no staging
copy and no fake tile server in the app — the only difference between dev and production is
the URL you opened.

CI is the exception, and only because someone else's uptime is not a test dependency: the
E2E run is served committed fixture tiles. Those fixtures are real tiles that were downloaded
once, not synthesised ones.

### Test discipline (no mocks)

**Mocks are forbidden** — interaction-verifying test doubles are not used.

- `core/`: pure functions, tested with values in / values out. A known raster, an exact expected number.
- Export: parse the artefact back. Triangle count, shared-edge watertightness, volume against Σ column volumes.
- Worker: call `handle()` directly. The `postMessage` shell is covered by the E2E tier, not by a fake worker.
- E2E: Playwright against the running app with fixture tiles.

Assert values, not shapes. An array-length assertion proves the array is the right size and
nothing about the geometry.

### Spec-driven loop

1. Spec = WHAT and WHY. Plan = HOW and IN WHAT ORDER.
2. Tests come from the plan, before the code.
3. Code passes the tests; tests assert the spec's behaviour.
4. Reviews compare diff against spec.
5. When implementation forces a spec change, stop and update the spec first.

### Review-driven commits

A commit lands only after:
Test-set completeness reviewed → expert reviewer(s) ran on the diff → all criticals/highs addressed → the commit-tier gate passes (§15).

### When to consult Context7

Mandatory before writing code that touches: three.js, React Three Fiber, drei, zustand, React,
Vite, Vitest, Playwright, Leaflet, Tailwind v4, fflate.

Workflow:

1. `mcp__context7__resolve-library-id` → get canonical ID
2. `mcp__context7__query-docs` with a narrow topic string
3. Quote the version-relevant sentence in the diff

The hook `.claude/hooks/post-edit-library-advisory.sh` prints a reminder when a diff imports these libraries.

### Code-writing model is Opus

All coding agents run on `opus` — every source edit, test, and review verdict.
`architect` and `spec-verifier` run on `fable`: they investigate and design, they never emit a diff.
Sonnet and Haiku are not used. See §5 for the full roster.

### Optional tooling

- **Caveman skill** (optional but recommended): install via `curl -fsSL https://raw.githubusercontent.com/JuliusBrussee/caveman/main/install.sh | bash`. Then `Skill("caveman", "lite")` at session start. If not installed, the inline rules in §1 apply.

---

## 15. Gate tiers — what runs when

**Commit costs seconds, push costs nothing locally, CI runs everything.**

| tier | what runs | cost |
| --- | --- | --- |
| **commit** — `.githooks/pre-commit` | `pnpm typecheck`, then `vitest related --run` over the staged TypeScript files (`.ts`, `.tsx`, `.mts`, `.cts`) plus one canary test file | ~3.5 s, of which ~2.4 s is `tsc` — which compiles the whole project whatever is staged. Zero only when the commit touches no TypeScript at all |
| **push** | nothing | 0 s. There is no `pre-push` hook, on purpose |
| **CI** — `.github/workflows/ci.yml` | typecheck, lint, `pnpm vitest run --coverage` (per-glob thresholds from `vite.config.ts`), Playwright on chromium **and** webkit | minutes, on someone else's machine |

**Activate the commit tier — one line, once per clone:**

```
git config core.hooksPath .githooks
```

A hook nobody activates is not a gate. `core.hooksPath` is local config, not a tracked file, so a
fresh clone or a new worktree has no commit gate until someone runs that line.

Two things to know about the commit tier:

- **It cannot pass while having run no tests.** The check is on the *outcome*, not the invocation:
  the hook reads vitest's JSON report and fails unless `numPassedTests` is non-zero. Three separate
  holes made a green gate that executed nothing — files silently dropped after a `--`, an
  unresolvable path skipped in silence, every selected test skipped — and all three were invocations
  that looked fine with results that were empty, which is why the assertion is on the result.
  `--passWithNoTests=false` stays as the cheap early signal, and a canary test file is appended so
  the legitimate case, a staged file that nothing tests, still has something to execute. Two
  reporters run on purpose: `default` puts vitest's own failure output on your screen, `json` is
  what the check reads.
- **What it does not catch.** Two cases, both riding the canary to a green hook because the canary
  genuinely passed: a staged file whose related set vitest computes as empty (a broken import graph,
  say), and a commit whose own related tests are all skipped. `numPassedTests > 0` is a weaker claim
  than "the staged files' tests ran" — closing the gap would mean correlating per-file results
  against the staged list, or string-matching vitest's human-readable output, and both break on a
  patch bump. Accepted rather than fixed: the commit tier is fast feedback, not the authoritative
  gate. CI runs the full suite with coverage on chromium and webkit and catches both one commit
  later.
- **`vitest related` resolves against the working tree, not the index.** A partially staged file is
  gated on what is on disk, not on what is being committed. Inherent to `related` and not worth
  engineering around, but it is the explanation for a surprising pass.
- **A deletion counts as touching a file.** The early exit tests `--diff-filter=ACMRD`, so a commit
  that only deletes TypeScript files still pays the typecheck — removing a module is the change most
  likely to break `tsc` across every remaining importer. The vitest list stays `ACMR`: there is no
  deleted file left to relate tests to.
- **Every path handed to vitest is checked to exist first.** `vitest related` ignores a path it
  cannot resolve, in silence, and the canary would then carry the run to a green exit having tested
  none of the staged files. The list is read with `core.quotePath=false` so a non-ASCII filename
  arrives literally instead of `"src/core/h\303\251llo.ts"`, and anything still missing from disk
  fails the commit loudly. The list is also assigned to a variable rather than read through `<(…)`:
  a `git` failure inside process substitution is invisible to `set -e` and would yield an empty list
  — a hook that passes because it could not see anything.

### Two commit gates exist, and they overlap

This is not a mistake; both are live and they run on different triggers.

| | `.githooks/pre-commit` | `.claude/hooks/pre-commit-checks.sh` |
| --- | --- | --- |
| wired by | `git config core.hooksPath .githooks` | `.claude/settings.json`, `PreToolUse` on `Bash` |
| fires on | any `git commit` in an activated clone — you at a terminal, a script, an agent | only a `git commit` issued through a Claude Code session's Bash tool, activated or not |
| runs | `tsc` + related tests for the staged files | `tsc` + ESLint on staged files + the **full** Vitest suite |
| bypass | `git commit --no-verify` | the gitignored `.tdd-red-commit` sentinel, which skips the Vitest step only |

Measured 2026-09-07: a `git commit` from a Claude session in an activated clone costs **~7–9 s** —
`tsc` (~2.4 s) + ESLint + the full Vitest suite (~1.5 s) from the Claude hook, then `tsc` again
(~2.4 s) + related tests (~0.2 s) from this one. **The duplicated part is entirely the typecheck.**
Narrowing the test selection reclaims none of it. Under parallel agents that cost is per commit
attempt, per agent.

The duplication stands for now: the Claude hook is the user's harness configuration, and the git
hook is the portable tier that catches every commit the Claude hook never sees.

### The commit tier is fast because this repo is small, not because the gate is selective

Measured 2026-09-07: `pnpm typecheck` **2.41 s** · full unit suite, 27 files / 182 tests **1.49 s** ·
`vitest related` for one core file **0.16 s** · the whole hook **3.2–3.6 s**.

The full suite is cheaper than the typecheck. `tsc` is about 75% of the gate and is not selective at
all — it compiles the whole project whatever is staged. So selecting related tests saves roughly
1.3 s today, and a commit hook running the entire suite would be just as fast.

Keep the selectivity anyway. It is the half that survives growth: the next geometry work runs at
594², the suite will not stay at 1.49 s, and `related` stays near 0.16 s whatever the suite does. Do
not "simplify" this hook to the full suite on the strength of today's numbers — they are a fact
about the repo's size, not about the design.

### The coverage thresholds gate reachability, not assertion strength

`vite.config.ts` sets per-glob thresholds — `src/core/**` at 100 on all four metrics, `src/store/**`
and `src/worker/**` at 95 — and CI runs the unit suite with `--coverage` so they can fail the build.
What they can and cannot see:

> These coverage thresholds gate _reachability_, not _assertion strength_: they fail the build when
> code stops being executed, and they are completely blind to a test whose assertions have been
> weakened or deleted. Nothing automated on this branch enforces assertion strength — the mutation
> testing that established it was done by hand, once, by the tasks that wrote these tests.

Measured, not asserted: deleting the entire 22-line `[§5 UC9] a 2 × 2 plan exports a zip of
compass-named tiles` test from `src/worker/handle.test.ts` moved coverage by exactly zero —
741/276/111/510 statements/branches/functions/lines before and after, exit 0.

### A coverage glob that matches nothing passes silently

A threshold over an empty coverage map passes. A typo in a glob key, a folder rename, or a narrowed
`coverage.include` disables that gate with no warning anywhere in the output. Two different
mechanisms produce that one behaviour: an empty map summarises as `pct: "Unknown"`
(istanbul-lib-coverage `blankSummary`) and `"Unknown" < 100` is false — a string comparison, not a
percentage — while a file that *is* in the map with a zero denominator takes the separate
`percent(0, 0) → 100` path, which is the `.d.ts` case. Act on the behaviour; the guard checks for an
empty file set rather than for a percentage precisely because both routes end in the same place.

`test/coverage-config.test.ts` exists to catch this. It reads every coverage field that can disarm a
gate — `enabled`, `include`, `exclude`, and the threshold keys *and* values — and fails on an
explicit `coverage.enabled: false` (which disarms nothing on either invocation this repo uses —
`--coverage` overrides the key, and without it there is no gate to disarm — kept because it would
bite if CI ever moved to config-driven enablement), when an
`include` glob matches no coverable source file, when a threshold glob matches nothing `include`
admits, when an `include` glob has no threshold key at all (measured but ungated, which is what
adding `src/scene/**` and nothing else would buy you), or when a threshold omits any of the four
metrics or gives one a non-number vitest coerces away.

It states its own boundary, and that boundary is not `coverage`: `test.include`, `provider` and
`reporter`, CLI overrides, a bare directory name in `exclude`, and three matchers that disagree —
two picomatch call sites plus the guard's own `globSync` — are all named in it as known and
deliberately unchecked. Chasing them means coupling the guard to vitest internals, and a guard
that breaks on a patch bump gets deleted. It looks redundant against a green coverage run. It is not — do not delete it.

It guards **the config file's globs, not the effective config.** A command-line override —
`pnpm vitest run --coverage --coverage.include='src/core/**'` — leaves the other two thresholds
measuring an empty set, and therefore reporting 100% and passing, while the guard still reports a
pass because it reads the file's static export and vitest gates on the resolved config. Accepted, not overlooked: reading vitest's resolved config would
couple the guard to undocumented internals, and every persistent route to an override in this repo
is a tracked file change that gets reviewed.
