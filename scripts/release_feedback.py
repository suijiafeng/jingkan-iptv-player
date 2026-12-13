"""Recovery instructions for the Actions summary, without signing data or API responses."""

import os
import re
import sys
from pathlib import Path


def report_failure(commit, target, *, rebuild=False, pending=False, preflight=False):
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if not summary:
        return
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        return
    base = f"https://github.com/{repository}/actions/workflows"
    build = f"[Android phone and TV]({base}/android-build.yml)"
    retry = f"[Publish Android release]({base}/publish-release.yml)"
    valid = bool(re.fullmatch(r"[a-f0-9]{40}", commit))
    lines = ["### Android 构建检查失败" if preflight else "### Android 未完成发布", "",
             f"构建目标 `{target}`"]
    if valid:
        lines.append(f"源码提交 `{commit}`")
    if rebuild:
        lines += [
            "原提交已不在 main 历史中，或原安装包不可用。重跑旧任务无法恢复发布。",
            f"打开 {build} → Run workflow，选择当前 `main` 和 `{target}`，留空 expected_sha。检查通过后会正式发布。",
        ]
    elif not valid:
        lines.append("请填写原构建的 40 位小写提交号。留空时使用当前 main。")
    elif preflight:
        lines.append("未能验证主分支。请先检查 GitHub API 访问权限和连接，再重试构建。")
    else:
        if pending:
            lines.append(f"先在 {build} 确认该提交和目标的签名任务已成功，仍在构建时请等它完成。")
        lines += [
            "先检查失败步骤，修复原因并确认该版本尚未发布。",
            f"签名成功、产物未过期且提交仍在 main 时，打开 {retry} → Run workflow，选择 `main`，"
            f"填写上方完整提交号，目标选择 `{target}`。",
            f"没有相应的有效安装包时，请从 {build} 重新构建。",
        ]
    try:
        with Path(summary).open("a", encoding="utf-8") as output:
            print("\n\n".join(lines), file=output)
    except OSError:
        print("Could not write the recovery instructions to the job summary.", file=sys.stderr)
