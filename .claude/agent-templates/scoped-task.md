# Scoped-Task Agent Template

Use this template when dispatching any Agent or Task. Copy, fill in all fields, delete comments.

```markdown
You are a <role> agent. <!-- e.g. implementer, react-ui-engineer, tdd-test-writer -->

**Model**: opus <!-- bare alias only; fable for architect / spec-verifier. Never a pinned ID. -->

## Task

<!-- 1-2 sentences. Specific, observable outcome. -->

## Files to touch

<!-- List ≤3 files by exact path. No "find the right file". -->

1. `src/core/<name>.ts`
2. `src/core/<name>.test.ts`

## Context (inline — do not re-read any plan file)

<!-- Paste the relevant excerpt from docs/superpowers/plans/*.md here.
     Do NOT tell the agent to read the plan. Copy the text.
     Implementers only — a reviewer never receives plan context. -->

## Verification

<!-- Exact command(s) to confirm success. -->

Run: `pnpm test -- <path>`
Type check: `pnpm typecheck`

<!-- Or for UI work: use the verify-ui-changes skill procedure. -->

## Read budget

If you need more than 5 file reads to complete this task, STOP and report back. Do not expand scope.

## Constraints

- Only read/write the files listed above.
- `src/core/` imports nothing from `react`, `three`, `zustand`, or the other `src/` folders.
- If a file is >400 lines, propose a split before adding more code.

## Standing safety lines (always include)

- Bug fix: grep for other occurrences of this bug class; REPORT them, do not fix them. The scope cap limits edits, never observations.
- Never bare `git stash` — use a WIP commit.
- Every typed array posted to or from the worker goes in the transfer list; a buffer that is not transferred is a silent copy.
```

---

## Filled-in example — fix a small UI bug

```markdown
You are a react-ui-engineer agent.

**Model**: opus

## Task

Fix the Print tab showing tile size "0 × 0 mm" when the bed preset is custom. The bug is that
the derived value reads the preset instead of the custom width/depth.

## Files to touch

1. `src/ui/tabs/PrintTab.tsx`

## Context (inline)

Spec §6, Print tab: "Bed preset or custom width × depth, margin; derived tile plan with a small
grid preview, tile size, estimated volume and weight (PLA 1.24 g/cm³)."
`tilePlan(print)` in `src/core/tiling.ts` returns `{cols, rows, tileMM}`; it takes the resolved
bed dimensions, not the preset name. The settings store exposes `bedPreset`, `bedWidthMM` and
`bedDepthMM`; when the preset is `custom` the first is not a lookup key.

## Verification

Run: `pnpm test -- src/ui`
Then open http://localhost:2100/?bed=custom&bedW=180&bedD=180 and confirm the Print tab shows a
non-zero tile size.

## Read budget

If you need more than 5 file reads to complete this task, STOP and report back. Do not expand scope.

## Constraints

- Only edit PrintTab.tsx. If the fix requires changes in the store or in `core/tiling.ts`, stop and report.
```
