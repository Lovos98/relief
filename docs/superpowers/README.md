# Superpowers session archive

This directory contains planning, handoff, and design artifacts produced during Claude/Superpowers sessions.

## Authority level

These files are evidence, not canonical current truth.

Before acting on anything here, verify against:

1. `docs/spec.md` for product behavior
2. root `CLAUDE.md` for always-on agent rules
3. `.claude/rules/*` for path-scoped engineering rules
4. current source/tests

## How agents should use this directory

Use these files for archaeology:

- why a feature was split a certain way
- what a previous session intended
- old bug context
- possible follow-up ideas

Do not use these files as direct implementation instructions unless a live plan links to them.

## Layout

- `specs/` — design notes and investigations that fed the spec
- `plans/` — implementation plans; executors read `docs/spec.md` plus the relevant plan
- `handoffs/` — session handoff prompts

## Common traps

- Old commands may be stale. Prefer `package.json` and root `CLAUDE.md`.
- Old branch/PR/session status is stale. Do not preserve it in new docs.
- Old product assumptions may have been superseded by `docs/spec.md`.
