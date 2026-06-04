# salvo — a weapons-system CLI for Claude Code sessions

`salvo` fires Claude Code sessions as focused lasers or multi-pane sprays, and can charge
a new shot with context from an earlier thread. It is built around **spread × charge**:
how many sessions to launch, and how much prior awareness each one carries.

salvo owns **zero authoritative state**. Every live fact is re-derived from detached
`tmux` panes and Claude's on-disk transcripts, so killing salvo itself does not stop the
shots it launched.

Design rationale and build history are in [`docs/plan.md`](./docs/plan.md). This file is
the user-facing reference.

---

## Install

Requirements: `tmux`, `python3`, and the `claude` CLI on `PATH`. Missing `tmux` is a
clean precondition error, never a crash.

Run the installer from this repo:

```bash
./install.sh
salvo            # prints the spread × charge cheat-sheet
```

No install needed to try it:

```bash
./salvo radar
```

---

## The model: spread × charge

salvo is not a metaphor stretched over a script — the anime verbs are cosmetic labels over
the literal factorization of the `claude` argv: **spread** (how many beams) × **charge**
(how much awareness a shot carries). `continue` rides alongside the matrix as the
degenerate "resume the last thread here" charge.

**CHARGE** — how much awareness a shot carries when it leaves the barrel:

| verb | fires | primitive |
|------|-------|-----------|
| `fresh` | a new id, blank-ish mind | `claude --session-id <new>` |
| `continue` | pick up the last thread in this repo | `claude -c` |
| `charged` | preloaded with a distilled seed | `… --append-system-prompt "$(seed)"` |
| `lock` | re-enter, or auto-fork a live thread | `claude --resume <id> [--fork-session]` |

**SPREAD** — how many beams and their geometry:

| verb | fires | primitive |
|------|-------|-----------|
| `laser` | one focused shot | 1 tmux pane |
| `spray` | a fan, one shot per target | N tmux panes (a tiled grid) |

The keystone: salvo **pre-mints the session id** (`uuidgen`) before launch, so the
transcript path `~/.claude/projects/<key>/<sid>.jsonl` is known with no discovery
handshake. Every shot is launched as the **bare `claude` leaf** of a detached tmux pane
(no `; sleep` / `&&` trailer), so the pane's process group is exactly claude + its MCP
children — which is what makes a clean group-kill possible.

---

## Verbs

### Fire

```bash
salvo fresh -- "investigate the flaky test"      # cold laser: a new session in a tmux pane
salvo fresh --model sonnet --effort low -- "…"    # same, pinned to Sonnet for this shot
salvo fresh --dry-run -- "…"                      # print the argv it would fire, fire nothing
salvo charged -- "keep going"                     # laser PRELOADED with a distilled seed
salvo charged --from <sid-prefix> -- "…"          # seed from a specific prior thread
salvo continue -- "and now the next bit"          # resume the most-recent thread in THIS repo
salvo lock <sid-prefix> -- "…"                    # re-enter a thread; AUTO-FORKS if it's live
salvo lock <sid-prefix> --fork                    # force a clone (new id, original untouched)
salvo spray --targets a,b,c -- "triage each"      # fan 3 fresh shots into one tiled grid
salvo spray --charge fork --from <sid> --targets x,y   # fan N forks of one thread
```

- All fire verbs (`fresh`, `charged`, `continue`, `lock`, `spray`) accept `--model` and
  `--effort`, which are forwarded to the launched `claude` command before salvo's own
  session transport flags. For repeated use, set `SALVO_CLAUDE_ARGS`, e.g.
  `SALVO_CLAUDE_ARGS='--model sonnet --effort low' salvo spray --targets a,b -- "…"`.
- **`charged`** builds the seed with the shipped reference builder
  [`tools/seed-builder.py`](./tools/seed-builder.py), which distills a recent transcript into
  markdown. If `~/.claude/hooks/build-seed.js` exists, salvo uses that richer builder
  instead. `SALVO_SEED_BUILDER` overrides both. `charged` **refuses to fire** if no real
  seed can be produced — there is no hollow "charged" shot. A seed under 8 KB rides the
  pane argv (`--append-system-prompt`, visible in `ps`); a larger one is handed to the pane
  environment via `CLAUDE_SEED_FILE` so it never bloats the argv.
- **`lock`** auto-picks resume-vs-fork by **liveness**: a live thread is forkable, not
  resumable-in-place (a second concurrent `--resume` on one transcript corrupts it), so a
  live target becomes `--resume <sid> --fork-session` (a new, claude-minted id; the
  original is untouched). A quiesced target re-enters in place. It refuses an ambiguous
  prefix and warns (but still locks) on a stale or version-mismatched target.
- **`spray`** fans into one collision-proof grid session `salvo-<uuid8>`; each pane is an
  independent, individually-ventable shot. Fork is the only charge that composes with
  spray. A fan above `SALVO_MAX_SPRAY` (default 4) confirms before firing.

### Inspect

```bash
salvo radar                 # salvo's own live shots, re-derived from tmux (in-flight/hit/crash)
salvo radar --all           # + FOREIGN shots (claude agents --json), classified spare/remote/foreign
salvo radar --lockable      # resumable threads for this repo's keys (the lock/charged source list)
salvo radar --watch         # live refresh loop of the radar table (TTY; Ctrl-C to stop)
salvo arcade                # one row per shot, child agents/workflows collapsed by sid
salvo arcade --watch        # the live board (the fireworks view, in a table)
salvo attach <grid-id>      # tmux-attach to a grid/session — the real fireworks, for free
```

- **`arcade`** is the per-shot board. A single shot fans into many transcript files
  (subagents and workflows land under `<sid>/`); arcade **collapses all of them into the
  one parent row by sid** and shows a child count. State is authoritative from tmux pane
  status; the activity column (`ACT`) is a soft recency tint only. The table *is* arcade —
  a fancier TUI is a deferred toy that must degrade to exactly this. Add `--json` (or pipe
  it) for a structured frame.
- **`--watch`** is the cheapest live view: a ~2 s ANSI refresh loop with zero spray
  dependency. It needs a TTY; on a pipe both `radar` and `arcade` emit one JSON frame
  instead of looping.

### Mux Use

salvo uses detached tmux sessions as its process-control backend. In the normal loop,
fire shots and inspect them from any shell with `radar` / `arcade`;
only attach when you want the inner tmux view:

```bash
salvo spray --targets a,b --model sonnet -- "compare both paths"
salvo radar
salvo arcade
salvo attach <grid-id>      # enter the tmux grid; detach with Ctrl-a d
```

That keeps salvo attach as an on-demand window into the grid, not the control plane
itself.

### Kill

```bash
salvo vent <sid-prefix>           # kill one shot (group-kill: claude AND its MCP children)
salvo vent --spray <grid-id>      # kill a whole fan (every beam of one grid)
salvo vent --all                  # kill every salvo shot (capped by SALVO_MAX_KILL)
salvo vent --force <pid> [--yes]  # kill a NON-salvo pid (denylist-guarded; see Safety)
```

`vent` group-kills (`kill -TERM -<pgid>`, the negative pgid = the whole group), then
escalates to `-KILL` after a grace window.

---

## Safety invariants

salvo is a tool that kills processes, so its targeting is deliberately conservative:

1. **`vent` is allowlist-primary.** salvo claims a tmux pane as its own only when the
   session carries salvo's own provenance marker — a `@salvo` tmux user-option salvo
   stamps at spawn — **not** the `salvo-*` name alone. So an unrelated session you happen
   to name `salvo-foo` is never a radar or vent target. The marker is a session option, so
   it still identifies a dead `remain-on-exit` pane that has no live argv left to inspect.
2. **`--force` is denylist-guarded.** Killing any pid salvo did not launch requires
   `--force`, which then refuses a protected process — `--bg-spare` / `--bg-pty-host` /
   `--remote-control` / `daemon run` — so salvo never touches the shared spare-daemon pool
   or your phone-driven remote-control sessions, both of which would otherwise pass a naive
   "top-level claude" check.
3. **Group-kill, no orphans.** A shot's process group is claude + its MCP children;
   group-kill removes both, verified to leave zero orphans.
4. **The foreign feed is display-only.** `radar --all` reads `claude agents --json` to make
   the spare/remote hazard *visible*, classified by each pid's live argv — but those rows
   are never a vent target without `--force` and its denylist.
5. **One-way keys.** `key_from_cwd()` locates a project directory; it is never inverted to
   reconstruct a cwd (the in-file `cwd` field is read for that).

These are exercised by [`tests/test_salvo_smoke.sh`](./tests/test_salvo_smoke.sh) — an
end-to-end smoke test driven by a **stub** `claude` (injected via `$SALVO_CLAUDE_BIN`), so
it spends zero real-claude tokens and is robust to unrelated salvo sessions on the machine.

For the flip side — what can go wrong, the sharp edges, and what *not* to do — see the
[unsafe notes](./docs/unsafe-notes.md) (token burn, machine-wide `vent --all`, `--force`,
secret leakage via `ps`, tmux-wipe orphans).

---

## Environment knobs

| var | default | use |
|-----|---------|-----|
| `SALVO_CLAUDE_BIN` | `claude` | the claude binary (injectable for tests) |
| `SALVO_CLAUDE_ARGS` | empty | extra global `claude` args for fired shots, such as `--model sonnet --effort low`; salvo-owned transport flags like `--session-id` are refused |
| `SALVO_STATE_DIR` | `~/.local/state/cockpit/salvo` | advisory `shots.jsonl` log |
| `SALVO_SEEDS_DIR` | `~/.claude/seeds` | pre-built `<key>-latest.md` seed lookup (`charged`) |
| `SALVO_SEED_BUILDER` | rich `~/.claude/hooks/build-seed.js` if present; else `tools/seed-builder.py` | seed-builder command prefix for `charged` |
| `SALVO_MAX_SPRAY` | `4` | confirm-before-fire threshold for a fan |
| `SALVO_MAX_KILL` | `24` | absolute runaway-vent backstop |
| `SALVO_VENT_GRACE` | `3` | seconds before a vent escalates TERM → KILL |
| `SALVO_STALE_SECS` | `14d` | lock staleness-WARN threshold (never refuses) |
| `SALVO_DIR` | repo root | override the resolved repo root |

---

## A session loop

```bash
salvo fresh -- "start the work"      # fire
salvo radar                          # see it in flight
salvo arcade --watch                 # watch the fan (Ctrl-C to stop watching, shots keep flying)
salvo lock <sid> -- "pick it back up"  # re-enter (or auto-fork if it's still live)
salvo vent <sid>                     # kill it cleanly when done
```

Kill salvo at any point — every shot is a detached tmux pane and keeps running. salvo
re-derives the whole picture from tmux the next time you ask.
