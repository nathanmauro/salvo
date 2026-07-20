# salvo — original design notebook

> [!IMPORTANT]
> This is the historical build notebook from Salvo's first implementation. It is
> preserved as a record of an early agentic-development experiment, including its
> original vocabulary, slice briefs, and machine-specific discoveries. The
> [README](../README.md) is the current user reference.

Salvo is a playful tmux control plane for Claude Code sessions: launch them one at
a time or in labeled fans, carry context forward, observe them, and stop the process
groups Salvo owns. Live truth is re-derived from tmux and on-disk transcripts; a
small private log stores advisory display labels.

The notebook records a multi-agent workflow—recon → diverge → score → synthesize →
red-team → plan → re-plan—using 25 agents grounded against the real `claude` CLI,
tmux, and transcript store. That is provenance for the experiment, not a quality
claim.

---

## The spine: spread × charge

The original design separated two concerns: how much prior context a shot carries,
and whether it launches one process or a fan. They are useful axes, but not every
combination is implemented or safe.

**CHARGE** — how much awareness a shot carries when it leaves the barrel:

| verb | fires | primitive |
|------|-------|-----------|
| `fresh` | new id, blank-ish mind | `claude --session-id <new>` |
| `continue` | pick up the last thread here | `claude -c` (guarded) |
| `charged` | preloaded with a distilled seed | `… --append-system-prompt[-file]` |
| `lock` | re-enter / fork an existing thread | `claude --resume <id> [--fork-session]` |

**SPREAD** — how many beams and their geometry:

| verb | fires | primitive |
|------|-------|-----------|
| `laser` | one focused shot | 1 tmux pane |
| `spray` | a fan, one shot per target | N tmux panes (a tiled grid) |

Plus `radar` (list shots), `vent` (kill), `arcade` (live visualizer).

The keystone: **pre-mint the session id before launch** (`uuid.uuid4()`), so the
transcript path `~/.claude/projects/<key>/<sid>.jsonl` is known with no discovery
handshake. `--session-id` is fresh-spawn ONLY (reuse is a hard error); re-entry
is always `--resume`.

---

## Safety invariants (each verified live — do not regress)

1. **Pre-minted sid → deterministic transcript path.** `key_from_cwd()` is
   one-way (`re.sub(r'[^a-zA-Z0-9]','-', cwd)`) — used only to LOCATE a dir,
   never to reconstruct a cwd (read the in-file `cwd` field for that).
2. **The tmux pane command is the bare `claude` leaf, no trailer.** A `; sleep`
   / `&&` / wrapper makes `pane_pid` resolve to the trailer and silently breaks
   vent. With a bare leaf, `pane_pid` is claude and `pgid == pid`.
3. **vent is allowlist-primary.** Default target = a pgid salvo itself launched
   (re-derived live from the `salvo-*` tmux panes). Killing any pid salvo did
   NOT launch needs `--force`, which then runs a denylist
   (`--bg-spare` / `--bg-pty-host` / `--remote-control` / `daemon run`). Reason:
   `claude agents --json` can list the shared spare-daemon pool and remote-control
   sessions, both of which pass a naive
   "top-level claude" check. salvo's own captured pgid is the only safe signal.
4. **Group-kill.** `kill -TERM -<pgid>` (negative = whole group) so a shot's MCP
   children die with it; escalate `-KILL` after a grace window. The original live
   verification observed a group containing `claude` + its Python MCP child.
5. **salvo's own shots are invisible to `claude agents --json`.** Radar is
   tmux-primary for own shots; `agents --json` is a secondary feed for FOREIGN
   shots (Slice 1b) and is the spare/remote hazard surface.
6. **`fresh` means a fresh id, not a hookless mind.** It launches normal Claude,
   including the user's configured hooks, MCP servers, and project instructions.
7. **tmux is the only spray transport in v1.** The early headless experiments were
   not reliable enough to preserve the process-group and cleanup invariants.
8. **The `claude` binary is injectable** via `$SALVO_CLAUDE_BIN` (the smoke test
   uses an isolated home and tmux socket with a deterministic stub, spending zero
   real tokens).

---

## What shipped from the notebook

The planned slices below shipped as a coherent experimental CLI, including the
arcade and installer. It is intentionally **not** a full Cartesian matrix: charged
fan-out and concurrent resume-in-place are unsupported. The self-counting
`tests/test_salvo_smoke.sh` suite is stub-driven, uses an isolated home and tmux
socket, and spends zero real-Claude tokens.

- **Slice 0 — seed renderer.** DONE. A compatible richer local builder is used when
  present; otherwise the standalone `tools/seed-builder.py` reference builder handles
  charged shots.
- **Slice 1 — core firing loop.** DONE. `fresh · continue · radar · vent` + cheat-sheet.
- **Slice 1b — radar enrichment.** DONE. `radar --all` (foreign shots, classified) + `--lockable`.
- **Slice 2 — lock.** DONE. Auto resume-vs-fork by liveness.
- **Slice 3 — spray.** DONE. Tiled tmux grid + `attach` + `vent --spray`. (Also fixed a
  latent Slice-1 bug: `_group_kill` now surfaces macOS `PermissionError` without
  clearing the pane that makes a retry possible.)
- **Slice 4 — charged.** DONE. Seeded laser; refuses every degraded seed path.
- **Slice 5 — arcade.** DONE. `radar --watch` (live ~2s ANSI loop, zero spray dependency)
  + `salvo arcade` (one row per shot; child subagent/workflow jsonl collapsed into the
  parent by sid; state authoritative from tmux `pane_dead`, mtime a soft activity tint).
  Table-only; the Textual TUI stays a deferred toy that degrades to the table.
- **Slice 6 — polish.** DONE. `install.sh` links `salvo` → `~/.local/bin/salvo`;
  full user doc at `README.md`; the no-arg cheat-sheet self-documents arcade + `--watch`.
- **Codex PR-review fixes (both DONE):** (1) `run()` swallows a missing-binary `OSError` →
  `have_tmux()` degrades to the documented `die("tmux not found")` instead of a traceback;
  (2) `vent` is provenance-gated on a `@salvo` tmux user-option salvo stamps at spawn, so an
  unrelated `salvo-*` session (no marker) is never a radar/vent target — stronger than a
  name prefix, and survives pane death (a dead pane has no live argv to validate).
- **Follow-ups** (both DONE): `repo_keys` rescoped to git-worktree roots (no longer
  drags in unrelated `~/`/`~/Developer` sessions); smoke "radar clear" assertions
  scoped to the sandbox's own sids (no longer assume a globally-empty radar).

**All historical slices shipped.** Optional toys such as a Textual arcade or web
observatory remain outside this experiment's current scope.

---

## Historical slice briefs (implemented)

These briefs are kept close to their original planning form, so they read in the
future tense even though the work above is complete.

### Slice 1b — radar enrichment (additive)
Foreign-shot half of radar. Add `claude agents --json` as a SECONDARY source for
shots salvo did NOT launch; classify each (`spare`/`remote`/`foreign-agent`) so
the hazard is VISIBLE. Reconcile by sid (tmux wins for own shots). Add
`radar --all` (machine-wide) and `radar --lockable` (enumerate depth-1
uuid-stemmed `*.jsonl` for this repo's keys; defensive per-line tail parse for
labels — ~5% of mid-write reads yield torn JSON). Depth-1 only: a `<sid>/`
subdir holds subagent files often newer than the parent.

### Slice 2 — lock (resume vs fork)
`lock <uuid-prefix>` scoped to this repo's keys; refuse ambiguous prefixes, warn
on stale/version-mismatched targets. **Auto resume-vs-fork by liveness:** a LIVE
thread is forkable, not resumable-in-place (concurrent `--resume` corrupts the
transcript). Live → `--resume <sid> --fork-session` (new id, inherit context,
original untouched); quiesced → `--resume <sid>`. `--fork` forces a clone. Fork
is the only lock that composes with spray. Launch via the Slice-1 bare-leaf pane
transport so it's ventable.

### Slice 3 — spray (the fireworks)
`spray --targets a,b,c [--charge fresh|fork] [-- PROMPT]` into a tiled
tmux grid. Refuse `--charge lock-resume` ("cannot resume one thread into N
beams; use --fork"). Collision-proof grid name `salvo-<uuid8>` (check
`has-session`, treat nonzero `new-session` as fatal). Cost gate as a DEFAULT
above `SALVO_MAX_SPRAY` (default 4). `vent --spray <id>` kills a whole fan;
`salvo attach <id>` = `tmux attach` = free fireworks view. NO headless in v1.

### Slice 4 — charged (broader awareness)
`charged [--from <uuid>] [-- PROMPT]`: build the seed with the configured builder,
falling back to the shipped `tools/seed-builder.py`.
Deliver per the 8KB split: `<8KB` → `--append-system-prompt "$(cat SEED)"`;
`>=8KB` → Claude's native `--append-system-prompt-file SEED`.
Conservative seed-source policy: no `--from` → try
`~/.claude/seeds/<key>-latest.md`, else
build from the most-recent prior session. **REFUSE to fire if no real seed can
be built** (never a fresh shot mislabeled "charged"); surface any degraded WARN
and abort.

### Slice 5 — arcade (optional, deferred behind the working CLI)
Ship cheapest first. `radar --watch` (a ~2s ANSI refresh loop, zero spray
dependency) first. Then `salvo arcade`: one colored row PER SHOT — collapse all
child jsonl under `<sid>/subagents|workflows/**` into the parent row by sid (one
shot fans into 10-21 files). State from AUTHORITATIVE tmux `pane_dead` /
`pane_dead_status` (in-flight/hit/crash), mtime only as a soft tint. Textual
ship+lasers TUI is an OPTIONAL toy that must degrade to the table. The
agent-observatory web `/arcade` route is CUT from salvo's scope. `salvo attach`
(the real tmux grid) is already most of the magic for free.

### Slice 6 — polish
`install.sh` symlink launcher; ensure the no-arg cheat-sheet self-documents and
write the full public `README.md`.

---

## Original taste calls (historical)

These questions were part of the initial exploration, not a current roadmap.

- **Default surface:** bare `salvo` → arcade TUI (the interface IS the control plane)
  vs the radar table / cheat-sheet (lighter, never blocks on a TUI dep)?
- **Spray scope:** N shots into ONE repo's worktrees/subtasks vs N arbitrary
  repos/cwds?
- **Charged seed source:** auto-load `<key>-latest.md` / auto-build / require
  explicit `--from`?
- **Arcade ceiling:** Textual TUI as the terminus, or eventually a persistent
  observatory web `/arcade`?

---

## Env knobs

| var | default | use |
|-----|---------|-----|
| `SALVO_CLAUDE_BIN` | `claude` | injectable claude binary (tests) |
| `SALVO_STATE_DIR` | `~/.local/state/salvo` | private advisory labels + generated seeds |
| `SALVO_LOG_PROMPTS` | `1` | set to `0` to omit prompt snippets from labels |
| `SALVO_MAX_SPRAY` | `4` | confirm-before-fire threshold (Slice 3) |
| `SALVO_MAX_KILL` | `24` | runaway-vent backstop |
| `SALVO_VENT_GRACE` | `3` | seconds before TERM→KILL escalation |

## Build-time machine snapshot (June 2026; historical)

- The initial build used Claude Code 2.1.159 and tmux 3.6a. These versions are a
  dated snapshot, not current requirements.
- Fresh session ids are minted with Python's `uuid.uuid4()`.
- `key_from_cwd('/Users/you/dev/<repo>')`
  reproduces the on-disk key exactly. A git worktree can have TWO keys — the worktree
  key and the derived `-Users-you-dev-<repo>` key — scan both for lockable threads.
- `tmux new-session -d -P -F '#{pane_id}' -s <s> -c <cwd> -e _ZO_DOCTOR=0
  '<bare claude>' \; set-option -t <s> remain-on-exit on` captures the pane id
  and arms dead-pane reporting atomically; `pgid == pane_pid` for a bare leaf.
- The observed Claude process retained `--session-id <uuid>` in argv (radar reads
  it via `ps -o command=`), and its process group included a Python MCP child.

## Original session ritual

The build intentionally used Salvo to continue building Salvo:

**End:** `bash tests/test_salvo_smoke.sh` → commit → record a handoff.

**Start:** open the worktree, read this notebook, then use
`salvo charged --from <last-sid> -- "build the next slice"` to seed the successor.
