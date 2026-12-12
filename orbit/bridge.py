"""Narrow, local adapters for the Orbit window. Nothing here sends prompts or starts sessions."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKENDS = ("herdr", "rex", "tmux")
STATES = {"working", "blocked", "idle", "done", "error"}


class Unavailable(Exception):
    """An operation that can't be verified should surface in the window."""


def command(argv: list[str], *, report=False) -> str:
    try:
        proc = subprocess.run(
            argv,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=100 if report else 25,
            env={**os.environ, "_ZO_DOCTOR": "0"},
        )
    except FileNotFoundError:
        raise Unavailable(f"{argv[0]} is not installed or isn't on PATH.") from None
    except subprocess.TimeoutExpired:
        raise Unavailable(f"{argv[0]} timed out. Refresh before trying again.") from None

    # herd emits a valid tidy report even on a partial failure or a protective stop.
    if proc.returncode and not (report and proc.stdout.lstrip().startswith("{")):
        reason = (proc.stderr or proc.stdout or f"{argv[0]} exited {proc.returncode}").strip()
        raise Unavailable(reason[:420])
    return proc.stdout


def herd_backend() -> str:
    report = command(["herd", "backend"])
    match = re.match(r"backend:\s+(rex|herdr)\b", report)
    if not match:
        raise Unavailable("Choose --backend herdr or --backend rex for Orbit.")
    return match[1]


def token(*identity) -> str:
    """An old selection must not resolve to a replacement session in the same pane."""
    packed = json.dumps(identity, separators=(",", ":")).encode()
    return hashlib.sha256(packed).hexdigest()[:32]


def label(value, fallback):
    return str(value or fallback).strip() or fallback


def herd_row(source: str, item: dict) -> dict:
    address = item["address"]
    valid = r"t[a-zA-Z0-9]+" if source == "herdr" else r"rex:(?:block:)?[0-9a-fA-F-]{8,36}"
    if not re.fullmatch(valid, address):
        raise Unavailable("herd returned an unexpected terminal address.")

    ident = token(
        source,
        address,
        item.get("pane"),
        item.get("tabId"),
        item.get("session"),
        item.get("app"),
        item.get("space"),
        item.get("tab"),
    )
    status = item.get("status")
    return {
        "id": ident,
        "address": address,
        "title": label(item.get("tab"), address),
        "space": label(item.get("space"), "Untitled"),
        "app": label(item.get("app") or item.get("program"), "Terminal"),
        "status": status if status in STATES else "unknown",
        "at": int(item.get("at") or 0),
    }


def tmux_row(item: dict) -> dict:
    grid = item["tmux"]
    pane = item["pane"]
    if not re.fullmatch(r"salvo-[\w.-]+", grid) or not re.fullmatch(r"%[0-9]+", pane):
        raise Unavailable("Unexpected Salvo grid or pane identifier.")
    states = {"in-flight": "working", "hit": "done", "crash": "error"}
    return {
        "id": token("tmux", grid, pane, item["pid"], item["sid"]),
        "address": pane,
        "title": label(item.get("target"), f"{item['charge']} · {grid} {pane}"),
        "space": Path(item.get("cwd") or "").name or grid,
        "app": "Claude",
        "status": states.get(item["state"], "unknown"),
        "at": int((item.get("activity_mtime") or 0) * 1000),
        "grid": grid,
    }


def sessions(source: str, *, fresh=False) -> list[dict]:
    if source == "tmux":
        if not shutil.which("tmux"):
            raise Unavailable("tmux isn't on PATH.")
        raw = command([sys.executable, str(ROOT / "salvo"), "arcade", "--json"])
        rows = [tmux_row(item) for item in json.loads(raw)]
    else:
        flags = ["--fresh"] if fresh else []
        raw = command(["herd", "--backend", source, "ls", "--json", *flags])
        rows = [herd_row(source, item) for item in json.loads(raw)]
    if len({r["address"] for r in rows}) != len(rows):
        raise Unavailable("More than one session has the same address. Refresh the map.")
    return rows


def tidy_report(source: str, addresses: tuple[str, ...] = ()) -> dict:
    if source not in ("herdr", "rex") or (addresses and source != "herdr"):
        raise Unavailable("This source cannot perform that tidy operation.")
    args = ["herd", "--backend", source, "tidy", "--json"]
    if addresses:
        args.extend(["--apply", *addresses])

    report = json.loads(command(args, report=True))
    if report["mode"] != "close" or report["applied"] is not bool(addresses):
        raise Unavailable("Unexpected tidy report. Refresh to check the current sessions.")
    return report


def decisions(report):
    for chain in report["chains"]:
        yield from chain["predecessors"]
    yield from report["legacy"]


def same_tab(row, entry):
    return (
        row["address"] == entry["address"]
        and row["space"] == label(entry["space"], "Untitled")
        and row["title"] == label(entry["tab"], entry["address"])
    )


def plan(source: str) -> dict:
    """Only herd decides eligibility. In particular, 'idle', 'done' and 'exited' are not plans."""
    report = tidy_report(source)
    rows = sessions(source, fresh=True)
    by_address = {r["address"]: r for r in rows}
    close = []
    skipped = []
    issues = list(report["stopped"])
    if source == "rex":
        issues.append("Rex supports tidy previews only.")
    if not report["lineageRead"]:
        issues.append("herd couldn't verify session lineage.")
    if source == "herdr" and not os.environ.get("HC_TERMINAL_ID"):
        issues.append("For live closing, run salvo tidy from a Herdr terminal.")

    for entry in decisions(report):
        row = by_address.get(entry["address"])
        if not row or not same_tab(row, entry) or row["status"] != entry["status"]:
            skipped.append({"name": entry["address"], "why": "Changed during review"})
        elif entry["action"] == "close" and row["status"] in ("done", "idle"):
            close.append(row["id"])
        else:
            skipped.append(
                {
                    "name": f"{row['space']} / {row['title']} · {row['address']}",
                    "why": entry.get("why") or "Protected by herd",
                }
            )
    return {"sessions": rows, "close": close, "skipped": skipped, "issues": issues}


def apply_tidy(source: str, ids: list[str]) -> dict:
    if source != "herdr" or not ids or len(set(ids)) != len(ids):
        raise Unavailable("Select one or more distinct Herdr sessions.")
    # Rebuild the plan after confirmation. Never pass an empty selection to --apply:
    # an empty address list means all eligible tabs, including ones the user never saw.
    current = plan(source)
    if current["issues"] or not set(ids).issubset(current["close"]):
        raise Unavailable("The tidy plan changed. Review it again before closing sessions.")
    selected = {r["address"]: r for r in current["sessions"] if r["id"] in ids}
    if len(selected) != len(ids):
        raise Unavailable("Session identity changed during review.")
    report = tidy_report(source, tuple(selected))
    closed = []
    failures = list(report["stopped"])
    for entry in decisions(report):
        row = selected.get(entry["address"])
        if row and same_tab(row, entry) and entry["outcome"] == "closed":
            closed.append(row["id"])
        elif row:
            reason = entry.get("outcome") or entry.get("why") or "Skipped"
            failures.append(f"{row['address']} · {reason}")
    for missed in report["notActed"]:
        failures.append(f"{missed['address']} · {missed['why']}")
    return {"closed": closed, "failures": list(dict.fromkeys(failures))}


def perform(source: str, action: str, ids: list[str]) -> dict:
    if source not in BACKENDS:
        raise Unavailable("Unknown backend.")
    if action in ("list", "refresh"):
        return {"sessions": sessions(source, fresh=action == "refresh")}
    if action == "plan":
        return plan(source)
    if action == "apply":
        return apply_tidy(source, ids)
    if action not in ("read", "focus") or len(ids) != 1:
        raise Unavailable("Unknown session operation.")

    row = next((r for r in sessions(source, fresh=True) if r["id"] == ids[0]), None)
    if not row:
        raise Unavailable("The session changed. Refresh and select it again.")
    address = row["address"]
    if source == "tmux":
        if action != "read":
            raise Unavailable("Attach to this grid with salvo attach.")
        text = command(["tmux", "capture-pane", "-p", "-t", address])
    elif action == "read":
        raw = command(["herd", "--backend", source, "read", address, "--lines", "32", "--json"])
        result = json.loads(raw)
        if result.get("backend") != source or not isinstance(result.get("text"), str):
            raise Unavailable("herd could not read this screen.")
        text = result["text"]
    else:
        text = command(["herd", "--backend", source, "focus", address])
    return {"text": text[-24000:].rstrip()}


def request(source: str, action: str, ids: list[str]) -> dict:
    try:
        return perform(source, action, ids)
    except (Unavailable, OSError) as exc:
        return {"error": str(exc)}
    except (ValueError, KeyError, TypeError, AttributeError):
        return {"error": "Unreadable session data. Refresh to check the current sessions."}


if __name__ == "__main__":
    print(json.dumps(request(sys.argv[1], sys.argv[2], sys.argv[3:])))
