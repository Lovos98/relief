#!/bin/bash
# PostToolUse hook: quality checks on the file just written/edited.
# Runs: ESLint → related Vitest unit test (if any).
# Reads JSON on stdin with tool_input.file_path.
# Blocks the agent loop with a structured reason if checks fail.

set -euo pipefail

INPUT=$(cat)
FILE=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')

# Only TypeScript/JavaScript source files
if [[ -z "$FILE" ]] || [[ ! "$FILE" =~ \.(ts|tsx|js|jsx)$ ]]; then
  exit 0
fi

# Skip vendored/generated
if [[ "$FILE" =~ node_modules|/dist/|/coverage/|/test-results/|/playwright-report/ ]]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"
ERRORS=""

# ── 1. ESLint ──────────────────────────────────────────────
LINT_OUTPUT=$(npx eslint --no-error-on-unmatched-pattern --format json "$FILE" 2>/dev/null || true)
ERROR_COUNT=$(echo "$LINT_OUTPUT" | jq '[.[].errorCount] | add // 0')

if [[ "$ERROR_COUNT" -gt 0 ]]; then
  LINT_DETAIL=$(echo "$LINT_OUTPUT" | jq -r '.[].messages[] | select(.severity == 2) | "  L\(.line): \(.message) (\(.ruleId))"')
  ERRORS="${ERRORS}ESLint errors in ${FILE}:\n${LINT_DETAIL}\n\n"
fi

# ── 2. Related Vitest unit test (if not the test itself) ──
if [[ ! "$FILE" =~ \.(test|spec)\. ]]; then
  BASENAME=$(basename "$FILE" | sed 's/\.\(ts\|tsx\|js\|jsx\)$//')
  DIR=$(dirname "$FILE")

  TEST_FILE=""
  for pattern in \
    "${DIR}/__tests__/${BASENAME}.test.tsx" \
    "${DIR}/__tests__/${BASENAME}.test.ts" \
    "${DIR}/${BASENAME}.test.tsx" \
    "${DIR}/${BASENAME}.test.ts"; do
    if [[ -f "$pattern" ]]; then
      TEST_FILE="$pattern"
      break
    fi
  done

  if [[ -n "$TEST_FILE" ]]; then
    if ! npx vitest run "$TEST_FILE" > /tmp/relief-vitest.out 2>&1; then
      FAILURE=$(grep -E "FAIL|✗|AssertionError|Expected" /tmp/relief-vitest.out | head -5 || true)
      ERRORS="${ERRORS}Unit test failures in ${TEST_FILE}:\n${FAILURE}\n\n"
    fi
  fi
fi

# ── 3. Architecture boundary test (if file is in src/) ─────
# Catches src/core/ importing browser/React/three, scene/ reaching into the worker, etc.
# Fast (~150ms) — runs on every src/ edit.
if [[ "$FILE" =~ /src/.*\.(ts|tsx)$ ]] && [[ -f test/architecture.test.ts ]]; then
  if ! npx vitest run test/architecture.test.ts > /tmp/relief-arch.out 2>&1; then
    ARCH_FAIL=$(grep -E "FAIL|✗|AssertionError|Expected" /tmp/relief-arch.out | head -8 || true)
    ERRORS="${ERRORS}Architecture boundary violation introduced by ${FILE}:\n${ARCH_FAIL}\n\n"
  fi
fi

# ── Output ────────────────────────────────────────────────
if [[ -n "$ERRORS" ]]; then
  jq -n --arg errors "$ERRORS" '{
    decision: "block",
    reason: $errors
  }'
fi

exit 0
