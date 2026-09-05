#!/bin/bash
# PreToolUse hook for `git commit` Bash calls: warn when the commit touches
# more than N files (default 5). Per-module commits, never per-phase
# batches. A 6+ file diff is usually a sign of batching.
#
# Inspired by cloudnative-co/claude-code-starter-kit's git push review hook.
# This is a soft warning (decision: ask), not a hard block — large diffs are
# sometimes legitimate (renames, generated files, config-wide rebrands).
#
# Reads JSON on stdin with tool_input.command.

set -euo pipefail

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')

# Only react to git commit invocations
if [[ ! "$COMMAND" =~ ^git\ commit ]]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"

# Count staged files (additions, modifications, renames, deletions)
STAGED_COUNT=$(git diff --cached --name-only | wc -l | tr -d ' ')
THRESHOLD="${RELIEF_COMMIT_FILE_THRESHOLD:-5}"

if [[ "$STAGED_COUNT" -gt "$THRESHOLD" ]]; then
  STAGED_LIST=$(git diff --cached --name-only | head -20)
  jq -n --arg count "$STAGED_COUNT" --arg threshold "$THRESHOLD" --arg files "$STAGED_LIST" '{
    decision: "ask",
    reason: ("This commit stages " + $count + " files (threshold: " + $threshold + ").\n\nPer-module commits, never per-phase batches. A 6+ file diff is hard to review deeply and tends to hide criticals.\n\nFiles staged:\n" + $files + "\n\nLegitimate reasons to commit this many files together:\n  - rename / move / reorganisation across many files\n  - generated / lockfile updates alongside one source change\n  - codebase-wide rebrand or formatting sweep\n\nIf the diff is one logical unit, type 'continue'. If it should split, unstage some files and commit in smaller batches.")
  }'
fi

exit 0
