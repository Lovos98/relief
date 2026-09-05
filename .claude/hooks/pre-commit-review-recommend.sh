#!/bin/bash
# PreToolUse advisory hook (non-blocking).
# Inspects the staged diff and recommends the review agents
# the human should run before finalising the commit.
#
# This hook DOES NOT dispatch agents — Bash hooks cannot call the Claude
# API. It prints a recommendation list to stderr and exits 0.
#
# Wired in `.claude/settings.json` PreToolUse → `Bash(git commit*)` matcher,
# alongside `pre-commit-checks.sh` (which is the blocking gate) and
# `large-batch-warning.sh`.

set -euo pipefail

cd "$CLAUDE_PROJECT_DIR"

# ── Collect staged files (added/copied/modified/renamed) ──
STAGED=$(git diff --cached --name-only --diff-filter=ACMR || true)
if [[ -z "$STAGED" ]]; then
  exit 0
fi

FILE_COUNT=$(printf '%s\n' "$STAGED" | sed '/^$/d' | wc -l | tr -d ' ')

# Pull the staged textual diff once for content-pattern matches.
DIFF_TEXT=$(git diff --cached --unified=0 -- '*.sql' '*.ts' '*.tsx' '*.js' '*.jsx' 2>/dev/null || true)

# ── Detection rules ──
declare -a AGENTS=()
declare -a REASONS=()

add_agent() {
  local agent="$1"
  local reason="$2"
  for existing in "${AGENTS[@]+"${AGENTS[@]}"}"; do
    if [[ "$existing" == "$agent" ]]; then
      return 0
    fi
  done
  AGENTS+=("$agent")
  REASONS+=("$agent: $reason")
}

# 1) Fetch of a third-party tile/elevation endpoint → security-auditor
if printf '%s' "$DIFF_TEXT" | grep -qiE '(fetch\(|XMLHttpRequest|https?://)'; then
  add_agent "security-auditor" "diff adds or changes a network call / remote URL"
fi

# 2) UI .tsx files (panel / toolbar / overlay / scene) → react-ui-engineer (review-only)
if printf '%s\n' "$STAGED" | grep -qE '^src/(ui|scene)/.*\.tsx$'; then
  add_agent "react-ui-engineer" "UI .tsx in src/ui/ or src/scene/ — REVIEW-ONLY mode (no edits)"
fi

# 3) Any .ts / .tsx file → typescript-expert
if printf '%s\n' "$STAGED" | grep -qE '\.(ts|tsx)$'; then
  add_agent "typescript-expert" "TypeScript files touched"
fi

# 4) Any .ts / .tsx file → architecture-verifier (runs architecture boundary test)
if printf '%s\n' "$STAGED" | grep -qE '\.(ts|tsx)$'; then
  add_agent "architecture-verifier" "TypeScript files touched — run architecture boundary test"
fi

# 5) New core / worker / store module → boilerplate-checker
if printf '%s\n' "$STAGED" | grep -qE '^src/(core|worker|store)/[^/]+\.ts$'; then
  add_agent "boilerplate-checker" "new core/worker/store module detected — check required scaffolding"
fi

# 6) Always: code-reviewer
add_agent "code-reviewer" "always — final pass"

# ── Output (informational, non-blocking) ──
JOINED=$(printf ', %s' "${AGENTS[@]}")
JOINED="${JOINED:2}"

{
  echo "[review-recommend] Touched ${FILE_COUNT} files. Recommended agents: ${JOINED}. Run them via Agent tool with the diff context."
  echo "[review-recommend] Why:"
  for r in "${REASONS[@]}"; do
    echo "  - ${r}"
  done
} >&2

exit 0
