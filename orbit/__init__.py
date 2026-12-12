"""Launch the local Orbit window. The HTML showcase also works directly from a file URL."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import webbrowser
from pathlib import Path

from . import bridge

FOLDER = Path(__file__).resolve().parent


def standalone() -> str:
    """Embed only the static showcase assets. There is no data or session lookup here."""
    page = (FOLDER / "index.html").read_text(encoding="utf-8")
    pattern = r'<script defer src="([a-z]+\.js)"></script>'
    names = re.findall(pattern, page)
    scripts = [(FOLDER / name).read_text(encoding="utf-8") for name in names]
    styles = (FOLDER / "orbit.css").read_text(encoding="utf-8")
    logo = base64.b64encode((FOLDER / "mark.svg").read_bytes()).decode()
    hashes = [base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() for s in scripts]
    directives = " ".join(f"'sha256-{digest}'" for digest in hashes)

    page = re.sub(pattern, "", page)
    page = page.replace("script-src 'self'", f"script-src {directives}")
    page = page.replace('<link rel="stylesheet" href="orbit.css">', f"<style>{styles}</style>")
    page = page.replace('"mark.svg"', f'"data:image/svg+xml;base64,{logo}"')
    code = "\n".join(f"<script>{script}</script>" for script in scripts)
    return page.replace("</body>", f"{code}\n  </body>")


def build_window() -> Path:
    code = FOLDER / "Orbit.swift"
    info = plistlib.dumps(
        {
            "CFBundleName": "Salvo",
            "CFBundleIdentifier": "local.salvo.orbit",
            "CFBundleExecutable": "Salvo",
            "CFBundlePackageType": "APPL",
            "CFBundleVersion": "1",
            "NSHighResolutionCapable": True,
            "OrbitPython": sys.executable,
            "OrbitRoot": str(FOLDER),
        }
    )
    version = hashlib.sha256(code.read_bytes() + info).hexdigest()[:16]
    cache = Path.home() / "Library" / "Caches" / "Salvo" / version
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    app = cache / "Salvo.app"
    binary = app / "Contents" / "MacOS" / "Salvo"
    if not binary.is_file():
        print("Building the Salvo window for this Mac…", file=sys.stderr)
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            bundle = Path(tmp) / "Salvo.app"
            output = bundle / "Contents" / "MacOS" / "Salvo"
            output.parent.mkdir(parents=True)
            (bundle / "Contents" / "Info.plist").write_bytes(info)
            subprocess.run(
                [
                    "xcrun",
                    "--sdk",
                    "macosx",
                    "swiftc",
                    "-swift-version",
                    "5",
                    str(code),
                    "-o",
                    str(output),
                ],
                check=True,
            )
            try:
                os.replace(bundle, app)
            except OSError:
                if not binary.is_file():
                    raise
    return binary


def launch(args) -> int:
    tidy = args.cmd == "tidy"
    backend = args.backend or ("herd" if tidy else "demo")
    try:
        if backend == "herd":
            backend = bridge.herd_backend()
        if args.json:
            if backend == "demo":
                raise bridge.Unavailable("Choose --backend herd, herdr, rex or tmux with --json.")
            report = bridge.request(backend, "plan" if tidy else "list", [])
            if "error" in report:
                raise bridge.Unavailable(report["error"])
            print(json.dumps(report))
            return 0
        if not tidy and args.export:
            page = standalone()
            with Path(args.export).open("x", encoding="utf-8") as out:
                out.write(page)
            print(f"Showcase saved to {args.export}")
            return 0
        if backend == "demo" and (sys.platform != "darwin" or args.browser):
            if not webbrowser.open((FOLDER / "index.html").as_uri()):
                raise bridge.Unavailable(f"Open {FOLDER / 'index.html'} in a browser.")
            return 0
        if sys.platform != "darwin":
            raise bridge.Unavailable("Live Orbit windows require macOS. Try salvo orbit --browser.")
        window = build_window()
        os.execv(window, [str(window), backend, args.cmd])
    except (OSError, bridge.Unavailable, subprocess.CalledProcessError) as exc:
        print(f"salvo: {exc}", file=sys.stderr)
        if backend == "demo" and not args.export and not args.json:
            print(
                "The showcase also runs without Swift via salvo orbit --browser.", file=sys.stderr
            )
        return 1
