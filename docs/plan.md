# salvo — plan & build roadmap

`salvo` is a weapons system for Claude Code sessions: fire them like fireworks or
guided missiles, kill and respawn at will, never do the Ctrl-C → reseed dance
again. It owns **zero authoritative state** — every live fact is re-derived from
tmux + on-disk transcripts, so killing salvo mid-flight leaves every shot flying
(resume with raw `claude --resume <sid>`).

Designed via a multi-agent workflow (recon → diverge → score → synthesize →
red-team → plan → re-plan; 25 agents, grounded against the real `claude` CLI,
tmux, and transcript store). This doc is the durable seed: a fresh session should
read it + the `salvo` agent-memory and pick up cold.

---

## The spine: spread × charge

Not a metaphor — the literal factorization of the `claude` argv. The anime verbs
are cosmetic labels over a 2×3 flag matrix; rename any without touching the core.

**CHARGE** — how much awareness a shot carries when it leaves the barrel:

| verb | fires | primitive |
|------|-------|-----------|
| `fresh` | new id, blank-ish mind | `claude --session-id <new>` |
| `continue` | pick up the last thread here | `claude -c` (guarded) |
| `charged` | preloaded with a distilled seed | `… --append-system-prompt "$(seed)"` |
| `lock` | re-enter / fork an existing thread | `claude --resume <id> [--fork-session]` |

**SPREAD** — how many beams and their geometry:

| verb | fires | primitive |
|------|-------|-----------|
| `laser` | one focused shot | 1 tmux pane |
| `spray` | a fan, one shot per target | N tmux panes (a tiled grid) |

Plus `radar` (list shots), `vent` (kill), `arcade` (live visualizer).

The keystone: **pre-mint the session id before launch** (`uuidgen`), so the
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
   `claude agents --json` lists the shared spare-daemon pool AND your
   phone-driven `--remote-control` sessions, both of which pass a naive
   "top-level claude" check. salvo's own captured pgid is the only safe signal.
4. **Group-kill.** `kill -TERM -<pgid>` (negative = whole group) so a shot's MCP
   children die with it; escalate `-KILL` after a grace window. Verified: a real
   shot's group = `claude` + its python MCP child; group-kill leaves 0 orphans.
5. **salvo's own shots are invisible to `claude agents --json`.** Radar is
   tmux-primary for own shots; `agents --json` is a secondary feed for FOREIGN
   shots (Slice 1b) and is the spare/remote hazard surface.
6. **`--bare` is unavailable here** (fails "Not logged in" under this machine's
   keychain/OAuth). `fresh` = plain `claude --session-id <sid>`; document that
   "fresh" means a fresh id, not a hookless mind.
7. **Headless detached spray is a macOS tar pit** (default `--output-format json`
   is not reaper-excluded; no `setsid`; stdin-holder leaks orphans). tmux panes
   are the ONLY spray transport in v1.
8. **The `claude` binary is injectable** via `$SALVO_CLAUDE_BIN` (the smoke test
   drives the whole machine with a stub, deterministically, zero real tokens).

---

## Status

The full **spread × charge matrix is shipped**, plus the arcade (Slice 5) and the
polish/launcher (Slice 6) — **salvo is feature-complete**. `tests/test_salvo_smoke.sh` =
**134/134** (stub-driven, zero real-claude tokens; robust to unrelated salvo sessions on
the machine).

- **Slice 0 — build-seed.js renderer fix.** DONE. The dead `claude-sessions --view`
  (renamed to `agentseq`, silently degraded every uuid seed) now renders via the
  sibling `extract-session.js`, with a LOUD raw-tail fallback. Lives at
  `~/.claude/hooks/build-seed.js` live when present; otherwise the standalone
  `tools/seed-builder.py` reference builder handles charged shots.
- **Slice 1 — core firing loop.** DONE. `fresh · continue · radar · vent` + cheat-sheet.
- **Slice 1b — radar enrichment.** DONE. `radar --all` (foreign shots, classified) + `--lockable`.
- **Slice 2 — lock.** DONE. Auto resume-vs-fork by liveness.
- **Slice 3 — spray.** DONE. Tiled tmux grid + `attach` + `vent --spray`. (Also fixed a
  latent Slice-1 bug: `_group_kill` now catches macOS `PermissionError` on pgid recycle.)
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

**All slices shipped.** Optional future toys (Textual ship+lasers TUI; observatory web
`/arcade`) remain explicitly out of v1 scope — see Slice 5 / the open taste calls below.

---

## Backlog (one slice per fresh session)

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
`spray --targets a,b,c [--charge fresh|charged|fork] [-- PROMPT]` into a tiled
tmux grid. Refuse `--charge lock-resume` ("cannot resume one thread into N
beams; use --fork"). Collision-proof grid name `salvo-<uuid8>` (check
`has-session`, treat nonzero `new-session` as fatal). Cost gate as a DEFAULT
above `SALVO_MAX_SPRAY` (default 4). `vent --spray <id>` kills a whole fan;
`salvo attach <id>` = `tmux attach` = free fireworks view. NO headless in v1.

### Slice 4 — charged (broader awareness)
`charged [--from <uuid>] [-- PROMPT]`: build the seed via
`node ~/.claude/hooks/build-seed.js --handoff <uuid> --out SEED` (Slice-0-fixed).
Deliver per the 8KB split: `<8KB` → `--append-system-prompt "$(cat SEED)"`;
`>=8KB` → leave on disk + `CLAUDE_SEED_FILE` (inject-seed hook delivers).
Conservative seed-source policy (three SessionStart injectors already stack —
avoid context bloat): no `--from` → try `~/.claude/seeds/<key>-latest.md`, else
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
`~/bin/salvo` thin launcher (`exec .../salvo "$@"`); ensure the
no-arg cheat-sheet self-documents. OPTIONAL once the verb surface settles:
an optional `/salvo` slash command and a fuller `README.md`.

---

## Open taste calls (resolve through use)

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
| `SALVO_STATE_DIR` | `~/.local/state/cockpit/salvo` | advisory `shots.jsonl` |
| `SALVO_MAX_SPRAY` | `4` | confirm-before-fire threshold (Slice 3) |
| `SALVO_MAX_KILL` | `24` | runaway-vent backstop |
| `SALVO_VENT_GRACE` | `3` | seconds before TERM→KILL escalation |
| `SALVO_DIR` | repo root | override |

## Verified machine facts (load-bearing)

- `claude` 2.1.159 (`~/.local/bin/claude`), tmux 3.6a (`/opt/homebrew/bin/tmux`),
  `agentseq` (`~/.local/bin`), `uuidgen` (`/usr/bin`).
- `key_from_cwd('/Users/you/dev/<repo>')`
  reproduces the on-disk key exactly. A git worktree can have TWO keys — the worktree
  key and the derived `-Users-you-dev-<repo>` key — scan both for lockable threads.
- `tmux new-session -d -P -F '#{pane_id}' -s <s> -c <cwd> -e _ZO_DOCTOR=0
  '<bare claude>' \; set-option -t <s> remain-on-exit on` captures the pane id
  and arms dead-pane reporting atomically; `pgid == pane_pid` for a bare leaf.
- Real `claude` retains `--session-id <uuid>` in its argv (radar reads it via
  `ps -o command=`); its group includes a python MCP child; `kill -TERM -<pgid>`
  removes both, 0 orphans.

## The session ritual

**End** (slice done): `bash tests/test_salvo_smoke.sh` → `git commit` → Ctrl-D.
Mid-thought: `/handoff` and keep its launch command.
**Start**: `cd` to the worktree → `claude` → "Read docs/plan.md; Slices
0+1 shipped; build Slice N." Once Slice 4 lands: `salvo charged --from <last-sid>
-- "build Slice N"` — salvo seeds its own successor.
