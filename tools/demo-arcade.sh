#!/usr/bin/env bash
# Deterministic, zero-token driver for the README's terminal recording.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
salvo="$repo_root/salvo"
tmp_root="$(mktemp -d "${TMPDIR:-/tmp}/salvo-arcade-demo.XXXXXX")"
work="$tmp_root/work"
stub="$tmp_root/fake-claude"
grid=""

mkdir -p "$work" "$tmp_root/home" "$tmp_root/state" "$tmp_root/seeds" "$tmp_root/tmux"
export HOME="$tmp_root/home"
export TMUX_TMPDIR="$tmp_root/tmux"
unset TMUX
export SALVO_CLAUDE_BIN="$stub"
export SALVO_STATE_DIR="$tmp_root/state"
export SALVO_SEEDS_DIR="$tmp_root/seeds"
export SALVO_LOG_PROMPTS=1
export TERM=xterm-256color

cleanup() {
  set +e
  if [ -n "$grid" ]; then
    "$salvo" vent --spray "${grid#salvo-}" >/dev/null 2>&1
  fi
  tmux kill-server >/dev/null 2>&1
  pkill -9 -f "$stub" >/dev/null 2>&1
  rm -rf "$tmp_root"
}
trap cleanup EXIT HUP INT TERM

cat > "$stub" <<'STUB'
#!/usr/bin/env bash
if [ "${1:-}" = "agents" ]; then echo '[]'; exit 0; fi
if [ "${1:-}" = "--version" ]; then echo "9.9.9 (Demo Claude)"; exit 0; fi

sid=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --session-id) sid="$2"; shift 2 ;;
    --resume|-r) shift 2 ;;
    --fork-session) shift ;;
    --append-system-prompt|--append-system-prompt-file|--max-turns|--model|--effort|--setting-sources|--mcp-config|--tools|--permission-mode|--name) shift 2 ;;
    --append-system-prompt=*|--append-system-prompt-file=*|--max-turns=*|--model=*|--effort=*|--setting-sources=*|--mcp-config=*|--tools=*|--permission-mode=*|--name=*) shift ;;
    *) shift ;;
  esac
done

key=$(python3 -c "import os,re; print(re.sub(r'[^a-zA-Z0-9]','-',os.getcwd()))")
dir="$HOME/.claude/projects/$key"
mkdir -p "$dir"
if [ -n "$sid" ]; then
  printf '{"sessionId":"%s","cwd":"%s","gitBranch":"demo","type":"assistant"}\n' \
    "$sid" "$PWD" > "$dir/$sid.jsonl"
fi
sleep 600
STUB
chmod +x "$stub"

prompt() {
  printf '\n\033[1;36m$ %s\033[0m\n' "$*"
}

cd "$work"
key="$(python3 -c "import os,re; print(re.sub(r'[^a-zA-Z0-9]','-',os.getcwd()))")"
project_dir="$HOME/.claude/projects/$key"

clear
printf '\033[1mSALVO · arcade lifecycle\033[0m\n'
printf 'Real Salvo + tmux, fake Claude, isolated temp project, zero tokens.\n'
sleep 0.7

prompt "salvo arcade"
"$salvo" arcade
sleep 0.8

prompt 'salvo spray --targets parser,docs,tests -- "inspect each target"'
spray_out="$tmp_root/spray.out"
"$salvo" spray --targets parser,docs,tests -- "inspect each target" | tee "$spray_out"
grid="$(awk '$1=="grid"{print $2; exit}' "$spray_out")"
first_short="$(awk '$1=="beam"{print $4; exit}' "$spray_out")"

first_file=""
for _ in $(seq 1 30); do
  if [ -d "$project_dir" ]; then
    first_file="$(find "$project_dir" -maxdepth 1 -name "$first_short*.jsonl" -print -quit)"
    [ -n "$first_file" ] && break
  fi
  sleep 0.1
done
if [ -z "$first_file" ]; then
  printf 'demo setup error: transcript for %s was not created\n' "$first_short" >&2
  exit 1
fi
first_sid="$(basename "$first_file" .jsonl)"
sleep 0.8

prompt "salvo arcade"
"$salvo" arcade
sleep 0.9

printf '\n\033[2m(demo fixture: three child transcripts land under %s)\033[0m\n' "$first_short"
mkdir -p "$project_dir/$first_sid/subagents" "$project_dir/$first_sid/workflows"
printf '{"type":"subagent","name":"reviewer"}\n' > "$project_dir/$first_sid/subagents/reviewer.jsonl"
printf '{"type":"subagent","name":"tester"}\n' > "$project_dir/$first_sid/subagents/tester.jsonl"
printf '{"type":"workflow","name":"arcade-demo"}\n' > "$project_dir/$first_sid/workflows/arcade-demo.jsonl"
sleep 0.6

prompt "salvo arcade"
"$salvo" arcade
sleep 0.9

prompt "salvo arcade --watch --interval 0.8"
python3 - "$salvo" <<'PY'
import signal
import subprocess
import sys

proc = subprocess.Popen([sys.argv[1], "arcade", "--watch", "--interval", "0.8"])
try:
    proc.wait(timeout=2.6)
except subprocess.TimeoutExpired:
    proc.send_signal(signal.SIGINT)
    try:
        proc.wait(timeout=1)
    except subprocess.TimeoutExpired:
        proc.terminate()
        proc.wait(timeout=1)
PY
sleep 0.4

prompt "salvo vent --spray ${grid#salvo-}"
"$salvo" vent --spray "${grid#salvo-}"
grid=""
sleep 0.7

prompt "salvo arcade"
"$salvo" arcade
sleep 0.8
