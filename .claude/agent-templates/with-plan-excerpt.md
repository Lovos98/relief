# With-Plan-Excerpt Template

Use when spawning an Agent that depends on context from a `docs/superpowers/plans/*.md` file.
Do NOT make the agent read the plan file — paste the relevant section here.

## Why

Plan files are hot: every subagent that re-reads one pays for the whole file to answer a
question about three paragraphs of it. If 3+ subagents need the same excerpt, paste it into
each prompt.

**Implementers only.** A reviewer never receives plan context — see CLAUDE.md §8. An agent
that knows the intent stops reviewing the code and starts confirming the plan.

## Template

```markdown
You are a <role> agent.

**Model**: opus

## Task
<specific outcome>

## Plan context (from docs/superpowers/plans/<plan-file>.md — do not re-read the file)
<!-- Paste the relevant section(s) verbatim below. -->
---
<pasted excerpt>
---

## Files to touch
1. `<exact path>`

## Verification
`pnpm test -- <path>`

## Read budget
If you need more than 5 file reads, STOP and report back.
```

## Notes

- Keep excerpts minimal: only the sections directly relevant to the task.
- Reference the plan path in a comment so reviewers can find the source.
- If the plan has changed since you pasted, note the discrepancy in your report.
- The full plan is at `docs/superpowers/plans/<filename>.md` — read-only fallback if needed.
