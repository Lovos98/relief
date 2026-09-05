#!/bin/bash
# PostToolUse hook (non-blocking advisory): when a file under src/ is edited
# and imports a key library, remind the agent to check context7 for the latest
# docs/security advisories on that library.
#
# Always exits 0 (non-blocking). Fires only when the diff touches an import
# line — trivial edits that don't add or change imports are silent.

INPUT=$(cat)
FILE=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')

# Only TypeScript/JavaScript source files under src/
if [[ -z "$FILE" ]] || [[ ! "$FILE" =~ /src/.*\.(ts|tsx|js|jsx)$ ]]; then
  exit 0
fi

# Skip vendored/generated
if [[ "$FILE" =~ node_modules|/dist/|/coverage/|/test-results/|/playwright-report/ ]]; then
  exit 0
fi

# Check whether any import line was changed in the diff.
DIFF=$(git diff --unified=0 "$FILE" 2>/dev/null || true)
if [[ -z "$DIFF" ]]; then
  # File is untracked (new file) — scan the whole file for imports.
  DIFF=$(grep -n "^import" "$FILE" 2>/dev/null || true)
fi

# Libraries of interest. Plain arrays, not `declare -A`: macOS ships bash 3.2,
# which rejects associative arrays and collapses every key to index 0.
LIBS_OF_INTEREST="react three @react-three/fiber @react-three/drei zustand"

TRIGGERED=()
for pattern in $LIBS_OF_INTEREST; do
  if echo "$DIFF" | grep -q "import.*['\"]${pattern}"; then
    TRIGGERED+=("${pattern}")
  fi
done

if [[ ${#TRIGGERED[@]} -gt 0 ]]; then
  LIBS=$(printf ", %s" "${TRIGGERED[@]}")
  LIBS="${LIBS:2}"  # strip leading ", "
  echo "[advisory] You touched ${FILE} which imports ${LIBS}. Consider checking context7 for the latest docs/security advisories on this library if you haven't recently." >&2
fi

exit 0
