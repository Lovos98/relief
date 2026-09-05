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
Test-set completeness reviewed → expert reviewer(s) ran on the diff → all criticals/highs addressed → pre-commit hook passes.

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
