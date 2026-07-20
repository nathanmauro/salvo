# salvo — unsafe notes (footguns & operational hazards)

salvo fires real Claude Code sessions and **kills process groups**. It is deliberately
conservative (see the Safety invariants in the [README](../README.md) for the guardrails), but a
tool that runs `kill -KILL -<pgid>` has sharp edges. This is the candid "here be dragons"
list — what can go wrong, and what *not* to do.

---

## Money / tokens

- **Shots outlive your terminal AND salvo itself.** Every shot is a detached tmux pane, by
  design — kill salvo or close the terminal and the `claude` process keeps running and
  **keeps burning tokens** in the background. Nothing reaps it but you. If you fire and walk
  away, you are paying for it. Use `salvo radar` to find what is still in flight, `salvo
  vent` to stop it.
- **`spray` fans N independent token-burning agents at once.** The cost gate
  (`SALVO_MAX_SPRAY`, default 4) is a **confirm, not a cap** — `--yes` blows straight past it
  up to `SALVO_MAX_KILL` (24). `salvo spray --targets a,b,…,t --yes` = 20 concurrent
  sessions, all spending. There is no per-shot budget.
- **`charged` and forks multiply context, not just sessions.** A `charged` shot injects a
  distilled prior transcript into a fresh system prompt; a `lock --fork` / `spray --charge
  fork` clones a thread's whole context into each beam. Bigger seeds → more input tokens on
  every turn of every beam.

## Killing things

- **A single `vent` / `vent --spray` does NOT confirm.** It group-kills immediately
  (`TERM` then `KILL` after a grace window). Only `--force` and the `spray` cost-gate prompt.
  There is no undo — a killed session's in-flight work is gone (the transcript on disk
  remains; the live context does not).
- **`vent --all` is machine-wide, not repo-scoped.** It kills *every* marked salvo shot
  across *all* repos and cwds, not just the one you are sitting in. If you have shots running
  for three different projects, `vent --all` takes all three. (The `SALVO_MAX_KILL` backstop
  caps the count, not the blast radius.)
- **`--force <pid>` kills an arbitrary process.** It is denylist-guarded — it refuses the
  shared spare-daemon pool, `--bg-pty-host`, `--remote-control`, and `daemon run` — but
  the denylist protects the *known-dangerous claude internals only*. It will not stop you
  from `--force`-killing your editor, your database, or a build, if you point it at that pid
  with `--yes`. `--force` is "I know what this pid is" mode.
- **pgid recycling is real.** macOS reassigns a process-group id the instant its leader dies.
  salvo only ever signals the negative pgid it captured (never broadens the target) and
  treats `ESRCH` as gone. `EPERM` is an unconfirmed failure: the pane stays visible for
  review and retry. The recycle window still exists. **Do not run salvo as root** — there
  a recycled-pgid kill could land on something you do own.

## Visibility / state

- **Salvo owns no authoritative persisted state — a tmux wipe blinds it.** Live process
  state is re-derived from tmux + the provenance marker. If the tmux server restarts or you
  run `tmux kill-server`, `radar` goes blank **but Claude child processes may still be
  winding down or orphaned**. Losing the window does not lose the transcript; it loses
  Salvo's normal ability to *see* and `vent` the process.
- **The provenance marker is per-session tmux state, set at spawn.** Shots fired by an older
  salvo (before the `@salvo` marker existed) or by a hand-rolled tmux session are invisible
  to radar/vent. That is the safety property — but it means "radar is clear" is not the same
  as "nothing is running."
- **The label log is advisory but persistent.** `~/.local/state/salvo/shots.jsonl` stores
  launch labels, including up to 120 prompt characters by default, in a private `0600`
  file. Set `SALVO_LOG_PROMPTS=0` before firing to omit prompt snippets. Removing the log
  loses labels, not process control.

## Secrets / leakage

- **Inline seeds and prompts are visible to local process inspection.** A `charged` seed
  under 8 KB rides the pane argv as `--append-system-prompt "$(seed)"`, and your
  `-- PROMPT` is also on the command line. **Do not seed or prompt secrets.** Seeds at or
  above 8 KB use Claude's native `--append-system-prompt-file`; the path remains visible,
  while the seed contents stay out of argv.
- **`charged` carries forward whatever was in the source thread.** The seed is distilled from
  a prior transcript — stale decisions, wrong paths, or sensitive content from that session
  can ride into the new one. Check what you are seeding from (`salvo radar --lockable`).

## Install / environment

- **`install.sh` mutates your machine.** It symlinks into `~/.local/bin`. The `salvo`
  launcher is a symlink to *your checkout* — move or delete the repo and `salvo` breaks
  (a dangling symlink on `PATH`). The installer refuses an existing command by default;
  `--force` explicitly replaces a non-directory collision.
- **macOS-only, as verified.** The pgid-recycle handling, `/private/var` symlink resolution,
  and the reaper integration were built and tested on macOS. Linux is unverified — the
  group-kill semantics differ enough that you should re-verify before trusting `vent` there.
- **"fresh" is a fresh *id*, not a hookless mind.** It starts Claude normally, so your
  configured hooks, MCP servers, project instructions, and other startup context still
  apply. A fresh Salvo shot is not a clean room.

---

## Rules of thumb

1. `radar` before you `vent --all` — know the blast radius.
2. Treat `--force` and `--yes` as "I have read the pid/the count" switches, never reflexes.
3. Never put a secret in a `-- PROMPT` or a seed.
4. Fired and walking away? It is still spending — `vent` it or accept the bill.
5. Lost your tmux server? The shots may be orphans — `ps aux | grep claude`, not just `radar`.
