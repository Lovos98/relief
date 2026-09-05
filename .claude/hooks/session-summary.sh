#!/bin/bash
# Stop hook: append a short session summary to ~/.claude/sessions/.
# Non-blocking — failures here never affect the session.

set -euo pipefail

SESSIONS_DIR="$HOME/.claude/sessions"
mkdir -p "$SESSIONS_DIR"

DATE=$(date +%Y-%m-%d)
TIME=$(date +%H:%M)
BRANCH=$(git -C "$CLAUDE_PROJECT_DIR" branch --show-current 2>/dev/null || echo "unknown")
CHANGED=$(git -C "$CLAUDE_PROJECT_DIR" diff --stat HEAD 2>/dev/null | tail -1 || echo "no changes")
PROJECT=$(basename "$CLAUDE_PROJECT_DIR")

INPUT=$(cat)
SESSION_ID=$(echo "$INPUT" | jq -r '.session_id // "unknown"')

SUMMARY_FILE="$SESSIONS_DIR/${DATE}_${PROJECT}_${SESSION_ID:0:8}.md"

cat >> "$SUMMARY_FILE" <<SUMMARY
## Session ended at $TIME
- **Project:** $PROJECT
- **Branch:** $BRANCH
- **Changes:** $CHANGED
---
SUMMARY

exit 0
