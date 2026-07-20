#!/usr/bin/env python3
"""Small reference seed builder for salvo charged shots."""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path


MAX_MESSAGES = 30
MAX_CHARS = 1800


def error(message: str) -> int:
    print(f"seed-builder: {message}", file=sys.stderr)
    return 1


def find_transcript(prefix: str) -> Path | None:
    root = Path.home() / ".claude" / "projects"
    if not root.is_dir():
        return None
    matches: list[Path] = []
    needle = prefix.lower()
    for project in root.iterdir():
        if not project.is_dir():
            continue
        for path in project.glob(f"{prefix}*.jsonl"):
            if path.is_file() and path.stem.lower().startswith(needle):
                matches.append(path)
    if not matches:
        return None
    if len(matches) > 1:
        raise RuntimeError(f"handoff prefix matches {len(matches)} sessions")
    return matches[0]


def text_from_content(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, dict):
        if content.get("type") == "text" and isinstance(content.get("text"), str):
            return content["text"]
        if isinstance(content.get("text"), str) and not content.get("type"):
            return content["text"]
        return ""
    if not isinstance(content, list):
        return ""

    parts: list[str] = []
    for item in content:
        if isinstance(item, str):
            parts.append(item)
        elif isinstance(item, dict):
            kind = item.get("type")
            if kind == "text" and isinstance(item.get("text"), str):
                parts.append(item["text"])
            elif kind in {"tool_use", "tool_result"}:
                continue
            elif not kind and isinstance(item.get("text"), str):
                parts.append(item["text"])
    return "\n".join(p for p in parts if p).strip()


def compact(text: str) -> str:
    cleaned = "\n".join(line.rstrip() for line in text.strip().splitlines()).strip()
    if len(cleaned) <= MAX_CHARS:
        return cleaned
    return cleaned[:MAX_CHARS].rstrip() + "\n[truncated]"


def parse_transcript(path: Path) -> tuple[dict, list[tuple[str, str]]]:
    meta = {"project": path.parent.name, "session": path.stem}
    messages: list[tuple[str, str]] = []
    valid = 0

    with path.open("r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            raw = line.strip()
            if not raw:
                continue
            try:
                rec = json.loads(raw)
            except json.JSONDecodeError:
                continue
            valid += 1
            for key in ("cwd", "gitBranch", "sessionId"):
                if rec.get(key) and not meta.get(key):
                    meta[key] = str(rec[key])

            msg = rec.get("message") if isinstance(rec.get("message"), dict) else {}
            role = rec.get("type") if rec.get("type") in {"user", "assistant"} else msg.get("role")
            if role not in {"user", "assistant"}:
                continue
            text = text_from_content(msg.get("content"))
            if text:
                messages.append((role, compact(text)))

    if valid == 0:
        raise RuntimeError("session transcript has no parseable records")
    return meta, messages


def render_seed(meta: dict, messages: list[tuple[str, str]]) -> str:
    lines = ["# salvo seed", ""]
    for label, key in (
        ("project", "project"),
        ("cwd", "cwd"),
        ("gitBranch", "gitBranch"),
        ("session", "sessionId"),
    ):
        value = meta.get(key)
        if value:
            lines.append(f"- {label}: {value}")
    if meta.get("sessionId") != meta.get("session"):
        lines.append(f"- transcript: {meta.get('session')}")
    lines.extend(["", "## Recent messages", ""])

    for role, text in messages[-MAX_MESSAGES:]:
        lines.append(f"### {role}")
        lines.append(text)
        lines.append("")
    return "\n".join(lines).strip() + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build a small markdown seed from a Claude transcript.")
    parser.add_argument("--handoff", required=True, help="session id or uuid prefix")
    parser.add_argument("--out", help="write markdown seed to this path; stdout if omitted")
    args = parser.parse_args(argv)

    prefix = args.handoff.strip()
    if not prefix:
        return error("--handoff cannot be empty")

    try:
        transcript = find_transcript(prefix)
    except RuntimeError as exc:
        return error(str(exc))
    if transcript is None:
        return error(f"no transcript found for {prefix}")

    try:
        meta, messages = parse_transcript(transcript)
        output = render_seed(meta, messages)
    except (OSError, RuntimeError) as exc:
        return error(str(exc))

    if not output.strip():
        return error("empty seed output")

    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fd = -1
                fh.write(output)
        finally:
            if fd >= 0:
                os.close(fd)
    else:
        sys.stdout.write(output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
