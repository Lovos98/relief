#!/bin/bash
# PreToolUse hook: comprehensive quality gate before `git commit`.
# Runs: tsc → ESLint (staged) → Vitest full suite.
# Blocks the commit if any check fails.

set -euo pipefail

# Resolve the directory the commit actually targets. Worktree commits
# arrive as `cd <worktree> && git commit ...`; checking the session
# project dir instead would gate this commit on another checkout's state.
INPUT=$(cat 2>/dev/null || true)

# Only react to git commit invocations. The settings.json matcher is the tool
# NAME ("Bash"), not the command, so without this guard every `ls` pays a full
# typecheck + lint + test run. Matches both `git commit ...` and `cd <dir> && git commit ...`.
COMMAND=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // ""')
if [[ ! "$COMMAND" =~ (^|[\;\&\|][[:space:]]*)git[[:space:]]+commit ]]; then
  exit 0
fi

TARGET_DIR=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // ""' \
  | sed -n 's/^cd[[:space:]]\{1,\}\([^;&|]*\).*/\1/p' | head -1 | xargs)
TARGET_DIR="${TARGET_DIR/#\~/$HOME}"
if [[ -n "$TARGET_DIR" && -d "$TARGET_DIR" ]]; then
  cd "$TARGET_DIR"
else
  cd "$CLAUDE_PROJECT_DIR"
fi
ERRORS=""

# ── 1. TypeScript ──────────────────────────────────────────
# Use --project tsconfig.app.json explicitly: the repo's root tsconfig.json
# is a composite project-references entry (`files: []`) which silently
# returns 0 from cached tsbuildinfo. The .app.json is what Vite + the
# editor actually compile against.
if ! TSC_OUTPUT=$(npx tsc --project tsconfig.app.json --noEmit 2>&1); then
  ERROR_COUNT=$(echo "$TSC_OUTPUT" | grep -c "error TS" || echo "0")
  SAMPLE=$(echo "$TSC_OUTPUT" | grep "error TS" | head -8)
  ERRORS="${ERRORS}${ERROR_COUNT} TypeScript errors:\n${SAMPLE}\n\n"
fi

if [[ -n "$ERRORS" ]]; then
  jq -n --arg errors "$ERRORS" '{
    decision: "block",
    reason: ("Fix these before committing:\n\n" + $errors)
  }'
  exit 0
fi

# ── 2. ESLint on staged files ─────────────────────────────
STAGED=$(git diff --cached --name-only --diff-filter=ACM | grep -E '\.(ts|tsx|js|jsx)$' || true)

if [[ -n "$STAGED" ]]; then
  LINT_OUTPUT=$(echo "$STAGED" | xargs npx eslint --no-error-on-unmatched-pattern --format json 2>/dev/null || true)
  LINT_ERRORS=$(echo "$LINT_OUTPUT" | jq '[.[].errorCount] | add // 0')
  if [[ "$LINT_ERRORS" -gt 0 ]]; then
    DETAIL=$(echo "$LINT_OUTPUT" | jq -r '.[] | select(.errorCount > 0) | .filePath + ": " + (.messages[] | select(.severity == 2) | "L\(.line): \(.message)")' | head -10)
    ERRORS="${ERRORS}ESLint errors on staged files:\n${DETAIL}\n\n"
  fi
fi

# ── 3. Vitest (full unit run) ─────────────────────────────
# Sentinel file .tdd-red-commit skips the Vitest gate for intentional
# RED commits produced by tdd-test-writer. The file is created before
# the commit and removed immediately after by the agent. TypeScript and
# ESLint still run so the test code itself is type-checked.
# The sentinel is gitignored (`.gitignore`) — it must never be committed.
if [[ -f ".tdd-red-commit" ]]; then
  : # skip Vitest — intentional RED commit by tdd-test-writer
elif ! TEST_OUTPUT=$(pnpm test --silent 2>&1); then
  FAILURES=$(echo "$TEST_OUTPUT" | grep -E "FAIL |AssertionError|Expected|✗" | head -10)
  ERRORS="${ERRORS}Unit tests failing:\n${FAILURES}\n\n"
fi

# ── Output ────────────────────────────────────────────────
if [[ -n "$ERRORS" ]]; then
  jq -n --arg errors "$ERRORS" '{
    decision: "block",
    reason: ("Fix these before committing:\n\n" + $errors)
  }'
fi

exit 0
