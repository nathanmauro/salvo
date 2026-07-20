#!/bin/sh
set -eu

repo_root=$(CDPATH='' cd "$(dirname "$0")/.." && pwd)
builder="$repo_root/tools/seed-builder.py"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
export HOME="$tmp/home"

sid="12345678-1234-4234-8234-123456789abc"
transcript_dir="$HOME/.claude/projects/demo-project"
out="$tmp/seed.md"
mkdir -p "$transcript_dir"
printf '%s\n' \
  '{"sessionId":"12345678-1234-4234-8234-123456789abc","cwd":"/tmp/demo","gitBranch":"demo","type":"user","message":{"role":"user","content":"inspect the parser"}}' \
  '{"sessionId":"12345678-1234-4234-8234-123456789abc","cwd":"/tmp/demo","type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"parser reviewed"},{"type":"tool_use","name":"ignored"}]}}' \
  > "$transcript_dir/$sid.jsonl"

python3 "$builder" --handoff "${sid%%-*}" --out "$out"

pass=0
fail=0
ok() { printf '  ok   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf '  FAIL %s\n' "$1"; fail=$((fail + 1)); }
check() {
  label=$1
  shift
  if "$@"; then ok "$label"; else bad "$label"; fi
}

check "builder writes the expected seed heading" grep -q '^# salvo seed$' "$out"
check "builder includes user context" grep -q 'inspect the parser' "$out"
check "builder includes assistant context" grep -q 'parser reviewed' "$out"
check "builder writes output with mode 0600" test "$(stat -f '%Lp' "$out")" = "600"

printf '%s\n' '---'
printf 'passed: %s   failed: %s\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
