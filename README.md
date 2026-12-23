# Salvo

**A tiny solar system for coding sessions.**

Every planet is a project space. Every light around it is a session. Click a planet to
fly in, press **Space** to scatter a burst of comets, or hit **Tidy** and watch old
sessions break apart as they spiral into the black hole.

![Salvo Orbit shows six fictional sessions falling into a black hole before the map resets.](./artifacts/salvo-orbit.webp)

## Play it offline

Open [orbit/index.html](./orbit/index.html) from a local checkout in a modern browser.
The showcase comes with 26 fictional sessions. Everything runs locally, including the
procedural planets, the WebGL accretion disk, and the optional synthesized soundtrack.
A Canvas 2D fallback keeps the map usable without WebGL.

```bash
./salvo orbit                 # Showcase in a Mac window
./salvo orbit --browser       # Showcase in your browser
./salvo orbit --export Salvo.html
```

The export is one self-contained HTML file you can share. It always uses fictional
sessions and refuses to overwrite an existing file. The browser version needs no
server, agent accounts, package install, or internet connection.

| Control               | What happens                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| **T**                 | Start or stop a guided tour. In Showcase it includes a Tidy and Restore cycle.                       |
| **D**                 | Clear six fictional sessions, then press again to restore them. On Herdr or Rex this opens a review. |
| **Space**             | Fire a visual salvo. It never launches agents, submits prompts, or closes tabs.                      |
| Click / drag / scroll | Fly to a planet or inspect a light, rotate the system, or zoom.                                      |
| **/**                 | Find a session by title, space, address, agent or status.                                            |
| **M** / **P** / **F** | Toggle sound, motion or full screen. Sound starts off.                                               |
| **0** / **?**         | Return to the system or open the controls.                                                           |

For a hands-free show, press **F**, **M**, then **T**. The controls fade away during
the showcase tour. Move the pointer or press a key to see them again.

## Map live sessions

[Herd](https://github.com/nathanmauro/herd) is the command-line tool Orbit uses to find live
Rex and Herdr sessions. It gives Orbit a list of tabs and a cleanup plan. The offline showcase
and tmux view work without it.

To check the connection, run `herd overview rex` or `herd overview herdr` in the same shell
you use to launch Salvo. If you use both, `herd overview` shows them together.

The local Mac window uses Python 3.9+, Swift and WebKit. The first run builds a
small window host with `xcrun swiftc` under `~/Library/Caches/Salvo`. It opens the
same local files as the browser and adds a narrow bridge to the installed command-line
tools. Closing the window ends the viewer. There is no Salvo server.

```bash
salvo orbit --backend herd    # Resolve the current Herdr or Rex backend once
salvo orbit --backend herdr   # Pin one backend for this view
salvo orbit --backend rex
salvo orbit --backend tmux    # Salvo-owned panes from arcade
salvo tidy                    # Open the configured herd backend at its review screen
salvo tidy --backend herdr --json
```

The source menu switches views without changing Herd’s default backend.
Orbit refreshes the list about every 12 seconds. Selecting **View screen** requests text
for one session. **Focus** goes through `herd focus` and shows any refusal from the
backend. The tmux view offers a screen preview and an attach command.

### What Tidy really does

**Preview is read-only.** Orbit reads `herd tidy --json` and matches its explicit
close decisions to current sessions. A finished, idle or exited tab alone never
qualifies. Review the protected entries, uncheck anything you want to keep, and choose
**Play preview** to see the effect with the real names. The lights return afterward.

For live cleanup, launch `salvo tidy` **inside a Herdr terminal**. When herd can verify
the plan, **Close** opens a separate Mac confirmation with the selected names and
addresses. Orbit checks the plan again and passes only the selected addresses to
`herd --backend herdr tidy --apply`. It animates only confirmed closures and reports
skips or failures. Rex supports preview only. The showcase's Restore button applies
only to fictional sessions.

To answer a session from another device, see [Rex App](https://github.com/nathanmauro/rex-app).
The [Agent Field Manual](https://github.com/nathanmauro/agent-field-manual) covers how I hand
work from one session to the next.

## The terminal tool

I started Salvo for fun while exploring how coding agents work. The original
tmux control plane for Claude Code is still here. It can launch one
session, fan a prompt across a labeled grid, carry context forward, and stop the
process groups it owns. tmux owns process lifetime and Claude owns conversation
history. A small private log keeps advisory launch metadata and display labels.

<p align="center">
  <img
    src="./artifacts/salvo-arcade-demo.gif"
    width="900"
    alt="Salvo spraying three isolated fake Claude sessions, monitoring them in Arcade, folding child activity into one shot, and venting the grid."
  />
</p>

<p align="center"><sub>The real Salvo CLI and tmux process-control path, driven by a fake Claude binary in an isolated temp home. Zero tokens spent.</sub></p>

### What it does

- **Launch:** start fresh, continue the latest local thread, preload a distilled seed,
  or resume/fork a specific thread.
- **Fan out:** launch labeled, independent shots into one tiled tmux grid.
- **Observe:** inspect live work with `radar`, the per-shot `arcade`, JSON output, or the
  actual tmux panes.
- **Stop:** terminate the complete process group for a Salvo-owned shot, including its
  MCP children, while leaving unrelated Claude sessions alone.

Modern Claude Code also has built-in background, tmux, agent, and worktree surfaces.
Salvo is not trying to replace them. Its particular experiment is the combination of
labeled fan-out, liveness-aware resume/fork behavior, a consolidated arcade view,
pre-minted session IDs, and provenance-gated process-group cleanup.

## Install the CLI

The terminal launcher is verified on **macOS** with Python 3.9+, `tmux`, and the
`claude` CLI on `PATH`. You can install the command and use Orbit without Claude.

```bash
git clone https://github.com/nathanmauro/salvo.git
cd salvo

# Inspect the exact command without launching Claude or spending tokens.
./salvo fresh --dry-run -- "review the parser"

# Install a symlink at ~/.local/bin/salvo and zsh completion at ~/.zfunc/_salvo.
./install.sh
salvo orbit
```

The installer is idempotent for this checkout and refuses to overwrite an existing
command or completion link. Use `./install.sh --force` only when you intentionally
want to replace that path. `~/.zshrc` loads `~/.zfunc` before `compinit`; open a new
shell, then `salvo <Tab>` completes commands. `salvo lock`, `salvo vent`, and
`salvo attach` complete thread and grid ids from `salvo radar`, which only reads
tmux and transcripts. To uninstall, remove the symlinks:

```bash
rm ~/.local/bin/salvo ~/.zfunc/_salvo
```

## The model: spread × charge

Salvo grew around two design axes, not a promise that every combination should exist:

| Goal                            | One session        | Fan-out                   |
| ------------------------------- | ------------------ | ------------------------- |
| Start new context               | `fresh`            | `spray`                   |
| Carry a distilled seed          | `charged`          | intentionally unsupported |
| Resume or fork existing context | `continue`, `lock` | `spray --charge fork`     |

**Spread** is one shot versus many. The code and historical notes call the one-shot
geometry a “laser,” but `laser` is not a command. **Charge** is what a shot knows at
launch. Some combinations are refused on purpose: concurrently resuming one transcript
into multiple processes can corrupt it, while a charged fan would need an explicit
per-target seed model.

## How it works

```mermaid
flowchart LR
    U["Your shell"] --> S["Salvo CLI"]
    S -->|"launch bare Claude commands"| T["Detached tmux panes"]
    T --> C["Claude + MCP process groups"]
    C -->|"write"| J["Claude JSONL transcripts"]

    T -. "liveness and exit status" .-> O["radar · arcade · attach"]
    J -. "context and activity" .-> O
    A["Private advisory labels<br/>shots.jsonl"] -.-> O
    S --> A
    S -->|"vent owned process groups"| C
```

Two implementation choices do most of the work:

1. **Pre-minted IDs.** A fresh shot gets a Python `uuid.uuid4()` before launch, so its
   transcript path is deterministic without a discovery handshake.
2. **Bare tmux pane commands.** Each pane runs `claude` directly—no shell trailer—so
   the pane leader and process-group leader line up. `vent` can signal the group instead
   of leaving MCP children behind.

Killing the Salvo CLI itself does not kill the detached shots. Run `salvo radar` later
and Salvo rebuilds the live view from tmux.

## A 60-second tour

### Fire

```bash
salvo fresh -- "investigate the flaky test"
salvo charged --from <sid-prefix> -- "continue from this distilled context"
salvo continue -- "pick up the latest thread in this repo"
salvo lock <sid-prefix> -- "re-enter this thread"
salvo spray --targets parser,docs,tests -- "review this area"
salvo spray --charge fork --from <sid-prefix> --targets option-a,option-b
```

All fire commands accept `--model` and `--effort`. `fresh`, `charged`, `lock`, and
`spray` also support `--dry-run` where applicable.

`lock` checks whether the selected thread is live. A quiescent thread resumes in place;
a live thread is forked automatically so two processes never write the same transcript.

`charged` uses the bundled [`tools/seed-builder.py`](./tools/seed-builder.py) unless a
richer local builder is configured. Small seeds use `--append-system-prompt`; larger
seeds use Claude's native `--append-system-prompt-file`, so the public install does not
depend on a private hook.

### Observe

```bash
salvo radar                 # Salvo-owned live shots
salvo radar --all           # Include classified foreign Claude processes
salvo radar --lockable      # Threads this repo can resume
salvo radar --watch         # Refreshing live table
salvo arcade                # One row per shot; child activity folded into the parent
salvo arcade --watch
salvo attach <grid-id>      # Enter the actual tmux grid
```

When output is piped—or when `--json` is used—`radar` and `arcade` emit structured
frames instead of starting a watch loop.

### Stop

```bash
salvo vent <sid-prefix>        # One shot
salvo vent --spray <grid-id>   # One fan
salvo vent --all               # Every Salvo-owned shot on this tmux server
```

`vent --force <pid>` exists as an expert escape hatch for non-Salvo processes. It is
denylist-guarded and confirms interactively, but it can still kill the wrong process if
you give it the wrong PID. It is intentionally not part of the normal workflow.

## Safety and limitations

- **Ownership first.** Salvo stamps each tmux session with an `@salvo` marker. A
  `salvo-*` name alone is never enough to make a process a normal `vent` target.
- **Fail visible.** If a process-group kill cannot be attempted, Salvo keeps the pane so
  `radar` can still see it and a later retry remains possible.
- **Cost is real.** Detached shots keep running—and spending—after your terminal closes.
  `spray` confirms above `SALVO_MAX_SPRAY` (default 4); it is a warning, not a budget.
- **Local state is private, not nonexistent.** `~/.local/state/salvo/shots.jsonl` is an
  advisory `0600` log. By default it includes up to 120 prompt characters for display;
  set `SALVO_LOG_PROMPTS=0` to omit prompt snippets. A legacy
  `~/.local/state/cockpit/salvo/shots.jsonl` is read for compatibility but no longer
  written.
- **Command lines are visible locally.** Prompts and small charged seeds can appear in
  `ps`; Claude transcripts also contain conversation content. Do not put secrets in a
  prompt or seed.
- **tmux is the live index.** Wiping the tmux server can blind Salvo while child
  processes are still winding down. `radar clear` means “no marked Salvo panes,” not
  “no Claude process exists anywhere.”
- **The native launcher targets macOS.** Linux process-group behavior has not been verified. This is a
  local, single-user experiment with no scheduler, token budget, remote control plane,
  or multi-user isolation.

The candid failure modes are collected in
[`docs/unsafe-notes.md`](./docs/unsafe-notes.md).

## Testing

The smoke suite uses the real Salvo, tmux, process groups, transcript layout, and vent
path, but injects a fake Claude binary. It creates its own temporary `HOME` and tmux
socket, spends zero Claude tokens, and does not touch your live tmux server.

```bash
python3 -m unittest discover -s tests -p 'test_orbit.py'
sh tests/test_install.sh
sh tests/test_seed_builder.sh
bash tests/test_salvo_smoke.sh
```

[`.github/workflows`](./.github/workflows) defines the same checks for a macOS runner. GitHub
Actions is off for this repository, so run them locally. The Orbit tests simulate
herd responses, including a changed session, a partial failure and an empty selection.

<details>
<summary>Test and record the Orbit showcase</summary>

For the optional browser test, make `playwright-core` and its WebKit build available to
Node. The recording also needs `ffmpeg` and `img2webp`. It uses the offline showcase,
renders its audio without a microphone, and writes the preview and movie under
`tmp/orbit-demo/`.

```bash
node tests/test_orbit_ui.cjs
node tools/demo-orbit.cjs
cp tmp/orbit-demo/salvo-orbit.webp artifacts/salvo-orbit.webp
```

</details>

<details>
<summary>Re-record the terminal demo</summary>

The driver uses the same isolated fake-Claude strategy:

```bash
asciinema rec \
  --quiet --overwrite --headless --return \
  --window-size 112x26 --idle-time-limit 1 \
  --command "bash tools/demo-arcade.sh" \
  artifacts/salvo-arcade-demo.cast

agg --quiet --theme github-dark --font-size 14 \
  --cols 112 --rows 26 --speed 1.2 --idle-time-limit 1 \
  --fps-cap 20 --last-frame-duration 2 \
  artifacts/salvo-arcade-demo.cast \
  artifacts/salvo-arcade-demo.gif
```

</details>

## Configuration

| Variable             | Default                                      | Purpose                                                  |
| -------------------- | -------------------------------------------- | -------------------------------------------------------- |
| `SALVO_CLAUDE_BIN`   | `claude`                                     | Claude executable; injectable for tests                  |
| `SALVO_CLAUDE_ARGS`  | empty                                        | Global Claude arguments such as model and effort         |
| `SALVO_STATE_DIR`    | `~/.local/state/salvo`                       | Private advisory labels and generated seeds              |
| `SALVO_LOG_PROMPTS`  | `1`                                          | Set to `0` to omit prompt snippets from the advisory log |
| `SALVO_SEEDS_DIR`    | `~/.claude/seeds`                            | Pre-built seed lookup                                    |
| `SALVO_SEED_BUILDER` | bundled builder, or compatible local builder | Seed-builder command prefix                              |
| `SALVO_MAX_SPRAY`    | `4`                                          | Confirm-before-fire threshold                            |
| `SALVO_MAX_KILL`     | `24`                                         | Runaway vent/fan backstop                                |
| `SALVO_VENT_GRACE`   | `3`                                          | Seconds before TERM escalates to KILL                    |
| `SALVO_STALE_SECS`   | `14d`                                        | Age at which `lock` warns about cold context             |

## Project history

The original [`docs/plan.md`](./docs/plan.md) is preserved as a historical build
notebook. It records the early recon → divergence → scoring → synthesis → red-team
workflow that shaped Salvo, including the rough edges and machine-specific discoveries.
The README is the current user reference; the notebook is intentionally the archaeology.

Salvo is MIT licensed. See [`LICENSE`](./LICENSE).
