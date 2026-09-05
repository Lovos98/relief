#!/usr/bin/env bash
# PreToolUse hook — requires the `model` field to be explicitly set on Agent/Task calls.
# Reads tool-call JSON from stdin.
# Exit 1 = block. Exit 0 = pass.

set -euo pipefail

INPUT=$(cat)

TOOL_NAME=$(printf '%s' "$INPUT" | jq -r '.tool_name // ""')

if [ "$TOOL_NAME" != "Agent" ] && [ "$TOOL_NAME" != "Task" ]; then
    exit 0
fi

MODEL=$(printf '%s' "$INPUT" | jq -r '.tool_input.model // ""')

if [ -z "$MODEL" ]; then
    printf 'BLOCKED: Agent/Task calls MUST set model field. Use "opus" for every edit/test/review, "fable" for architect and spec-verifier. See CLAUDE.md §5.\n' >&2
    exit 1
fi

exit 0
