"""Exercise the real argument boundary with synthetic herd reports. No live writes."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from orbit import bridge, standalone

SALVO = Path(__file__).resolve().parents[1] / "salvo"


def terminal(address, title, state="done"):
    return {
        "address": address,
        "pane": f"p-{address}",
        "session": f"sid-{address}",
        "tabId": f"tab-{address}",
        "tab": title,
        "app": "codex",
        "space": "Sample",
        "status": state,
        "path": "/private/transcripts/secret",
    }


def verdict(row, action="close", reason=None):
    safe = {k: row[k] for k in ("address", "tab", "space", "status")}
    return {**safe, "action": action, "why": reason, "outcome": None}


class OrbitBridge(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {"HC_TERMINAL_ID": "t101"})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.rows = [
            terminal("t1", "Finished, superseded"),
            terminal("t2", "Old by name", "idle"),
            terminal("t3", "Done but still holding work"),
            terminal("t4", "Replacement", "working"),
            terminal("t5", "Idle for 10 days", "idle"),
        ]
        self.report = {
            "mode": "close",
            "applied": False,
            "stopped": [],
            "notActed": [],
            "lineageRead": True,
            "chains": [
                {
                    "predecessors": [
                        verdict(self.rows[0]),
                        verdict(self.rows[2], "skip", "holding work"),
                    ],
                    "keep": self.rows[3],
                }
            ],
            "legacy": [verdict(self.rows[1])],
            "exited": [self.rows[2]],
            "idle": [self.rows[4]],
        }
        self.outcomes = {"t1": "closed", "t2": "closed"}
        self.calls = []
        run = patch.object(bridge.subprocess, "run", side_effect=self.simulate)
        run.start()
        self.addCleanup(run.stop)

    def simulate(self, argv, **kwargs):
        self.calls.append(argv)
        code = 0
        self.assertTrue(kwargs["capture_output"])
        self.assertEqual(argv[:2], ["herd", "--backend"])
        action = argv[3]
        if action == "ls":
            result = self.rows
        elif action == "tidy":
            result = json.loads(json.dumps(self.report))
            if "--apply" in argv:
                result["applied"] = True
                for entry in bridge.decisions(result):
                    address = entry["address"]
                    if address in argv:
                        entry["outcome"] = self.outcomes[address]
                        if entry["outcome"] != "closed":
                            code = 1
            elif result["stopped"]:
                code = 1
        elif action == "read":
            result = {"backend": argv[2], "address": argv[4], "text": "<b>plain text</b>"}
        elif action == "focus":
            return subprocess.CompletedProcess(argv, 0, f"showing {argv[4]}", "")
        else:
            self.fail(f"unexpected verb {action}")
        return subprocess.CompletedProcess(argv, code, json.dumps(result), "")

    def applied(self):
        return [cmd for cmd in self.calls if "--apply" in cmd]

    def test_plan_only_takes_herds_explicit_close_verdicts(self):
        report = bridge.plan("herdr")
        self.assertEqual(report["close"], [r["id"] for r in report["sessions"][:2]])
        self.assertEqual(report["skipped"][0]["why"], "holding work")
        self.assertNotIn("/private", json.dumps(report))
        self.assertNotIn("sid-t", json.dumps(report))
        self.assertEqual(self.applied(), [])

    def test_close_never_expands_to_unreviewed_or_new_targets(self):
        reviewed = bridge.plan("herdr")["close"]
        later = terminal("t6", "Eligible later")
        self.rows.append(later)
        self.report["legacy"].append(verdict(later))
        result = bridge.apply_tidy("herdr", reviewed[:1])
        self.assertEqual(result, {"closed": reviewed[:1], "failures": []})
        self.assertEqual(
            self.applied(), [["herd", "--backend", "herdr", "tidy", "--json", "--apply", "t1"]]
        )

    def test_tidy_outcomes_survive_partial_failure(self):
        ids = bridge.plan("herdr")["close"]
        self.outcomes["t2"] = "not done, changed since the plan: in use"
        result = bridge.apply_tidy("herdr", ids)
        self.assertEqual(result["closed"], ids[:1])
        self.assertIn("in use", result["failures"][0])

    def test_empty_duplicate_unknown_and_wrong_backend_selections_refuse(self):
        token = bridge.plan("herdr")["close"][0]
        for backend, ids in [
            ("herdr", []),
            ("herdr", [token, token]),
            ("herdr", ["unknown"]),
            ("rex", [token]),
            ("tmux", [token]),
        ]:
            with self.subTest(backend=backend, ids=ids):
                self.assertIn("error", bridge.request(backend, "apply", ids))
        self.assertFalse(self.applied())

    def test_same_address_with_replaced_session_cannot_act(self):
        reviewed = bridge.plan("herdr")["close"]
        self.rows[0]["session"] = "new-session"
        for action in ("apply", "focus", "read"):
            self.assertIn("error", bridge.request("herdr", action, reviewed[:1]))
        self.assertTrue(all(call[3] in ("ls", "tidy") for call in self.calls))
        self.assertFalse(self.applied())

    def test_live_work_and_changed_names_drop_from_a_preview(self):
        self.rows[0]["status"] = "working"
        self.rows[1]["tab"] = "Another tab"
        report = bridge.plan("herdr")
        self.assertFalse(report["close"])
        self.assertEqual(len(report["skipped"]), 3)

    def test_protective_stops_and_missing_caller_cannot_apply(self):
        ids = bridge.plan("herdr")["close"]
        del os.environ["HC_TERMINAL_ID"]
        self.assertIn("error", bridge.request("herdr", "apply", ids))
        os.environ["HC_TERMINAL_ID"] = "t101"
        self.report["lineageRead"] = False
        self.assertIn("error", bridge.request("herdr", "apply", ids))
        self.report["lineageRead"] = True
        self.report["stopped"] = ["Cannot verify the focused tab"]
        self.assertIn("error", bridge.request("herdr", "apply", ids))
        self.assertFalse(self.applied())

    def test_herd_read_and_focus_use_one_explicit_backend(self):
        self.rows = [terminal("rex:abc12345", "Window", None)]
        frame = bridge.perform("rex", "list", [])
        row = frame["sessions"][0]
        self.assertEqual(row["status"], "unknown")
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(bridge.perform("rex", "read", [row["id"]])["text"], "<b>plain text</b>")
        self.assertIn("showing", bridge.perform("rex", "focus", [row["id"]])["text"])
        self.assertTrue(all(call[2] == "rex" for call in self.calls))
        self.assertEqual(self.calls[-1][3:], ["focus", "rex:abc12345"])

    def test_foreign_ambiguous_or_invalid_addresses_fail_closed(self):
        for address in ("--apply", "rex:abc12345", "t2", "t1\nmore"):
            self.rows[0]["address"] = address
            self.assertIn("error", bridge.request("herdr", "list", []))

    def test_tmux_metadata_and_prompt_are_private(self):
        row = bridge.tmux_row(
            {
                "tmux": "salvo-12345678",
                "pane": "%31",
                "pid": "123",
                "sid": "private",
                "cwd": "/private/dir/atlas",
                "prompt": "not-for-display",
                "charge": "fresh",
                "state": "in-flight",
                "target": "coastline",
                "activity_mtime": 120,
            }
        )
        self.assertEqual(row["space"], "atlas")
        self.assertEqual(row["status"], "working")
        self.assertEqual(row["at"], 120000)
        self.assertNotIn("private", json.dumps(row))
        self.assertNotIn("not-for-display", json.dumps(row))


class OrbitCLI(unittest.TestCase):
    def test_export_is_static_and_never_clobbers_a_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            page = Path(tmp, "Orbit.html")
            argv = [sys.executable, str(SALVO), "orbit", "--export", str(page)]
            subprocess.run(argv, cwd=tmp, capture_output=True, check=True)
            html = page.read_text(encoding="utf-8")
            self.assertEqual(standalone(), html)
            self.assertIn("script-src 'sha256-", html)
            self.assertNotIn("<script defer src=", html)
            self.assertNotIn(str(Path.home()), html)
            self.assertNotIn("bridge.py", html)
            self.assertNotEqual(subprocess.run(argv, cwd=tmp, capture_output=True).returncode, 0)
            self.assertEqual(html, page.read_text(encoding="utf-8"))

    def test_no_cli_apply_or_export_live_data(self):
        for args in (["tidy", "--apply"], ["orbit", "--backend", "rex", "--export", "live.html"]):
            result = subprocess.run([sys.executable, str(SALVO), *args], capture_output=True)
            self.assertEqual(result.returncode, 2)
