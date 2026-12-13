"""Route a push using only the last commit's body. Never run commit text as code."""

import json
import os
import subprocess
import sys
from pathlib import Path

MARKERS = {f"[build-{target}]": target for target in ("phone", "tv", "all")}


def build_target(message):
    # Git separates the subject from the body with a blank line.
    _, separator, body = message.replace("\r\n", "\n").partition("\n\n")
    if not separator:
        return None
    targets = {MARKERS[line.strip()] for line in body.splitlines() if line.strip() in MARKERS}
    if len(targets) > 1:
        raise ValueError("提交正文中有多个 Android 构建目标。请只选一个，双端使用 [build-all]。")
    return next(iter(targets), None)


def dispatch(event, env):
    branch = env["GITHUB_REF_NAME"]
    if env["GITHUB_EVENT_NAME"] != "push" or branch not in ("main", "unified-platforms"):
        raise ValueError("只允许处理 main 和 unified-platforms 的推送。")
    head = event.get("head_commit") or {}
    sha = env["GITHUB_SHA"]
    if head.get("id") != sha or event.get("ref") != f"refs/heads/{branch}":
        raise ValueError("推送的分支或提交号不一致，已停止。")
    target = build_target(head["message"])
    if not target:
        return "checks"
    # Dispatch by branch and require the receiver to match the original SHA.
    # Never retry an ambiguous POST as it may already have started a release.
    subprocess.run([
        "gh", "api", "--method", "POST",
        f"repos/{env['GITHUB_REPOSITORY']}/actions/workflows/android-build.yml/dispatches",
        "-f", f"ref={branch}", "-f", f"inputs[target]={target}",
        "-f", f"inputs[expected_sha]={sha}",
    ], check=True, timeout=60)
    return target


def main():
    env = os.environ
    try:
        event = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        target = dispatch(event, env)
        with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            print(f"target={target}", file=output)
        with open(env["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            url = f"{env['GITHUB_SERVER_URL']}/{env['GITHUB_REPOSITORY']}/actions/workflows/android-build.yml"
            if event.get("forced") and env["GITHUB_REF_NAME"] == "main":
                warning = "main 已强制更新。请检查在途的 Android 构建，旧提交脱离主分支时需要重新构建。"
                print(f"::warning::{warning}")
                print(f"{warning} [查看构建记录]({url})\n", file=summary)
            if target == "checks":
                print("本次仅执行代码检查，不打包或发布。", file=summary)
            else:
                print(f"已请求构建 `{target}`，检查和发布结果请查看 [Android phone and TV]({url})。", file=summary)
    except (OSError, KeyError, ValueError, subprocess.SubprocessError) as exc:
        detail = str(exc) if type(exc) is ValueError else "无法确认构建请求。请先查看 Android phone and TV 的运行记录，避免重复发布。"
        print(f"::error::{detail}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
