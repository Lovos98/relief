#!/usr/bin/env bash
# PreToolUse hook — blocks redundant Bash commands that have dedicated Claude tools.
# Also blocks npm/yarn (pnpm-only project).
#
# Reads tool-call JSON from stdin. Parses tool_input.command.
# Splits the command into pipeline/chain segments (on unquoted | ; & operators),
# strips leading env-var assignments per segment, then checks each segment's
# first token. Catches banned binaries hidden behind `x && grep`, `x | grep`, etc.
# Exit 1 = block. Exit 0 = allow.

set -euo pipefail

INPUT=$(cat)

COMMAND=$(printf '%s' "$INPUT" | python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
    print(data.get('tool_input', {}).get('command', ''))
except Exception:
    print('')
")

# Extract the command, then emit its chain/pipeline segments one per line.
# Splitting is quote-aware: | ; & inside single/double quotes do not split.
SEGMENTS=$(printf '%s' "$INPUT" | python3 -c "
import sys, json

try:
    data = json.load(sys.stdin)
    cmd = data.get('tool_input', {}).get('command', '')
except Exception:
    cmd = ''

segments = []
buf = []
quote = None      # None, \"'\" or '\"'
escaped = False
for ch in cmd:
    if escaped:
        buf.append(ch)
        escaped = False
        continue
    if ch == '\\\\' and quote != \"'\":
        buf.append(ch)
        escaped = True
        continue
    if quote:
        buf.append(ch)
        if ch == quote:
            quote = None
        continue
    if ch in ('\"', \"'\"):
        quote = ch
        buf.append(ch)
        continue
    if ch in ('|', ';', '&'):
        segments.append(''.join(buf))
        buf = []
        continue
    buf.append(ch)
segments.append(''.join(buf))

for seg in segments:
    seg = seg.strip()
    if seg:
        print(seg)
")

if [ -z "$SEGMENTS" ]; then
    exit 0
fi

# Extract the actual command binary from one chain/pipeline segment:
# strip leading env-var assignments (FOO=bar BAZ=qux cmd ...), then take
# the first token and reduce a path like /usr/bin/grep to its basename.
segment_binary() {
    local stripped="$1"
    while true; do
        local first_token
        first_token=$(printf '%s' "$stripped" | awk '{print $1}')
        if printf '%s' "$first_token" | grep -qE '^[A-Za-z_][A-Za-z0-9_]*='; then
            stripped=$(printf '%s' "$stripped" | sed 's/^[^ ]* *//')
        else
            break
        fi
    done
    local binary
    binary=$(printf '%s' "$stripped" | awk '{print $1}')
    basename "$binary"
}

# Iterate segments; block on the first banned binary found.
while IFS= read -r SEGMENT; do
    [ -z "$SEGMENT" ] && continue
    BINARY=$(segment_binary "$SEGMENT")

    TOOL_MSG=""
    PM_MSG=""

    case "$BINARY" in
        grep|egrep|fgrep|rg)
            TOOL_MSG="Use the Grep tool instead of Bash grep/rg."
            ;;
        find)
            TOOL_MSG="Use the Glob tool instead of Bash find."
            ;;
        cat|head|tail)
            TOOL_MSG="Use the Read tool instead of Bash cat/head/tail. Pass offset+limit for large files."
            ;;
        wc|awk|sed)
            TOOL_MSG="Use Grep/Read/Glob tools instead of Bash wc/awk/sed."
            ;;
        npm)
            PM_MSG="This is a pnpm project — use \`pnpm\` instead of \`npm\`."
            ;;
        yarn)
            PM_MSG="This is a pnpm project — use \`pnpm\` instead of \`yarn\`."
            ;;
    esac

    if [ -n "$TOOL_MSG" ]; then
        printf 'BLOCKED: %s\nCommand was: %s\n' "$TOOL_MSG" "$COMMAND" >&2
        exit 1
    fi

    if [ -n "$PM_MSG" ]; then
        printf 'BLOCKED: %s\nCommand was: %s\n' "$PM_MSG" "$COMMAND" >&2
        exit 1
    fi
done <<EOF
$SEGMENTS
EOF

exit 0
