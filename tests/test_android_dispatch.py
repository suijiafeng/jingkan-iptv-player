"""Exercise the Android push entry point offline. No GitHub API writes."""

import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch


SPEC = importlib.util.spec_from_file_location(
    "android_dispatch", Path(__file__).parents[1] / "scripts" / "android-dispatch.py"
)
routing = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(routing)
SHA = "a" * 40


class AndroidDispatchTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        folder = Path(temp.name)
        self.event = folder / "event.json"
        self.output = folder / "output"
        self.summary = folder / "summary"
        self.env = {
            "GITHUB_REF_NAME": "main",
            "GITHUB_EVENT_NAME": "push",
            "GITHUB_REPOSITORY": "example/player",
            "GITHUB_SERVER_URL": "https://github.com",
            "GITHUB_SHA": SHA,
            "GITHUB_EVENT_PATH": str(self.event),
            "GITHUB_OUTPUT": str(self.output),
            "GITHUB_STEP_SUMMARY": str(self.summary),
        }
        self.data = {"ref": "refs/heads/main", "head_commit": {"id": SHA},
                     "commits": [{"message": "feat: earlier\n\n[build-all]"}]}

    def route(self, message, error=None):
        self.data["head_commit"]["message"] = message
        self.event.write_text(json.dumps(self.data))
        with patch.dict(os.environ, self.env, clear=True), \
                patch.object(subprocess, "run", side_effect=error) as call, \
                patch.object(routing.sys, "stderr"):
            return routing.main(), call

    def test_push_checks_only_ignores_earlier_commits(self):
        code, call = self.route("feat(mobile): 修改设置\n\nOnly checks")
        self.assertEqual(code, 0)
        call.assert_not_called()
        self.assertEqual(self.output.read_text(), "target=checks\n")
        self.assertIn("不打包", self.summary.read_text())

    def test_force_push_warns_without_requesting_a_release(self):
        self.data["forced"] = True
        with patch.object(routing.sys, "stdout"):
            code, call = self.route("chore: 整理提交标题")
        self.assertEqual(code, 0)
        call.assert_not_called()
        self.assertIn("main 已强制更新", self.summary.read_text())
        self.assertIn("android-build.yml", self.summary.read_text())

    def test_subject_and_embedded_mentions_never_dispatch(self):
        for text in ("[build-phone] old", "feat: [build-all]", "feat: x\n[build-phone]",
                     "feat: x\n\nexample [build-tv]", "feat: x\n\n[build-all] and more",
                     "feat: x\n\n`[build-all]`", "fix: x\n\n[build-other]"):
            with self.subTest(text=text):
                self.assertIsNone(routing.build_target(text))

    def test_targets_match_original_branch_and_sha(self):
        for target in ("phone", "tv", "all"):
            for branch in ("main", "unified-platforms"):
                with self.subTest(target=target, branch=branch):
                    self.env["GITHUB_REF_NAME"] = branch
                    self.data["ref"] = "refs/heads/" + branch
                    code, call = self.route(f"feat(mobile): 内容\r\n\r\n说明\r\n [build-{target}] \r\n")
                    self.assertEqual(code, 0)
                    call.assert_called_once()
                    args = call.call_args.args[0]
                    self.assertIn("repos/example/player/actions/workflows/android-build.yml/dispatches", args)
                    self.assertIn("ref=" + branch, args)
                    self.assertIn("inputs[target]=" + target, args)
                    self.assertIn("inputs[expected_sha]=" + SHA, args)
                    self.assertNotIn("内容", str(args))

    def test_conflicting_targets_and_wrong_sha_fail_closed(self):
        code, call = self.route("feat: x\n\n[build-tv]\n[build-phone]")
        self.assertEqual(code, 1)
        call.assert_not_called()
        self.data["head_commit"]["id"] = "b" * 40
        code, call = self.route("fix: x\n\n[build-phone]")
        self.assertEqual(code, 1)
        call.assert_not_called()
        self.assertFalse(self.output.exists())

    def test_dispatch_network_error_never_retries(self):
        code, call = self.route("feat: x\n\n[build-tv]", subprocess.TimeoutExpired("gh", 60))
        self.assertEqual(code, 1)
        call.assert_called_once()
        self.assertFalse(self.output.exists())
