#!/usr/bin/env bash
# shellcheck disable=SC2034 # Assertions intentionally consume variables through eval.
# test_salvo_smoke.sh — end-to-end smoke test for `salvo`.
#
# Drives the real tmux/pgid/radar/vent machinery with a STUB claude (injected via
# $SALVO_CLAUDE_BIN) so it is deterministic and spends zero real-claude tokens.
# Asserts the load-bearing invariants from the salvo design:
#   1. fire lands a transcript at the deterministic pre-minted path
#   2. radar lists the shot live (re-derived from tmux), state=in-flight
#   3. the shot is independent of salvo (salvo already exited -> "kill salvo, shot lives")
#   4. vent group-kills the shot cleanly (the leaf process is gone afterward)
#   5. vent --force REFUSES a protected (--bg-spare) pid
#   6. `continue` guards against "no thread to continue" in an empty repo
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SALVO="$HERE/../salvo"
pass=0; fail=0
ok()   { printf '  ok   %s\n' "$1"; pass=$((pass+1)); }
bad()  { printf '  FAIL %s\n' "$1"; fail=$((fail+1)); }
check(){ if eval "$2"; then ok "$1"; else bad "$1"; fi; }
# poll until COND is true or ~5s elapse — drains a vent's TERM->KILL grace window so a
# later "radar is clear" assertion never races a still-dying group. Never fails a test;
# it just bounds the wait (the assertion that follows is what actually grades).
wait_until(){ for _ in $(seq 1 25); do eval "$1" && return 0; sleep 0.2; done; return 0; }

command -v tmux >/dev/null || { echo "tmux required"; exit 2; }

# --- isolated sandbox ------------------------------------------------------
TEST_ROOT="$(mktemp -d)"
TMPCWD="$TEST_ROOT/work"
mkdir -p "$TMPCWD" "$TEST_ROOT/home" "$TEST_ROOT/tmux" "$TEST_ROOT/state" "$TEST_ROOT/seeds"
chmod 0750 "$TEST_ROOT/state"
export HOME="$TEST_ROOT/home"
export TMUX_TMPDIR="$TEST_ROOT/tmux"
unset TMUX
export SALVO_STATE_DIR="$TEST_ROOT/state"
export SALVO_SEEDS_DIR="$TEST_ROOT/seeds"   # charged: pre-built <key>-latest.md lookup
STUB="$TMPCWD/fake-claude"
SEED_BUILDER_STUB="$TMPCWD/fake-seed-builder"   # charged: injected via SALVO_SEED_BUILDER
SPARE_PID=""
FAKE_PIDS=""        # foreign-agent stand-in processes (radar --all classification)
LOCK_PIDS=""        # lock resume/fork pane leaves (group-killed in cleanup)
SPRAY_PIDS=""       # spray grid beam leaves (group-killed in cleanup)
SPRAY_GRIDS=""      # spray grid session names (salvo-<uuid8>; killed in cleanup)
CHARGED_PIDS=""     # charged shot pane leaves (group-killed in cleanup)
CHARGED_SESS=""     # charged shot session names (salvo-<uuid8>; killed in cleanup)
DECOY_SESS=""       # unmarked salvo-* decoy sessions (provenance test; killed in cleanup)
KEY=""; PROJDIR=""   # resolved after cd (macOS /var -> /private/var symlink)

cleanup() {
  [ -n "${SID:-}" ] && "$SALVO" vent "${SID:0:8}" >/dev/null 2>&1
  # explicitly clear every spray grid + charged session this run spawned (salvo-<uuid8>
  # won't match the name-pattern sweep below, since its id is not the fresh SID).
  for g in $SPRAY_GRIDS $CHARGED_SESS $DECOY_SESS; do tmux kill-session -t "$g" 2>/dev/null; done
  # kill EVERY salvo-* session this run spawned (fresh/cont/lock/fork) by group, so
  # no stub-claude pane leaf survives the test.
  tmux list-sessions -F '#{session_name}' 2>/dev/null | grep '^salvo-' | while read -r s; do
    case "$s" in
      salvo-"${SID:0:8}"*|salvo-cont-*|salvo-lock-*|salvo-fork-*)
        tmux kill-session -t "$s" 2>/dev/null;;
    esac
  done
  [ -n "$SPARE_PID" ] && kill -9 "$SPARE_PID" 2>/dev/null
  for p in $FAKE_PIDS $LOCK_PIDS $SPRAY_PIDS $CHARGED_PIDS; do kill -9 "$p" 2>/dev/null; done
  # Belt-and-suspenders: nuke EVERY process whose argv carries this run's unique stub
  # path. A beam can outlive its captured pid (macOS recycles a pgid mid-teardown), so a
  # by-pid sweep alone can leak an orphan stub that then pollutes the NEXT run's radar.
  pkill -9 -f "$STUB" 2>/dev/null
  tmux kill-server >/dev/null 2>&1
  rm -rf "$TEST_ROOT"
}
trap cleanup EXIT

cat > "$STUB" <<'STUB_EOF'
#!/usr/bin/env bash
# stub claude: a few modes.
#   `claude agents --json`  -> echo a deterministic FOREIGN-shot array from a
#       file the test writes ($SALVO_FAKE_AGENTS), mirroring real `claude agents
#       --json`. Lets us drive radar --all with zero real claude.
#   `claude --version`       -> a deterministic version (drives lock's version-
#       mismatch WARN against a fixture transcript that records a different one).
#   `claude --session-id …`  -> write a deterministic transcript, then sleep,
#       simulating a live shot whose argv still carries --session-id (so radar
#       can read the sid via `ps`, like real claude + its child MCP servers).
#   `claude --resume <sid> [--fork-session]` -> the lock transport: keep --resume
#       in the argv and sleep, so radar reads the sid back (resume-in-place) and a
#       fork (--fork-session present) deliberately exposes NO sid to radar.
#   `claude --session-id … --append-system-prompt[-file] <seed>` -> charged transport:
#       both forms are consumed as PAIRS, and their tokens stay in the live argv so
#       the smoke suite can verify delivery without invoking a real Claude session.
if [ "${1:-}" = "agents" ]; then
  if [ -n "${SALVO_FAKE_AGENTS:-}" ] && [ -f "$SALVO_FAKE_AGENTS" ]; then
    cat "$SALVO_FAKE_AGENTS"
  else
    echo '[]'
  fi
  exit 0
fi
if [ "${1:-}" = "--version" ]; then echo "9.9.9 (Stub Claude)"; exit 0; fi
sid=""
while [ $# -gt 0 ]; do
  case "$1" in
    --session-id) sid="$2"; shift 2;;
    --resume|-r) shift 2;;
    --fork-session) shift;;
    --append-system-prompt|--append-system-prompt-file) shift 2;;
    --max-turns|--model|--effort|--setting-sources|--mcp-config|--tools|--permission-mode|--name) shift 2;;
    --max-turns=*|--model=*|--effort=*|--setting-sources=*|--mcp-config=*|--tools=*|--permission-mode=*|--name=*) shift;;
    *) shift;;
  esac
done
key=$(python3 -c "import re,os;print(re.sub(r'[^a-zA-Z0-9]','-',os.getcwd()))")
dir="$HOME/.claude/projects/$key"; mkdir -p "$dir"
[ -n "$sid" ] && printf '{"sessionId":"%s","cwd":"%s","type":"smoke"}\n' "$sid" "$PWD" > "$dir/$sid.jsonl"
# NOT exec: keep this process (carrying the original argv) as the pane leaf so
# radar can read the sid via `ps`, mirroring real claude + its child MCP servers.
sleep 600
STUB_EOF
chmod +x "$STUB"
export SALVO_CLAUDE_BIN="$STUB"

# stub seed-builder (charged / Slice 4): stands in for `build-seed.js --handoff <sid>
# --out <path>` so the smoke test NEVER runs the real node renderer (which reads the
# real Logseq graph) and spends zero real-claude tokens. $SEED_MODE selects behavior:
#   small (default) -> write a tiny REAL seed, exit 0            (inline delivery)
#   big             -> write a >8KB seed, exit 0       (--append-system-prompt-file delivery)
#   degraded        -> write a seed but emit the loud DEGRADED WARN, exit 0  (charged REFUSES)
#   fail            -> exit nonzero                              (charged REFUSES)
#   empty           -> write a 0-byte seed, exit 0              (charged REFUSES)
cat > "$SEED_BUILDER_STUB" <<'SEED_EOF'
#!/usr/bin/env bash
out=""; sid=""
while [ $# -gt 0 ]; do
  case "$1" in --handoff) sid="$2"; shift 2;; --out) out="$2"; shift 2;; *) shift;; esac
done
mode="${SEED_MODE:-small}"
case "$mode" in
  fail) echo "stub seed builder: deliberate failure" >&2; exit 3;;
  empty) : > "$out"; exit 0;;
  big) python3 -c "open('$out','w').write('SEEDMARKER big seed\n'+'x'*9000)"; exit 0;;
  degraded)
    printf 'SEEDMARKER degraded tail for %s\n' "$sid" > "$out"
    echo "WARN: seed falling back to DEGRADED raw-jsonl tail — extract-session.js failed: stub" >&2
    exit 0;;
  *) printf 'SEEDMARKER distilled seed for %s\n' "$sid" > "$out"; exit 0;;
esac
SEED_EOF
chmod +x "$SEED_BUILDER_STUB"
export SALVO_SEED_BUILDER="$SEED_BUILDER_STUB"

cd "$TMPCWD" || exit 2
KEY="$(python3 -c "import re,os;print(re.sub(r'[^a-zA-Z0-9]','-',os.getcwd()))")"
PROJDIR="$HOME/.claude/projects/$KEY"
echo "salvo smoke test (sandbox: $TMPCWD -> $(pwd -P))"

# --- 6. continue guard (empty repo) ---------------------------------------
"$SALVO" continue >/dev/null 2>&1
check "continue refuses an empty repo (no thread to continue)" "[ $? -ne 0 ]"

# --- 0. model / extra Claude args -----------------------------------------
DRY_MODEL="$("$SALVO" fresh --dry-run --model sonnet --effort low --max-turns 1 -- "model smoke")"
check "fresh --model/--effort dry-run forwards Claude options" \
  "printf '%s' \"\$DRY_MODEL\" | grep -q -- '--model sonnet --effort low --session-id'"

DRY_ENV="$(SALVO_CLAUDE_ARGS='--model claude-sonnet-4-6 --effort low --setting-sources local' "$SALVO" fresh --dry-run -- "env smoke")"
check "SALVO_CLAUDE_ARGS dry-run forwards global Claude options" \
  "printf '%s' \"\$DRY_ENV\" | grep -q -- '--model claude-sonnet-4-6 --effort low --setting-sources local --session-id'"

SALVO_CLAUDE_ARGS='--session-id bad' "$SALVO" fresh --dry-run -- "bad env" >/dev/null 2>&1
check "SALVO_CLAUDE_ARGS refuses salvo-owned transport flags" "[ $? -ne 0 ]"

# --- 1. fire --------------------------------------------------------------
OUT="$("$SALVO" fresh --model sonnet --effort low --json -- "smoke shot")"
SID="$(printf '%s' "$OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["sid"])' 2>/dev/null)"
TPATH="$(printf '%s' "$OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["transcript"])' 2>/dev/null)"
PID="$(printf '%s' "$OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])' 2>/dev/null)"
check "fresh returned a session id" "[ -n '$SID' ]"
sleep 1  # let the stub write its transcript
check "Salvo preserves the mode of an existing custom state directory" \
  "[ \"\$(stat -f '%Lp' '$SALVO_STATE_DIR')\" = '750' ]"
check "Salvo writes its advisory log with mode 0600" \
  "[ \"\$(stat -f '%Lp' '$SALVO_STATE_DIR/shots.jsonl')\" = '600' ]"

DEFAULT_STATE_HOME="$TEST_ROOT/default-state-home"
mkdir -p "$DEFAULT_STATE_HOME"
DEFAULT_STATE_RC=0
env -u SALVO_STATE_DIR HOME="$DEFAULT_STATE_HOME" python3 - "$SALVO" <<'PY' || DEFAULT_STATE_RC=$?
from importlib.machinery import SourceFileLoader
import stat
import sys

salvo = SourceFileLoader("salvo_default_state_test", sys.argv[1]).load_module()
salvo.record_shot({"sid": "test", "salvo_id": "salvo-test", "pane": "%0"})
mode = stat.S_IMODE(salvo.STATE_DIR.stat().st_mode)
assert mode == 0o700, oct(mode)
assert stat.S_IMODE(salvo.SHOTS_LOG.stat().st_mode) == 0o600
PY
check "Salvo creates its default state directory and log privately" "[ '$DEFAULT_STATE_RC' -eq 0 ]"

# --- 1. transcript at deterministic path ----------------------------------
check "transcript lands at pre-minted deterministic path" "[ -f '$TPATH' ]"
check "deterministic path matches the key_from_cwd formula" "[ '$TPATH' = '$PROJDIR/$SID.jsonl' ]"

# --- 2. radar lists it live -----------------------------------------------
RADAR="$("$SALVO" radar --json)"
check "radar lists the shot by sid" "printf '%s' \"\$RADAR\" | grep -q '$SID'"
check "radar marks it in-flight" "printf '%s' \"\$RADAR\" | grep -q in-flight"
check "radar exposes model/effort for a live fresh shot" \
  "printf '%s' \"\$RADAR\" | grep -q -- '--model sonnet --effort low --session-id $SID'"

# Prompt labels can be disabled without losing process-control metadata.
NOLOG_MARKER="salvo-private-prompt-must-not-persist"
NOLOG_OUT="$(SALVO_LOG_PROMPTS=0 "$SALVO" fresh --json -- "$NOLOG_MARKER")"
NOLOG_PID="$(printf '%s' "$NOLOG_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])')"
NOLOG_TMUX="$(printf '%s' "$NOLOG_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["tmux"])')"
NOLOG_TPATH="$(printf '%s' "$NOLOG_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["transcript"])')"
CHARGED_PIDS="$CHARGED_PIDS $NOLOG_PID"; CHARGED_SESS="$CHARGED_SESS $NOLOG_TMUX"
check "SALVO_LOG_PROMPTS=0 omits prompt text from the advisory log" \
  "! grep -q '$NOLOG_MARKER' '$SALVO_STATE_DIR/shots.jsonl'"
"$SALVO" vent "$NOLOG_TMUX" >/dev/null 2>&1
wait_until "! kill -0 '$NOLOG_PID' 2>/dev/null"
check "a prompt-redacted shot remains normally ventable" "! kill -0 '$NOLOG_PID' 2>/dev/null"
rm -f "$NOLOG_TPATH"

# --- 1b. radar --lockable enumerates this repo's depth-1 transcripts -------
# the live fire above wrote $SID.jsonl at depth-1 under the sandbox key; seed a
# second, OLDER thread + a `<sid>/` subdir whose child file is NEWER than both.
OLD_SID="11111111-2222-3333-4444-555555555555"
printf '{"sessionId":"%s","cwd":"%s","gitBranch":"smoke-branch","version":"0.0.1","type":"smoke"}\n' \
  "$OLD_SID" "$(pwd -P)" > "$PROJDIR/$OLD_SID.jsonl"
touch -t 202001010000 "$PROJDIR/$OLD_SID.jsonl"   # force it OLD (mtime ordering + staleness WARN)
# a subagent file under <sid>/ that is the NEWEST thing on disk — must NOT appear
SUBDIR="$PROJDIR/$OLD_SID"; mkdir -p "$SUBDIR/subagents"
SUB_SID="99999999-8888-7777-6666-555555555555"
printf '{"sessionId":"%s","type":"subagent"}\n' "$SUB_SID" > "$SUBDIR/subagents/$SUB_SID.jsonl"
# a NON-uuid stray file at depth-1 — must NOT appear either
printf 'not a session\n' > "$PROJDIR/notes.jsonl"
LOCK="$("$SALVO" radar --lockable --json)"
check "radar --lockable lists the live fired sid" "printf '%s' \"\$LOCK\" | grep -q '$SID'"
check "radar --lockable lists the seeded older sid" "printf '%s' \"\$LOCK\" | grep -q '$OLD_SID'"
check "radar --lockable reads gitBranch label (defensive tail parse)" "printf '%s' \"\$LOCK\" | grep -q 'smoke-branch'"
check "radar --lockable is DEPTH-1 (excludes the <sid>/subagents child)" "! printf '%s' \"\$LOCK\" | grep -q '$SUB_SID'"
check "radar --lockable excludes non-uuid stray files" "! printf '%s' \"\$LOCK\" | grep -q 'notes.jsonl'"
# newest-first: the live shot (just written) outranks the back-dated older thread
LOCK_ORDER="$(printf '%s' "$LOCK" | python3 -c 'import json,sys; r=json.load(sys.stdin); print(r[0]["sid"])' 2>/dev/null)"
check "radar --lockable sorts newest-first (live shot atop the back-dated one)" "[ \"\$LOCK_ORDER\" = '$SID' ]"

# --- 3. shot is independent of salvo (salvo already exited) ----------------
check "shot process is alive after salvo returned (kill salvo -> shot lives)" "kill -0 '$PID' 2>/dev/null"

# --- 7. lock (resume vs fork) ---------------------------------------------
# $OLD_SID is quiesced (back-dated, no live process) -> lock must RESUME in place.
# It also records version 0.0.1 (vs the stub's 9.9.9) and is way older than the
# staleness threshold, so lock should WARN (to stderr) but still proceed.

# refusals (each must be nonzero, fire nothing) --------------------------------
"$SALVO" lock >/dev/null 2>&1
check "lock with no target refuses" "[ $? -ne 0 ]"
"$SALVO" lock 99999999 >/dev/null 2>&1   # the subagent sid is NOT a lockable depth-1 thread
check "lock refuses a prefix that matches no resumable thread" "[ $? -ne 0 ]"
"$SALVO" lock 1 --spray >/dev/null 2>&1
check "lock refuses spray x lock-resume (cannot resume one thread into N beams)" "[ $? -ne 0 ]"
SPRAY_MSG="$("$SALVO" lock 1 --spray 2>&1)"
check "the spray-resume refusal names the --fork escape hatch" "printf '%s' \"\$SPRAY_MSG\" | grep -qi 'fork'"
# '1' prefix matches BOTH $SID(maybe) and $OLD_SID? no — $SID is random. craft a
# truly ambiguous case: two threads sharing a prefix.
AMB_A="abcd0000-0000-0000-0000-000000000001"; AMB_B="abcd0000-0000-0000-0000-000000000002"
printf '{"sessionId":"%s","cwd":"%s","type":"smoke"}\n' "$AMB_A" "$(pwd -P)" > "$PROJDIR/$AMB_A.jsonl"
printf '{"sessionId":"%s","cwd":"%s","type":"smoke"}\n' "$AMB_B" "$(pwd -P)" > "$PROJDIR/$AMB_B.jsonl"
"$SALVO" lock abcd0000 >/dev/null 2>&1
check "lock refuses an ambiguous prefix (matches >1 thread)" "[ $? -ne 0 ]"
rm -f "$PROJDIR/$AMB_A.jsonl" "$PROJDIR/$AMB_B.jsonl"

# dry-run picks resume for a quiesced thread, fork for --fork --------------------
DRY_RESUME="$("$SALVO" lock "${OLD_SID:0:8}" --dry-run 2>/dev/null)"
check "lock dry-run picks RESUME-in-place for a quiesced thread" "printf '%s' \"\$DRY_RESUME\" | grep -q 'lock-resume'"
check "lock dry-run resume argv is --resume <sid> with NO --fork-session" \
  "printf '%s' \"\$DRY_RESUME\" | grep -q -- '--resume $OLD_SID' && ! printf '%s' \"\$DRY_RESUME\" | grep -q -- '--fork-session'"
DRY_FORK="$("$SALVO" lock "${OLD_SID:0:8}" --fork --dry-run 2>/dev/null)"
check "lock --fork forces a clone (lock-fork + --fork-session) even when quiesced" \
  "printf '%s' \"\$DRY_FORK\" | grep -q 'lock-fork' && printf '%s' \"\$DRY_FORK\" | grep -q -- '--fork-session'"

# stale + version WARNs land on stderr (advisory, never block) -------------------
LOCK_WARN="$("$SALVO" lock "${OLD_SID:0:8}" --dry-run 2>&1 >/dev/null)"
check "lock WARNs on a version-mismatched target (0.0.1 vs stub 9.9.9)" "printf '%s' \"\$LOCK_WARN\" | grep -qi 'version'"
check "lock WARNs on a stale target (back-dated 2020)" "printf '%s' \"\$LOCK_WARN\" | grep -qi 'stale'"

# live-fire RESUME on the quiesced thread --------------------------------------
LOUT="$("$SALVO" lock "${OLD_SID:0:8}" --json 2>/dev/null)"
LOCK_PID="$(printf '%s' "$LOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])' 2>/dev/null)"
LOCK_PGID="$(printf '%s' "$LOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pgid"])' 2>/dev/null)"
LOCK_FORKED="$(printf '%s' "$LOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["forked"])' 2>/dev/null)"
LOCK_PIDS="$LOCK_PIDS $LOCK_PID"
check "lock resume fired a live pane leaf" "kill -0 '$LOCK_PID' 2>/dev/null"
check "lock resume did NOT fork the quiesced thread" "[ \"\$LOCK_FORKED\" = 'False' ]"
check "lock pane is the bare claude leaf (pgid == pid; trailer-free transport)" "[ -n '$LOCK_PID' ] && [ '$LOCK_PID' = '$LOCK_PGID' ]"
sleep 0.5
check "lock resume pane argv carries --resume <sid> (radar can read it back)" \
  "ps -o command= -p '$LOCK_PID' | grep -q -- '--resume $OLD_SID'"
LRADAR="$("$SALVO" radar --json 2>/dev/null)"
check "radar reads the resumed sid back from the --resume argv" "printf '%s' \"\$LRADAR\" | grep -q '$OLD_SID'"

# locking the NOW-LIVE thread again must AUTO-FORK (concurrent --resume corrupts) -
FOUT="$("$SALVO" lock "${OLD_SID:0:8}" --json 2>/dev/null)"
FORK_PID="$(printf '%s' "$FOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])' 2>/dev/null)"
FORK_TMUX="$(printf '%s' "$FOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["tmux"])' 2>/dev/null)"
FORK_FORKED="$(printf '%s' "$FOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["forked"])' 2>/dev/null)"
FORK_LIVE="$(printf '%s' "$FOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["live"])' 2>/dev/null)"
LOCK_PIDS="$LOCK_PIDS $FORK_PID"
check "locking a LIVE thread auto-detects liveness" "[ \"\$FORK_LIVE\" = 'True' ]"
check "locking a LIVE thread AUTO-FORKS (never resume-in-place into a live transcript)" "[ \"\$FORK_FORKED\" = 'True' ]"
sleep 0.5
check "the auto-fork pane carries --fork-session" "ps -o command= -p '$FORK_PID' | grep -q -- '--fork-session'"
# the fork's new id is claude-minted (not in argv) -> radar must NOT relabel the
# fork pane as its untouched parent sid. only the resume pane shows $OLD_SID.
FRADAR="$("$SALVO" radar --json 2>/dev/null)"
FORK_SID_COUNT="$(printf '%s' "$FRADAR" | python3 -c 'import json,sys;print(sum(1 for s in json.load(sys.stdin) if s["sid"]=="'"$OLD_SID"'"))' 2>/dev/null)"
check "radar shows the parent sid for the RESUME pane only, not the FORK pane" "[ \"\$FORK_SID_COUNT\" = '1' ]"
check "radar recovers lock-fork metadata by tmux pane when the new sid is unknown" \
  "[ \"\$(printf '%s' \"\$FRADAR\" | python3 -c 'import json,sys; r=[s for s in json.load(sys.stdin) if s[\"tmux\"]==\"'$FORK_TMUX'\"]; print(r[0][\"charge\"] if r else \"\")')\" = 'lock-fork' ]"

# a lock-fired shot is ventable through the normal salvo path (bare-leaf transport)
LOCK_TMUX="$(printf '%s' "$LOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["tmux"])' 2>/dev/null)"
"$SALVO" vent "$FORK_TMUX" >/dev/null 2>&1
sleep 0.5
check "a lock fork shot is ventable (group-kill clears the leaf)" "! kill -0 '$FORK_PID' 2>/dev/null"
"$SALVO" vent "$LOCK_TMUX" >/dev/null 2>&1
sleep 0.5
check "a lock resume shot is ventable (group-kill clears the leaf)" "! kill -0 '$LOCK_PID' 2>/dev/null"

# --- 8. spray (the fireworks) ---------------------------------------------
# radar is clear again here (lock panes vented above), so the spray fan is asserted
# in isolation. Each beam is a separate shot (its own pre-minted sid + bare leaf) but
# all live in ONE collision-proof grid session salvo-<uuid8>.

# refusals — each must be nonzero and fire NOTHING -----------------------------
"$SALVO" spray >/dev/null 2>&1
check "spray with no --targets refuses" "[ $? -ne 0 ]"
"$SALVO" spray --targets a,b --charge charged >/dev/null 2>&1
check "spray --charge charged refuses (charged is deliberately single-shot)" "[ $? -ne 0 ]"
CHG_MSG="$("$SALVO" spray --targets a,b --charge charged 2>&1)"
check "the charged refusal explains the single-shot boundary" "printf '%s' \"\$CHG_MSG\" | grep -qi 'one seeded'"
"$SALVO" spray --targets a,b --charge lock-resume >/dev/null 2>&1
check "spray --charge lock-resume refuses (cannot resume one thread into N beams)" "[ $? -ne 0 ]"
LR_MSG="$("$SALVO" spray --targets a,b --charge lock-resume 2>&1)"
check "the lock-resume refusal names the --fork escape hatch" "printf '%s' \"\$LR_MSG\" | grep -qi 'fork'"
"$SALVO" spray --targets a,b --charge fork >/dev/null 2>&1
check "spray --charge fork without --from refuses" "[ $? -ne 0 ]"
"$SALVO" spray --charge fork --from deadbeef --targets a,b >/dev/null 2>&1
check "spray fork refuses a --from prefix that matches no resumable thread" "[ $? -ne 0 ]"
# cost gate: a fan above SALVO_MAX_SPRAY on a non-TTY refuses without --yes ------
SALVO_MAX_SPRAY=2 "$SALVO" spray --targets a,b,c </dev/null >/dev/null 2>&1
check "spray over SALVO_MAX_SPRAY refuses on a non-TTY without --yes (cost gate)" "[ $? -ne 0 ]"
GATE_MSG="$(SALVO_MAX_SPRAY=2 "$SALVO" spray --targets a,b,c </dev/null 2>&1)"
check "the cost-gate refusal names --yes" "printf '%s' \"\$GATE_MSG\" | grep -qi -- '--yes'"
# absolute backstop: a runaway fan past SALVO_MAX_KILL refuses even with --yes -----
SALVO_MAX_KILL=2 "$SALVO" spray --targets a,b,c --yes --dry-run </dev/null >/dev/null 2>&1
check "spray past SALVO_MAX_KILL refuses even with --yes (runaway backstop)" "[ $? -ne 0 ]"

# dry-run: fresh beams carry a distinct --session-id; fork beams carry --resume <src>
# --fork-session and NO --session-id (claude mints the forked id). -----------------
DRY_SPRAY="$("$SALVO" spray --targets red,green,blue --dry-run 2>/dev/null)"
check "spray dry-run fires nothing but enumerates all 3 beams" "[ \"\$(printf '%s' \"\$DRY_SPRAY\" | grep -c 'beam ')\" = '3' ]"
check "spray dry-run gives each fresh beam its own --session-id (distinct sids)" \
  "[ \"\$(printf '%s' \"\$DRY_SPRAY\" | grep -o -- '--session-id [0-9a-f-]*' | sort -u | wc -l | tr -d ' ')\" = '3' ]"

# $OLD_SID is quiesced + a known resumable thread for this repo — fork-spray it.
DRY_FORK_SPRAY="$("$SALVO" spray --charge fork --from "${OLD_SID:0:8}" --targets m,n --dry-run 2>/dev/null)"
check "spray fork dry-run resumes the src thread into each beam (--resume <src>)" \
  "printf '%s' \"\$DRY_FORK_SPRAY\" | grep -q -- '--resume $OLD_SID'"
check "spray fork dry-run beams carry --fork-session and NO --session-id (claude-minted id)" \
  "printf '%s' \"\$DRY_FORK_SPRAY\" | grep -q -- '--fork-session' && ! printf '%s' \"\$DRY_FORK_SPRAY\" | grep -q -- '--session-id'"

# live fire: 3 fresh beams into one grid -------------------------------------------
SP_OUT="$("$SALVO" spray --targets red,green,blue --json -- "spray work" 2>/dev/null)"
SP_GRID="$(printf '%s' "$SP_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["grid"])' 2>/dev/null)"
SPRAY_GRIDS="$SPRAY_GRIDS $SP_GRID"
SP_PIDS="$(printf '%s' "$SP_OUT" | python3 -c 'import json,sys;print(" ".join(b["pid"] for b in json.load(sys.stdin)["beams"]))' 2>/dev/null)"
SPRAY_PIDS="$SPRAY_PIDS $SP_PIDS"
check "spray returns a grid named salvo-<uuid8>" "printf '%s' '$SP_GRID' | grep -Eq '^salvo-[0-9a-f]{8}$'"
check "spray fired 3 beams" "[ \"\$(printf '%s' \"\$SP_OUT\" | python3 -c 'import json,sys;print(len(json.load(sys.stdin)[\"beams\"]))')\" = '3' ]"
sleep 1
# every beam is alive and an INDEPENDENT process (kill salvo -> the fan keeps flying)
SP_ALIVE=0; for p in $SP_PIDS; do kill -0 "$p" 2>/dev/null && SP_ALIVE=$((SP_ALIVE+1)); done
check "all 3 spray beams are alive after salvo returned (independent of salvo)" "[ '$SP_ALIVE' = '3' ]"
# each beam carries its OWN pre-minted sid: pgid == pid (bare-leaf transport, ventable)
check "every spray beam is a bare claude leaf (pgid == pid per beam)" \
  "[ \"\$(printf '%s' \"\$SP_OUT\" | python3 -c 'import json,sys; b=json.load(sys.stdin)[\"beams\"]; print(all(x[\"pid\"]==x[\"pgid\"] and x[\"pid\"] for x in b))')\" = 'True' ]"
check "spray beams have 3 DISTINCT pre-minted sids" \
  "[ \"\$(printf '%s' \"\$SP_OUT\" | python3 -c 'import json,sys; b=json.load(sys.stdin)[\"beams\"]; ids=[x[\"sid\"] for x in b]; print(len(set(ids))==3 and all(ids))')\" = 'True' ]"
# the fan is ONE tmux session (shared geometry) holding 3 panes (independent shots)
check "all 3 beams live in ONE grid tmux session" "[ \"\$(tmux list-panes -t '$SP_GRID' 2>/dev/null | wc -l | tr -d ' ')\" = '3' ]"
# radar re-derives all 3 beams live from tmux, all in-flight, all under the one grid
SRADAR="$("$SALVO" radar --json 2>/dev/null)"
check "radar lists all 3 spray beams" "[ \"\$(printf '%s' \"\$SRADAR\" | python3 -c 'import json,sys;print(sum(1 for s in json.load(sys.stdin) if s[\"tmux\"]==\"'\"$SP_GRID\"'\"))')\" = '3' ]"
check "radar marks the spray beams in-flight" "printf '%s' \"\$SRADAR\" | grep -q in-flight"
check "radar preserves each spray target as structured metadata" \
  "[ \"\$(printf '%s' \"\$SRADAR\" | python3 -c 'import json,sys; print(\",\".join(sorted(s[\"target\"] for s in json.load(sys.stdin) if s[\"tmux\"]==\"'$SP_GRID'\")))')\" = 'blue,green,red' ]"
DISPLAY_PROMPT="$(python3 -c 'from importlib.machinery import SourceFileLoader; m=SourceFileLoader("salvo_test", "'"$SALVO"'").load_module(); print(m.display_prompt("spray work\n\n[spray target: red]", "red", 40))')"
check "terminal tables flatten multiline spray prompts and lead with the target" \
  "[ \"\$DISPLAY_PROMPT\" = '[red] spray work' ]"
# each fresh beam wrote its own deterministic transcript at the pre-minted path
SP_XOK="$(printf '%s' "$SP_OUT" | python3 -c 'import json,sys,os; b=json.load(sys.stdin)["beams"]; print(all(os.path.isfile(x["transcript"]) for x in b))' 2>/dev/null)"
check "every fresh spray beam landed a transcript at its pre-minted path" "[ \"\$SP_XOK\" = 'True' ]"

# venting ONE beam by its sid composes with the existing vent path: it group-kills that
# beam's pane only, sparing the sibling beams (which share the grid session) — they keep
# flying and stay individually ventable, NOT orphaned and NOT swept by killing the grid.
SP_B0_SID="$(printf '%s' "$SP_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["beams"][0]["sid"])' 2>/dev/null)"
SP_B0_PID="$(printf '%s' "$SP_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["beams"][0]["pid"])' 2>/dev/null)"
SP_B1_PID="$(printf '%s' "$SP_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["beams"][1]["pid"])' 2>/dev/null)"
SP_B2_PID="$(printf '%s' "$SP_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["beams"][2]["pid"])' 2>/dev/null)"
"$SALVO" vent "${SP_B0_SID:0:8}" >/dev/null 2>&1
wait_until "! kill -0 '$SP_B0_PID' 2>/dev/null"
check "vent <beam-sid> group-killed exactly that one beam" "! kill -0 '$SP_B0_PID' 2>/dev/null"
check "venting one beam SPARES its grid siblings (not orphaned, not swept)" \
  "kill -0 '$SP_B1_PID' 2>/dev/null && kill -0 '$SP_B2_PID' 2>/dev/null"
check "the grid session survives with the 2 remaining beams" \
  "[ \"\$(tmux list-panes -t '$SP_GRID' 2>/dev/null | wc -l | tr -d ' ')\" = '2' ]"

# vent --spray kills the WHOLE (remaining) fan as a unit (group-kill each beam, clear grid)
SP_GID8="${SP_GRID#salvo-}"
"$SALVO" vent --spray "$SP_GID8" >/dev/null 2>&1
check "vent --spray exited 0" "[ $? -eq 0 ]"
# beam0 was already vented by sid above; vent --spray clears the 2 remaining beams, so
# the whole fan (all 3 leaves) is now gone. Drain the TERM->KILL grace before asserting.
wait_until "! tmux has-session -t '$SP_GRID' 2>/dev/null"
SP_DEAD=0; for p in $SP_PIDS; do kill -0 "$p" 2>/dev/null || SP_DEAD=$((SP_DEAD+1)); done
check "vent --spray group-killed the rest of the fan (all 3 leaves now gone)" "[ '$SP_DEAD' = '3' ]"
check "vent --spray cleared the grid tmux session" "! tmux has-session -t '$SP_GRID' 2>/dev/null"
# the original fresh laser ($SID) is still in flight here (vented only in section 4),
# so assert the GRID's beams are gone from radar, not that radar is globally empty.
SP_GRID_ROWS="$("$SALVO" radar --json | python3 -c 'import json,sys;print(sum(1 for s in json.load(sys.stdin) if s["tmux"]=="'"$SP_GRID"'"))')"
check "no spray-grid beams remain in radar after vent --spray" "[ \"\$SP_GRID_ROWS\" = '0' ]"
"$SALVO" vent --spray "$SP_GID8" >/dev/null 2>&1
check "vent --spray on a gone grid refuses (nothing to vent)" "[ $? -ne 0 ]"

# live fire a FORK fan, then assert radar does NOT relabel fork beams as the parent --
FS_OUT="$("$SALVO" spray --charge fork --from "${OLD_SID:0:8}" --targets m,n --json 2>/dev/null)"
FS_GRID="$(printf '%s' "$FS_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["grid"])' 2>/dev/null)"
SPRAY_GRIDS="$SPRAY_GRIDS $FS_GRID"
FS_PIDS="$(printf '%s' "$FS_OUT" | python3 -c 'import json,sys;print(" ".join(b["pid"] for b in json.load(sys.stdin)["beams"]))' 2>/dev/null)"
SPRAY_PIDS="$SPRAY_PIDS $FS_PIDS"
check "spray fork reports charge=spray-fork with the source sid" \
  "printf '%s' \"\$FS_OUT\" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d[\"charge\"]==\"spray-fork\" and d[\"src_sid\"]==\"'$OLD_SID'\"' 2>/dev/null"
sleep 1
check "every fork beam carries --fork-session (claude mints each forked id)" \
  "[ \"\$(for p in \$FS_PIDS; do ps -o command= -p \"\$p\"; done | grep -c -- '--fork-session')\" = '2' ]"
check "fork beams expose NO --session-id (forked id is claude-minted, not pre-minted)" \
  "! { for p in \$FS_PIDS; do ps -o command= -p \"\$p\"; done | grep -q -- '--session-id'; }"
# the parent thread is untouched: radar must NOT relabel a fork pane as the parent sid
FSRADAR="$("$SALVO" radar --json 2>/dev/null)"
check "radar does NOT relabel any fork beam as the untouched parent sid" \
  "[ \"\$(printf '%s' \"\$FSRADAR\" | python3 -c 'import json,sys;print(sum(1 for s in json.load(sys.stdin) if s[\"sid\"]==\"'$OLD_SID'\"))')\" = '0' ]"
# attach is a non-firing convenience: on a non-TTY it just prints the tmux command
SP_ATTACH="$("$SALVO" attach "${FS_GRID#salvo-}" </dev/null 2>/dev/null)"
check "salvo attach <grid> resolves a uuid8 to the grid session (prints tmux attach)" \
  "printf '%s' \"\$SP_ATTACH\" | grep -q -- 'tmux attach -t $FS_GRID'"
"$SALVO" attach no-such-grid </dev/null >/dev/null 2>&1
check "salvo attach refuses an unknown session" "[ $? -ne 0 ]"
"$SALVO" vent --spray "${FS_GRID#salvo-}" >/dev/null 2>&1
wait_until "! tmux has-session -t '$FS_GRID' 2>/dev/null"
FS_DEAD=0; for p in $FS_PIDS; do kill -0 "$p" 2>/dev/null || FS_DEAD=$((FS_DEAD+1)); done
check "vent --spray clears the fork fan too" "[ '$FS_DEAD' = '2' ]"
# all spray/fork grids are now drained — section 4's "radar is clear" must not race them.

# --- 5. --force refuses a protected pid -----------------------------------
bash -c 'exec -a "claude --bg-spare /tmp/x.claim.sock" sleep 600' &
SPARE_PID=$!
disown "$SPARE_PID" 2>/dev/null || true
sleep 0.3
"$SALVO" vent --force "$SPARE_PID" --yes >/dev/null 2>&1
check "vent --force REFUSES a --bg-spare protected pid" "[ $? -ne 0 ]"
check "the protected spare is still alive (not killed)" "kill -0 '$SPARE_PID' 2>/dev/null"

# --- 4. vent group-kills cleanly ------------------------------------------
"$SALVO" vent "${SID:0:8}" >/dev/null 2>&1
check "vent exited 0" "[ $? -eq 0 ]"
wait_until "! kill -0 '$PID' 2>/dev/null"
check "vented shot's leaf process is gone (group-kill worked)" "! kill -0 '$PID' 2>/dev/null"
# the laser we just vented is gone from radar — scoped to OUR sid, so the assertion is
# robust even if unrelated salvo sessions exist on the machine (radar is machine-global).
wait_until "! \"$SALVO\" radar --json | grep -q '$SID'"
check "vented laser is gone from radar (own shot drained)" "! \"$SALVO\" radar --json | grep -q '$SID'"

python3 - "$SALVO" >/dev/null <<'PY'
from importlib.machinery import SourceFileLoader
import sys

salvo = SourceFileLoader("salvo_vent_test", sys.argv[1]).load_module()
salvo._clear_pane = lambda shot: (_ for _ in ()).throw(AssertionError("pane was cleared"))
shot = {"sid": "", "tmux": "salvo-test", "pane": "%1", "dead": "0", "pgid": ""}
assert salvo._vent_shot(shot, False) is False

def denied(*_args, **_kwargs):
    raise PermissionError("test EPERM")

salvo.os.kill = denied
shot["pgid"] = "12345"
assert salvo._vent_shot(shot, False) is False
PY
check "a missing or unconfirmed group kill retains its pane for radar and retry" "[ $? -eq 0 ]"

# --- 1b. radar --all classifies FOREIGN shots by their LIVE argv -----------
# own shots are clear now, so the foreign feed is asserted in isolation. spawn
# three real processes with crafted argv (the same exec -a trick the protected
# test uses) and point a fake `claude agents --json` at their real PIDs, so
# classification MUST read each pid's argv — not the json — to label it.
bash -c 'exec -a "claude --bg-spare /tmp/y.claim.sock" sleep 600' & F_SPARE=$!
bash -c 'exec -a "claude --remote-control --foo" sleep 600' & F_REMOTE=$!
bash -c 'exec -a "claude --resume deadbeef" sleep 600' & F_AGENT=$!
FAKE_PIDS="$F_SPARE $F_REMOTE $F_AGENT"
for p in $FAKE_PIDS; do disown "$p" 2>/dev/null || true; done
sleep 0.3
export SALVO_FAKE_AGENTS="$TMPCWD/agents.json"
python3 - "$SALVO_FAKE_AGENTS" "$F_SPARE" "$F_REMOTE" "$F_AGENT" <<'PY'
import json,sys
path,sp,rm,ag=sys.argv[1:5]
rows=[
 {"pid":int(sp),"cwd":"/tmp/sp","kind":"background","sessionId":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","startedAt":1780000000000},
 {"pid":int(rm),"cwd":"/tmp/rm","kind":"interactive","sessionId":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","startedAt":1780000000000},
 {"pid":int(ag),"cwd":"/tmp/ag","kind":"interactive","sessionId":"cccccccc-cccc-cccc-cccc-cccccccccccc","startedAt":1780000000000,"name":"some foreign session"},
]
open(path,"w").write(json.dumps(rows))
PY
ALL="$("$SALVO" radar --all --json)"
check "radar --all returns the {shots,foreign} object shape" "printf '%s' \"\$ALL\" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert isinstance(d,dict) and \"shots\" in d and \"foreign\" in d' 2>/dev/null"
check "radar --all surfaces all 3 foreign shots" "[ \"\$(printf '%s' \"\$ALL\" | python3 -c 'import json,sys;print(len(json.load(sys.stdin)[\"foreign\"]))')\" = '3' ]"
# classification reads the LIVE pid argv (load-bearing per invariant 3)
KCLS="$(printf '%s' "$ALL" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(" ".join(sorted(f["pid"]+":"+f["kclass"] for f in d["foreign"])))')"
check "radar --all classifies the --bg-spare pid as spare" "printf '%s' \"\$KCLS\" | grep -q '$F_SPARE:spare'"
check "radar --all classifies the --remote-control pid as remote" "printf '%s' \"\$KCLS\" | grep -q '$F_REMOTE:remote'"
check "radar --all classifies a plain claude pid as foreign-agent" "printf '%s' \"\$KCLS\" | grep -q '$F_AGENT:foreign-agent'"
# the foreign feed is DISPLAY-ONLY: vent (no --force) must still refuse a foreign sid
"$SALVO" vent "aaaaaaaa" >/dev/null 2>&1
check "vent (no --force) REFUSES a foreign sid (display-only feed)" "[ $? -ne 0 ]"
check "the foreign spare survives a plain vent attempt" "kill -0 '$F_SPARE' 2>/dev/null"
# plain radar (no --all) stays a bare list AND never leaks foreign shots
check "plain radar (no --all) ignores the foreign feed" "! \"$SALVO\" radar --json | grep -qE 'aaaaaaaa|bbbbbbbb|cccccccc'"
unset SALVO_FAKE_AGENTS

# --- 9. charged (broader awareness) ---------------------------------------
# charged = `fresh` (a NEW pre-minted sid) carrying a REAL distilled seed. The seed is
# built by an INJECTED stub builder ($SALVO_SEED_BUILDER) so the real build-seed.js (and
# its Logseq graph read) is never touched and zero real-claude tokens are spent. radar is
# clear here ($SID vented in section 4; foreign feed unset above), so charged is asserted
# in isolation. $OLD_SID is a known quiesced, NON-live lockable thread for this repo, so it
# is a valid --from seed source AND the most-recent-prior fallback.

# REFUSALS: every degraded seed path must refuse and fire NOTHING (never a hollow charged)
# (a) no seed source at all — charged must refuse rather than fire a seedless 'charged'.
# Run with a fresh, EMPTY HOME so PROJECTS_ROOT (=$HOME/.claude/projects) holds zero
# transcripts and the seeds dir is empty: a hermetic "nothing to distill" environment that
# can't be contaminated by leftover threads under the shared temp-root project key.
CHG_EMPTY="$(mktemp -d)"; CHG_HOME="$(mktemp -d)"
( cd "$CHG_EMPTY" && HOME="$CHG_HOME" SALVO_SEEDS_DIR="$CHG_HOME/seeds" "$SALVO" charged >/dev/null 2>&1 )
check "charged refuses with NO seed source (no --from match, no prior session, no latest)" "[ $? -ne 0 ]"
CHG_EMPTY_MSG="$(cd "$CHG_EMPTY" && HOME="$CHG_HOME" SALVO_SEEDS_DIR="$CHG_HOME/seeds" "$SALVO" charged 2>&1)"
check "the no-seed refusal explains there is nothing to distill" "printf '%s' \"\$CHG_EMPTY_MSG\" | grep -qi 'seed source'"
rm -rf "$CHG_EMPTY" "$CHG_HOME"

# (b) --from prefix that matches no resumable thread
"$SALVO" charged --from deadbeef >/dev/null 2>&1
check "charged --from refuses a prefix that matches no resumable thread" "[ $? -ne 0 ]"

# (c) --from prefix that is ambiguous (matches >1 thread)
CAMB_A="cccc0000-0000-0000-0000-000000000001"; CAMB_B="cccc0000-0000-0000-0000-000000000002"
printf '{"sessionId":"%s","cwd":"%s","type":"smoke"}\n' "$CAMB_A" "$(pwd -P)" > "$PROJDIR/$CAMB_A.jsonl"
printf '{"sessionId":"%s","cwd":"%s","type":"smoke"}\n' "$CAMB_B" "$(pwd -P)" > "$PROJDIR/$CAMB_B.jsonl"
"$SALVO" charged --from cccc0000 >/dev/null 2>&1
check "charged --from refuses an ambiguous prefix (matches >1 thread)" "[ $? -ne 0 ]"
rm -f "$PROJDIR/$CAMB_A.jsonl" "$PROJDIR/$CAMB_B.jsonl"

# (d) the seed builder exits nonzero -> refuse, fire nothing
SEED_MODE=fail "$SALVO" charged --from "${OLD_SID:0:8}" >/dev/null 2>&1
check "charged REFUSES when the seed builder exits nonzero" "[ $? -ne 0 ]"

# (e) the builder emits the loud DEGRADED WARN (a raw-jsonl tail) -> refuse + surface it
SEED_MODE=degraded "$SALVO" charged --from "${OLD_SID:0:8}" >/dev/null 2>&1
check "charged REFUSES a DEGRADED seed (never a fresh shot mislabeled 'charged')" "[ $? -ne 0 ]"
CHG_DEG_MSG="$(SEED_MODE=degraded "$SALVO" charged --from "${OLD_SID:0:8}" 2>&1)"
check "the degraded refusal surfaces the builder's WARN" "printf '%s' \"\$CHG_DEG_MSG\" | grep -qi 'degraded'"

# (f) the builder produces an empty seed -> refuse (no real context to load)
SEED_MODE=empty "$SALVO" charged --from "${OLD_SID:0:8}" >/dev/null 2>&1
check "charged REFUSES an empty seed (no real context)" "[ $? -ne 0 ]"

# DRY-RUN: the 8KB delivery split, fires nothing -------------------------------
DRY_CHG="$(SEED_MODE=small "$SALVO" charged --from "${OLD_SID:0:8}" --dry-run 2>/dev/null)"
check "charged dry-run resolves the --from thread as the seed source" \
  "printf '%s' \"\$DRY_CHG\" | grep -q 'seed src:.*thread:$OLD_SID'"
check "charged dry-run picks INLINE delivery for a small seed (<8KB)" \
  "printf '%s' \"\$DRY_CHG\" | grep -q 'inline (--append-system-prompt)'"
check "charged dry-run pane cmd carries --session-id (a NEW pre-minted id, not the src)" \
  "printf '%s' \"\$DRY_CHG\" | grep -q -- '--session-id' && ! printf '%s' \"\$DRY_CHG\" | grep -q -- '--session-id $OLD_SID'"
check "charged dry-run redacts the seed text from the pane cmd (never dumps the seed)" \
  "printf '%s' \"\$DRY_CHG\" | grep -q '<seed [0-9]*B>'"
DRY_CHG_BIG="$(SEED_MODE=big "$SALVO" charged --from "${OLD_SID:0:8}" --dry-run 2>/dev/null)"
check "charged dry-run picks native prompt-file delivery for a big seed (>=8KB)" \
  "printf '%s' \"\$DRY_CHG_BIG\" | grep -q -- '--append-system-prompt-file'"

# pre-built <key>-latest.md wins over building (cheapest, already distilled) -------
CHG_BN="$(basename "$(pwd -P)")"
printf '# pre-built latest seed\nSEEDMARKER prebuilt\n' > "$SALVO_SEEDS_DIR/$CHG_BN-latest.md"
# point the builder at a path that does NOT exist: if the builder ran, charged would fail,
# proving the pre-built file short-circuited the build entirely.
DRY_LATEST="$(SALVO_SEED_BUILDER=/nonexistent-seed-builder "$SALVO" charged --dry-run 2>/dev/null)"
check "charged (no --from) uses a pre-built <key>-latest.md without building" \
  "printf '%s' \"\$DRY_LATEST\" | grep -q 'seed src:.*file:.*-latest.md'"
rm -f "$SALVO_SEEDS_DIR/$CHG_BN-latest.md"

# LIVE FIRE (small seed -> inline): the charged shot is a real, ventable, bare-leaf shot
CH_OUT="$(SEED_MODE=small "$SALVO" charged --from "${OLD_SID:0:8}" --json 2>/dev/null)"
CH_SID="$(printf '%s' "$CH_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["sid"])' 2>/dev/null)"
CH_PID="$(printf '%s' "$CH_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])' 2>/dev/null)"
CH_PGID="$(printf '%s' "$CH_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pgid"])' 2>/dev/null)"
CH_SESS="$(printf '%s' "$CH_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["tmux"])' 2>/dev/null)"
CH_TPATH="$(printf '%s' "$CH_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["transcript"])' 2>/dev/null)"
CH_SEED="$(printf '%s' "$CH_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["seed"])' 2>/dev/null)"
CHARGED_PIDS="$CHARGED_PIDS $CH_PID"; CHARGED_SESS="$CHARGED_SESS $CH_SESS"
check "charged returned a NEW session id distinct from the source thread" "[ -n '$CH_SID' ] && [ '$CH_SID' != '$OLD_SID' ]"
check "charged json reports delivery=inline + the source thread" \
  "printf '%s' \"\$CH_OUT\" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d[\"delivery\"]==\"inline\" and d[\"seed_src\"]==\"thread:$OLD_SID\"' 2>/dev/null"
check "charged seed file actually exists on disk (a real distilled seed)" "[ -s '$CH_SEED' ]"
check "generated charged seed files are private (mode 0600)" \
  "[ \"\$(stat -f '%Lp' '$CH_SEED')\" = '600' ]"
sleep 1
check "charged transcript lands at the pre-minted deterministic path" "[ -f '$CH_TPATH' ]"
check "charged path matches the key_from_cwd formula for the NEW sid" "[ '$CH_TPATH' = '$PROJDIR/$CH_SID.jsonl' ]"
check "charged shot is a bare claude leaf (pgid == pid; trailer-free transport)" "[ -n '$CH_PID' ] && [ '$CH_PID' = '$CH_PGID' ]"
check "charged shot is alive after salvo returned (kill salvo -> shot lives)" "kill -0 '$CH_PID' 2>/dev/null"
# the inline seed rides the live argv (visible in ps), alongside the NEW --session-id
check "charged pane argv carries --append-system-prompt (inline seed delivery)" \
  "ps -o command= -p '$CH_PID' | grep -q -- '--append-system-prompt'"
check "charged pane argv carries the NEW --session-id (radar can read it back)" \
  "ps -o command= -p '$CH_PID' | grep -q -- '--session-id $CH_SID'"
# radar re-derives it live and labels its charge from the advisory log
CRADAR="$("$SALVO" radar --json 2>/dev/null)"
check "radar lists the charged shot by its new sid" "printf '%s' \"\$CRADAR\" | grep -q '$CH_SID'"
check "radar labels the charged shot charge=charged" \
  "[ \"\$(printf '%s' \"\$CRADAR\" | python3 -c 'import json,sys; r=json.load(sys.stdin); m=[s for s in r if s[\"sid\"]==\"'$CH_SID'\"]; print(m[0][\"charge\"] if m else \"\")')\" = 'charged' ]"
# the source thread is UNTOUCHED — charged is a fresh shot, not a resume of $OLD_SID
check "charged did NOT relabel any shot as the untouched source sid" \
  "[ \"\$(printf '%s' \"\$CRADAR\" | python3 -c 'import json,sys;print(sum(1 for s in json.load(sys.stdin) if s[\"sid\"]==\"'$OLD_SID'\"))')\" = '0' ]"
# ventable through the normal salvo path (bare-leaf transport)
"$SALVO" vent "${CH_SID:0:8}" >/dev/null 2>&1
wait_until "! kill -0 '$CH_PID' 2>/dev/null"
check "a charged shot is ventable (group-kill clears the leaf)" "! kill -0 '$CH_PID' 2>/dev/null"

# LIVE FIRE (big seed -> native prompt-file flag): context stays out of argv while the
# path is delivered directly to Claude, with no private SessionStart hook dependency.
CHB_OUT="$(SEED_MODE=big "$SALVO" charged --from "${OLD_SID:0:8}" --json 2>/dev/null)"
CHB_SID="$(printf '%s' "$CHB_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["sid"])' 2>/dev/null)"
CHB_PID="$(printf '%s' "$CHB_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])' 2>/dev/null)"
CHB_PGID="$(printf '%s' "$CHB_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pgid"])' 2>/dev/null)"
CHB_SESS="$(printf '%s' "$CHB_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["tmux"])' 2>/dev/null)"
CHB_SEED="$(printf '%s' "$CHB_OUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["seed"])' 2>/dev/null)"
CHARGED_PIDS="$CHARGED_PIDS $CHB_PID"; CHARGED_SESS="$CHARGED_SESS $CHB_SESS"
check "charged json reports delivery=file for a big seed (>=8KB)" \
  "printf '%s' \"\$CHB_OUT\" | python3 -c 'import json,sys;assert json.load(sys.stdin)[\"delivery\"]==\"file\"' 2>/dev/null"
sleep 0.5
check "big-seed charged is still a bare claude leaf (pgid == pid)" "[ -n '$CHB_PID' ] && [ '$CHB_PID' = '$CHB_PGID' ]"
check "big seed uses Claude's native --append-system-prompt-file path" \
  "ps -o command= -p '$CHB_PID' | grep -q -- '--append-system-prompt-file $CHB_SEED'"
check "big-seed charged no longer relies on CLAUDE_SEED_FILE" \
  "! tmux show-environment -t '$CHB_SESS' CLAUDE_SEED_FILE 2>/dev/null | grep -q 'CLAUDE_SEED_FILE='"
"$SALVO" vent "${CHB_SID:0:8}" >/dev/null 2>&1
wait_until "! kill -0 '$CHB_PID' 2>/dev/null"
check "the big-seed charged shot is ventable too" "! kill -0 '$CHB_PID' 2>/dev/null"

# spray still refuses --charge charged (charged is a single seeded shot) ----------------
"$SALVO" spray --targets a,b --charge charged >/dev/null 2>&1
check "spray --charge charged still refuses (charged is a laser verb, not a fan)" "[ $? -ne 0 ]"
SPCHG_MSG="$("$SALVO" spray --targets a,b --charge charged 2>&1)"
check "the spray-charged refusal still explains the single-shot boundary" \
  "printf '%s' \"\$SPCHG_MSG\" | grep -qi 'one seeded'"

# --- 10. PROVENANCE: an unmarked salvo-* session is NOT a salvo shot ----------
# Codex P2: vent's allowlist must validate PROVENANCE (salvo's own @salvo marker), not the
# salvo-* NAME alone. Fire ONE real (marked) shot so radar is NON-empty — this forces the
# decoy refusal through the "no salvo shot matches" provenance path, NOT the "radar is
# clear" empty-list guard. Then plant a DECOY session named like a salvo grid but WITHOUT
# the marker (a user's unrelated session): radar must show the real shot and IGNORE the
# decoy; vent must refuse the decoy; BOTH the decoy and the real shot must survive.
POUT="$("$SALVO" fresh --json -- "provenance real shot")"
P_SID="$(printf '%s' "$POUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["sid"])' 2>/dev/null)"
P_PID="$(printf '%s' "$POUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])' 2>/dev/null)"
P_TMUX="$(printf '%s' "$POUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["tmux"])' 2>/dev/null)"
CHARGED_PIDS="$CHARGED_PIDS $P_PID"; CHARGED_SESS="$CHARGED_SESS $P_TMUX"
DECOY="salvo-decoy01"
tmux kill-session -t "$DECOY" 2>/dev/null
tmux new-session -d -s "$DECOY" -e _ZO_DOCTOR=0 'sleep 600'   # NOTE: no `set-option @salvo`
DECOY_SESS="$DECOY_SESS $DECOY"
DECOY_PID="$(tmux list-panes -t "$DECOY" -F '#{pane_pid}' 2>/dev/null | head -1)"
sleep 0.3
check "radar SHOWS the real marked shot (sanity: radar works, not globally empty)" \
  "\"$SALVO\" radar --json | grep -q '$P_SID'"
check "radar IGNORES an unmarked salvo-* decoy (provenance marker, not the name)" \
  "! \"$SALVO\" radar --json | grep -q '$DECOY'"
"$SALVO" vent decoy01 >/dev/null 2>&1
check "vent REFUSES an unmarked decoy even when radar is NON-empty (provenance match, not empty-guard)" "[ $? -ne 0 ]"
check "the unmarked decoy SURVIVES the vent attempt (never group-killed by name)" "kill -0 '$DECOY_PID' 2>/dev/null"
check "the real shot SURVIVES the decoy vent (vent decoy01 matched nothing salvo owns)" "kill -0 '$P_PID' 2>/dev/null"
tmux kill-session -t "$DECOY" 2>/dev/null
"$SALVO" vent "${P_SID:0:8}" >/dev/null 2>&1
wait_until "! kill -0 '$P_PID' 2>/dev/null"
check "the real MARKED shot DOES vent (the provenance gate doesn't break normal venting)" "! kill -0 '$P_PID' 2>/dev/null"

# --- 11. tmux MISSING degrades gracefully (Codex P2: no FileNotFoundError) -----
# Run radar with a PATH that has python3 (/usr/bin) but NOT tmux (/opt/homebrew/bin):
# have_tmux() must catch the missing-binary OSError, return False, and radar must print
# an empty list and exit 0 — the documented graceful precondition, never a Python crash.
NOTMUX_ERRF="$TMPCWD/notmux.err"
NOTMUX_OUT="$(PATH=/usr/bin:/bin "$SALVO" radar --json 2>"$NOTMUX_ERRF")"; NOTMUX_RC=$?
NOTMUX_ERR="$(cat "$NOTMUX_ERRF" 2>/dev/null)"
check "radar with no tmux on PATH exits 0 (graceful precondition, not a crash)" "[ '$NOTMUX_RC' -eq 0 ]"
check "radar with no tmux emits an empty shot list" "[ \"\$NOTMUX_OUT\" = '[]' ]"
check "radar with no tmux raises NO Python traceback (FileNotFoundError swallowed)" \
  "! printf '%s' \"\$NOTMUX_ERR\" | grep -qi 'Traceback'"

# --- 12. ARCADE collapses child jsonl into the parent row by sid (Slice 5) -----
# fire a fresh shot, plant child subagent/workflow jsonl under <key>/<sid>/** — arcade
# must FOLD them all into the ONE parent row (one shot, not N rows), state in-flight from
# tmux (authoritative), and --watch on a non-TTY must emit one frame, never loop.
AOUT="$("$SALVO" fresh --json -- "arcade shot")"
A_SID="$(printf '%s' "$AOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["sid"])' 2>/dev/null)"
A_PID="$(printf '%s' "$AOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["pid"])' 2>/dev/null)"
A_TMUX="$(printf '%s' "$AOUT" | python3 -c 'import json,sys;print(json.load(sys.stdin)["tmux"])' 2>/dev/null)"
CHARGED_PIDS="$CHARGED_PIDS $A_PID"; CHARGED_SESS="$CHARGED_SESS $A_TMUX"
sleep 1   # let the stub write the parent transcript
# the fan-out: 3 child files under <sid>/subagents and <sid>/workflows (depth>1)
mkdir -p "$PROJDIR/$A_SID/subagents" "$PROJDIR/$A_SID/workflows"
printf '{"x":1}\n' > "$PROJDIR/$A_SID/subagents/agent-aaa.jsonl"
printf '{"x":1}\n' > "$PROJDIR/$A_SID/subagents/agent-bbb.jsonl"
printf '{"x":1}\n' > "$PROJDIR/$A_SID/workflows/wf-ccc.jsonl"
ARC="$("$SALVO" arcade --json)"
check "arcade lists the fired shot by sid" "printf '%s' \"\$ARC\" | grep -q '$A_SID'"
check "arcade marks the shot in-flight (state authoritative from tmux)" \
  "[ \"\$(printf '%s' \"\$ARC\" | python3 -c 'import json,sys; r=[s for s in json.load(sys.stdin) if s[\"sid\"]==\"'$A_SID'\"]; print(r[0][\"state\"] if r else \"\")')\" = 'in-flight' ]"
check "arcade COLLAPSES the 3 child jsonl into the one parent row (children==3)" \
  "[ \"\$(printf '%s' \"\$ARC\" | python3 -c 'import json,sys; r=[s for s in json.load(sys.stdin) if s[\"sid\"]==\"'$A_SID'\"]; print(r[0][\"children\"] if r else -1)')\" = '3' ]"
check "arcade does NOT surface child files as separate shots (one shot, folded by sid)" \
  "[ \"\$(printf '%s' \"\$ARC\" | python3 -c 'import json,sys; print(sum(1 for s in json.load(sys.stdin) if s[\"tmux\"]==\"'$A_TMUX'\"))')\" = '1' ]"
"$SALVO" arcade --watch </dev/null >/dev/null 2>&1
check "arcade --watch on a non-TTY emits one json frame and exits 0 (short-circuits before the loop)" "[ $? -eq 0 ]"
"$SALVO" vent "${A_SID:0:8}" >/dev/null 2>&1
wait_until "! kill -0 '$A_PID' 2>/dev/null"
check "the arcade shot is ventable (group-kill clears the leaf)" "! kill -0 '$A_PID' 2>/dev/null"

echo "---"
echo "passed: $pass   failed: $fail"
[ "$fail" -eq 0 ]
