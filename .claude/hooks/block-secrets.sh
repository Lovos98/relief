#!/bin/bash
# PreToolUse hook for Write|Edit: block writing files that contain secret patterns.
# Inspired by TheDecipherist's claude-code-mastery starter kit (block-secrets.py).
# Scans the content the agent is about to write/edit and blocks if it matches
# common secret patterns (API keys, tokens, .env-style credentials).
#
# Reads JSON on stdin with tool_input.file_path and tool_input.content (Write)
# or tool_input.new_string (Edit).
# Exit code 2 + structured JSON on stdout blocks the tool call.

set -euo pipefail

INPUT=$(cat)
TOOL_NAME=$(echo "$INPUT" | jq -r '.tool_name // empty')
FILE=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')

# Skip non-Write/Edit tool calls
if [[ "$TOOL_NAME" != "Write" && "$TOOL_NAME" != "Edit" ]]; then
  exit 0
fi

# Pull content depending on tool
if [[ "$TOOL_NAME" == "Write" ]]; then
  CONTENT=$(echo "$INPUT" | jq -r '.tool_input.content // empty')
else
  CONTENT=$(echo "$INPUT" | jq -r '.tool_input.new_string // empty')
fi

# Allow files that are explicitly templates/docs talking about secrets
if [[ "$FILE" =~ \.example$|\.template$|README|docs/spec\.md|docs/superpowers/ ]]; then
  exit 0
fi

# Allow committed test fixtures that reference fake/example tokens
if [[ "$FILE" =~ /tests?/fixtures/|/__tests__/|/test-fixtures/ ]]; then
  exit 0
fi

VIOLATIONS=""

# AWS access key pattern
if echo "$CONTENT" | grep -qE 'AKIA[0-9A-Z]{16}'; then
  VIOLATIONS="${VIOLATIONS}- AWS access key (AKIA...)\n"
fi

# AWS secret pattern (40 chars after aws_secret)
if echo "$CONTENT" | grep -qiE 'aws_secret[_a-z]*[[:space:]]*=[[:space:]]*["'\''][A-Za-z0-9/+=]{40}["'\'']'; then
  VIOLATIONS="${VIOLATIONS}- AWS secret access key\n"
fi

# Generic API token: long base64-ish string after token-like assignment
# Excludes obvious placeholders like PLACEHOLDER, EXAMPLE, dummy
if echo "$CONTENT" | grep -qE '(api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token)["'\''[:space:]]*[:=][[:space:]]*["'\''][A-Za-z0-9_/+=-]{32,}["'\'']' \
   && ! echo "$CONTENT" | grep -qiE 'PLACEHOLDER|EXAMPLE|YOUR-TOKEN|TODO|TEST-KEY|dummy|fake'; then
  VIOLATIONS="${VIOLATIONS}- Generic API key/token assignment with long opaque value\n"
fi

# Anthropic API key
if echo "$CONTENT" | grep -qE 'sk-ant-[A-Za-z0-9_-]{40,}'; then
  VIOLATIONS="${VIOLATIONS}- Anthropic API key (sk-ant-...)\n"
fi

# OpenAI API key
if echo "$CONTENT" | grep -qE 'sk-[A-Za-z0-9_-]{40,}' && ! echo "$CONTENT" | grep -qE 'sk-ant-'; then
  VIOLATIONS="${VIOLATIONS}- OpenAI-style API key (sk-...)\n"
fi

# GitHub PAT
if echo "$CONTENT" | grep -qE '(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}'; then
  VIOLATIONS="${VIOLATIONS}- GitHub personal access token (gh*_...)\n"
fi

# Service-role JWT pattern (eyJ... base64-encoded JWT)
# Only flag when assigned to something looking like SERVICE_ROLE
if echo "$CONTENT" | grep -qiE 'service[_-]?role[_-]?key["'\''[:space:]]*[:=][[:space:]]*["'\'']eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+["'\'']'; then
  VIOLATIONS="${VIOLATIONS}- Service-role JWT in source\n"
fi

# .env-style credential lines in non-.env files
if [[ ! "$FILE" =~ \.env|\.envrc ]] && \
   echo "$CONTENT" | grep -qE '^[[:space:]]*(DATABASE_URL|DB_PASSWORD|SECRET_KEY|JWT_SECRET|PRIVATE_KEY)=' ; then
  VIOLATIONS="${VIOLATIONS}- .env-style credential assignment in source file\n"
fi

# In actual .env files: flag bare (unquoted) JWT values — the format env files use.
# The quoted-value check above misses these because env values are typically unquoted.
# .env.example / .env.*.example are already exited-early at line 30.
if [[ "$FILE" =~ \.env ]]; then
  if echo "$CONTENT" | grep -qE '^[A-Z_]+=eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+'; then
    VIOLATIONS="${VIOLATIONS}- JWT value (eyJ...) in env file — put secrets in .env.local, never in .env\n"
  fi
fi

if [[ -n "$VIOLATIONS" ]]; then
  jq -n --arg file "$FILE" --arg violations "$VIOLATIONS" '{
    decision: "block",
    reason: ("Potential secret in " + $file + ":\n" + $violations + "\nIf this is a false positive, place the value in .env.local (gitignored) or use a placeholder in source. To override, ask the user.")
  }'
fi

exit 0
