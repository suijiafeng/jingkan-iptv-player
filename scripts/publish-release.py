#!/usr/bin/env python3
"""Publish only verified artifacts from trusted main builds.

No repository code or artifact is executed. --dry-run performs all producer and
payload checks without creating tags, drafts, assets or releases.
"""

import argparse
import hashlib
import http.client
import io
import json
import os
import re
import stat
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
import zlib
from dataclasses import dataclass

from release_feedback import report_failure


SHA = re.compile(r"[0-9a-f]{40}\Z")
HASH = re.compile(r"[0-9a-f]{64}\Z")
SAFE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,179}\Z")
MAX_ARCHIVE = 512 * 1024 * 1024
MAX_JSON = 8 * 1024 * 1024
MAX_METADATA = 64 * 1024
WORKFLOWS = {
    "android": ".github/workflows/android-build.yml",
    "ios": ".github/workflows/ios-build.yml",
}
PACKAGES = {"phone": "com.jingkan.personal", "tv": "com.jingkan.television"}
ABIS = {"phone": ["arm64-v8a"], "tv": ["armeabi-v7a", "arm64-v8a"]}


class ReleaseError(Exception):
    """A deliberately sanitized error safe to print in CI."""


class RebuildRequired(ReleaseError):
    """The old build cannot be published by retrying this run."""


class Pending(Exception):
    """A required build is not ready; not a release failure."""


def require(condition, message):
    if not condition:
        raise ReleaseError(message)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return (json.dumps(value, sort_keys=True, indent=2) + "\n").encode()


def parse_json(data, label):
    require(len(data) <= MAX_METADATA, f"{label}: metadata is too large.")
    try:
        value = json.loads(data)
    except (ValueError, UnicodeError):
        raise ReleaseError(f"{label}: invalid JSON.") from None
    require(isinstance(value, dict), f"{label}: expected a JSON object.")
    return value


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class GitHub:
    def __init__(self, repository, token):
        require(
            re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository),
            "GITHUB_REPOSITORY must identify one GitHub repository.",
        )
        require(bool(token), "GH_TOKEN or GITHUB_TOKEN is required.")
        self.repository = repository
        self.token = token
        self.base = f"https://api.github.com/repos/{repository}/"
        self.opener = urllib.request.build_opener(NoRedirect())

    def _response(self, url, *, method="GET", data=None, accept=None, auth=True,
                  content_type=None, timeout=60):
        headers = {"User-Agent": "jingkan-release", "Accept": accept or
                   "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
        if auth:
            headers["Authorization"] = f"Bearer {self.token}"
        if content_type:
            headers["Content-Type"] = content_type
        # A retry after an ambiguous POST/PATCH could create or overwrite data.
        for attempt in range(3 if method == "GET" else 1):
            try:
                return self.opener.open(
                    urllib.request.Request(url, data=data, headers=headers, method=method),
                    timeout=timeout,
                )
            except urllib.error.HTTPError as error:
                if method == "GET" and error.code in (429, 500, 502, 503, 504) and attempt < 2:
                    error.close()
                    time.sleep(attempt + 1)
                    continue
                raise
            except (urllib.error.URLError, TimeoutError, OSError):
                if method == "GET" and attempt < 2:
                    time.sleep(attempt + 1)
                    continue
                raise ReleaseError("GitHub request failed or timed out.") from None

    def request(self, path, method="GET", payload=None, allow_404=False):
        require(not path.startswith(("/", "http")), "Invalid API path.")
        data = None if payload is None else json_bytes(payload)
        url = self.base + path if path else self.base.rstrip("/")
        try:
            with self._response(url, method=method, data=data,
                                content_type="application/json" if data else None) as response:
                body = response.read(MAX_JSON + 1)
                require(len(body) <= MAX_JSON, "GitHub JSON response is too large.")
                if not body:
                    return None
                try:
                    return json.loads(body)
                except (ValueError, UnicodeError):
                    raise ReleaseError("GitHub returned invalid JSON.") from None
        except urllib.error.HTTPError as error:
            status = error.code
            error.close()
            if allow_404 and status == 404:
                return None
            raise ReleaseError(f"GitHub API {method} failed (HTTP {status}).") from None

    def pages(self, path, key=None):
        separator = "&" if "?" in path else "?"
        rows = []
        for page in range(1, 101):
            result = self.request(f"{path}{separator}per_page=100&page={page}")
            batch = result.get(key) if key else result
            require(isinstance(batch, list), "Unexpected GitHub list response.")
            rows.extend(batch)
            if len(batch) < 100:
                return rows
        raise ReleaseError("GitHub pagination exceeded the safety limit.")

    def download(self, path):
        """Follow signed storage URLs without ever forwarding API credentials."""
        url = self.base + path
        authenticated = True
        # Actions returns a signed redirect through its JSON API. Sending octet
        # to that endpoint is HTTP 415; release assets use octet to select bytes.
        accept = ("application/vnd.github+json" if re.fullmatch(r"actions/artifacts/[0-9]+/zip", path)
                  else "application/octet-stream")
        for _ in range(5):
            try:
                with self._response(url, accept=accept, auth=authenticated) as response:
                    body = response.read(MAX_ARCHIVE + 1)
                    require(len(body) <= MAX_ARCHIVE, "Downloaded file exceeds the size limit.")
                    return body
            except urllib.error.HTTPError as error:
                status = error.code
                location = error.headers.get("Location")
                error.close()
                if status in (301, 302, 303, 307, 308) and location:
                    url = urllib.parse.urljoin(url, location)
                    parts = urllib.parse.urlsplit(url)
                    require(parts.scheme == "https" and parts.hostname and not parts.username
                            and not parts.password, "Unsafe download redirect.")
                    authenticated = False
                    accept = "application/octet-stream"
                    continue
                raise ReleaseError(f"Download failed (HTTP {status}).") from None
            except (http.client.IncompleteRead, TimeoutError, OSError):
                raise ReleaseError("Download ended early or timed out.") from None
        raise ReleaseError("Download exceeded the redirect limit.")

    def upload(self, release_id, name, data):
        # Construct the GitHub upload endpoint; do not trust an artifact-provided URL.
        url = (f"https://uploads.github.com/repos/{self.repository}/releases/"
               f"{release_id}/assets?name={urllib.parse.quote(name, safe='')}")
        try:
            with self._response(url, method="POST", data=data,
                                content_type="application/octet-stream", timeout=300) as response:
                return json.loads(response.read(MAX_JSON + 1))
        except urllib.error.HTTPError as error:
            status = error.code
            error.close()
            raise ReleaseError(f"Asset upload failed (HTTP {status}); draft retained.") from None
        except (ValueError, UnicodeError):
            raise ReleaseError("Asset upload returned invalid JSON; draft retained.") from None


def verify_main(api, commit):
    require(isinstance(commit, str) and SHA.fullmatch(commit), "Invalid build commit.")
    main = api.request("branches/main")["commit"]["sha"]
    require(isinstance(main, str) and SHA.fullmatch(main), "Invalid main commit.")
    comparison = api.request(f"compare/{commit}...{main}", allow_404=True)
    if comparison is None or not (
        comparison.get("status") in ("identical", "ahead")
        and comparison.get("base_commit", {}).get("sha") == commit
        and comparison.get("merge_base_commit", {}).get("sha") == commit
    ):
        raise RebuildRequired(
            "Requested commit is not on main's history. Start a new Android build on current main."
        )
    return main


def verify_run(run, commit, repository_id, workflow_id, path):
    require(
        run.get("head_sha") == commit and run.get("head_branch") == "main"
        and run.get("event") in ("push", "workflow_dispatch")
        and run.get("repository", {}).get("id") == repository_id
        and run.get("head_repository", {}).get("id") == repository_id
        and run.get("workflow_id") == workflow_id
        and run.get("path", "").split("@")[0] == path,
        "Build run identity does not match the trusted main workflow.",
    )


PLANS = {"Android / publish": "all", "Android / build all": "all",
         "Android / build phone": "phone", "Android / build tv": "tv"}
BUILD_TAG = re.compile(r"builds-([a-f0-9]{40})(?:-(phone|tv))?")


def build_tag(commit, scope):
    return "builds-" + commit + ("" if scope == "all" else "-" + scope)


def bundle_scope(bundle):
    return bundle.runs.get("android", {}).get("scope", "all")


def verify_android_jobs(api, run, *, allow_duplicate=False):
    # The parent run cannot finish until this publisher returns. Only trust
    # completed matrix jobs, including their upload and signing-key cleanup.
    jobs = api.pages(f"actions/runs/{run['id']}/jobs?filter=all", "jobs")
    signed = [job for job in jobs if job.get("name") in ("Signed Android phone", "Signed Android tv")]
    if allow_duplicate and not signed and run.get("conclusion") == "success":
        return False
    latest = {}
    for job in signed:
        name = job["name"]
        if name not in latest or job["run_attempt"] > latest[name]["run_attempt"]:
            latest[name] = job
    scope = PLANS[run["display_title"]]
    run["scope"] = scope
    expected = PACKAGES if scope == "all" else [scope]
    require(set(latest) == {"Signed Android " + t for t in expected} and all(job.get("conclusion") == "success"
            and job.get("status") == "completed" and job.get("completed_at")
            for job in latest.values()), "Selected signed Android jobs must succeed.")
    # Keep release metadata identical when only the publisher is retried.
    run["updated_at"] = max(job["completed_at"] for job in latest.values())
    run["run_attempt"] = max(job["run_attempt"] for job in latest.values())
    return True


def select_runs(api, commit, repository_id, *, include_ios=False, release_run_id=None, scope="all"):
    runs = {}
    for target in (("android", "ios") if include_ios else ("android",)):
        path = WORKFLOWS[target]
        filename = path.rsplit("/", 1)[-1]
        workflow = api.request(f"actions/workflows/{filename}")
        require(workflow.get("path") == path, "Unexpected build workflow path.")
        if target == "android" and release_run_id:
            require(re.fullmatch(r"[1-9][0-9]*", release_run_id), "Invalid release run ID.")
            run = api.request(f"actions/runs/{release_run_id}")
            verify_run(run, commit, repository_id, workflow["id"], path)
            require(str(run["id"]) == release_run_id and run.get("display_title") in PLANS
                    and run.get("status") == "in_progress", "Release trigger does not match active build.")
            verify_android_jobs(api, run)
            run["release_run_id"] = release_run_id
            runs[target] = run
            continue
        candidates = api.pages(
            f"actions/workflows/{filename}/runs?branch=main&head_sha={commit}", "workflow_runs"
        )
        candidates = [r for r in candidates if r.get("head_sha") == commit
                      and r.get("head_branch") == "main"
                      and r.get("event") in ("push", "workflow_dispatch")]
        if target == "android":
            # Historical dual builds used the commit title. Never combine separate runs.
            candidates = [r for r in candidates if r.get("display_title") not in (
                "Android / checks", "Android / phone", "Android / tv")
                and PLANS.get(r.get("display_title"), "all") == scope]
        for candidate in sorted(candidates, key=lambda r: (r.get("run_number", 0), r.get("id", 0)), reverse=True):
            run = api.request(f"actions/runs/{candidate['id']}")
            verify_run(run, commit, repository_id, workflow["id"], path)
            if run.get("status") != "completed":
                raise Pending(f"Waiting for the trusted {target} main build to complete.")
            if target == "android" and run.get("display_title") in PLANS:
                if not verify_android_jobs(api, run, allow_duplicate=True):
                    continue
            else:
                require(run.get("conclusion") == "success", f"Latest {target} main build did not succeed.")
            runs[target] = run
            break
        else:
            raise Pending(f"Waiting for the trusted {target} main build.")
    return runs


def run_identity(runs):
    return {target: (run["id"], run.get("run_attempt", 1)) for target, run in runs.items()}


def download_artifact(api, artifact, target):
    # EOF can arrive without an HTTP exception. Both the API archive length and
    # SHA256 are mandatory; allow one fresh download for transient truncation.
    for attempt in range(2):
        try:
            data = api.download(f"actions/artifacts/{artifact['id']}/zip")
            require(len(data) == artifact["size_in_bytes"]
                    and sha256(data) == artifact["digest"][7:],
                    f"{target}: downloaded artifact length or digest mismatch.")
            return data
        except ReleaseError:
            if attempt:
                raise


def unpack_artifact(data):
    """Read a tiny flat allowlist in memory, never extracting paths onto disk."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            require(len(entries) == 3, "Artifact must contain exactly three flat files.")
            names = [entry.filename for entry in entries]
            require(len(set(names)) == len(names), "Artifact contains duplicate file names.")
            total = 0
            result = {}
            for entry in entries:
                require(SAFE_NAME.fullmatch(entry.filename), "Artifact contains a non-flat or unsafe path.")
                require(not entry.is_dir() and not entry.flag_bits & 1
                        and not stat.S_ISLNK(entry.external_attr >> 16)
                        and entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                        "Artifact contains an unsupported ZIP entry.")
                total += entry.file_size
                require(entry.file_size <= MAX_ARCHIVE and total <= MAX_ARCHIVE,
                        "Expanded artifact exceeds the size limit.")
                with archive.open(entry) as source:
                    payload = source.read(min(entry.file_size, MAX_ARCHIVE) + 1)
                require(len(payload) == entry.file_size, "Artifact ZIP entry has an invalid size.")
                result[entry.filename] = payload
            return result
    except (zipfile.BadZipFile, RuntimeError, OSError, EOFError, NotImplementedError, zlib.error):
        raise ReleaseError("Invalid or corrupt artifact ZIP.") from None


def validate_payload(target, files, commit):
    info_data = files.get("BUILD_INFO.json", b"")
    info = parse_json(info_data, target)
    require(info.get("commit") == commit, f"{target}: BUILD_INFO commit mismatch.")
    version = info.get("version")
    require(isinstance(version, str) and SAFE_NAME.fullmatch(version), f"{target}: invalid version.")
    if target in PACKAGES:
        require(info.get("target") == target and info.get("package") == PACKAGES[target],
                f"{target}: wrong Android target or package.")
        require(type(info.get("versionCode")) is int and info["versionCode"] > 0,
                f"{target}: invalid Android version code.")
        require(isinstance(info.get("abis"), list)
                and all(isinstance(abi, str) for abi in info["abis"])
                and sorted(info["abis"]) == sorted(ABIS[target]), f"{target}: wrong Android ABIs.")
        require(isinstance(info.get("certificateSha256"), str)
                and HASH.fullmatch(info["certificateSha256"]), f"{target}: missing release certificate hash.")
        filename = info.get("filename")
        expected = (f"jingkan-android-{target}-v{version}-code{info['versionCode']}-"
                    f"{'_'.join(ABIS[target])}.apk")
        require(filename == expected, f"{target}: unexpected APK filename.")
        checksum_name = filename + ".sha256"
    else:
        require(info.get("platform") == "iOS Simulator" and info.get("configuration") == "Release"
                and info.get("codeSigningAllowed") is False
                and info.get("bundleIdentifier") == "com.jingkan.iptv",
                "ios: product must be the unsigned mobile iOS Simulator build.")
        require(isinstance(info.get("buildNumber"), str) and info["buildNumber"].isdigit(),
                "ios: invalid build number.")
        require(isinstance(info.get("architectures"), list) and info["architectures"]
                and all(a in ("arm64", "x86_64") for a in info["architectures"])
                and len(set(info["architectures"])) == len(info["architectures"]),
                "ios: invalid simulator architectures.")
        filename = info.get("artifact")
        require(filename == f"jingkan-ios-simulator-v{version}.app.zip", "ios: unexpected app archive name.")
        checksum_name = "SHA256SUMS"
    require(SAFE_NAME.fullmatch(filename), f"{target}: unsafe product filename.")
    require(set(files) == {filename, checksum_name, "BUILD_INFO.json"},
            f"{target}: unexpected artifact contents.")
    digest = info.get("sha256")
    require(isinstance(digest, str) and HASH.fullmatch(digest), f"{target}: invalid SHA256 metadata.")
    require(files[checksum_name] == f"{digest}  {filename}\n".encode(),
            f"{target}: checksum sidecar mismatch.")
    require(sha256(files[filename]) == digest, f"{target}: product checksum mismatch.")
    info_name = f"{'android-' if target in PACKAGES else ''}{target}-BUILD_INFO.json"
    if target == "ios":
        info_name = "ios-simulator-BUILD_INFO.json"
    return info, {filename: files[filename], info_name: info_data}


@dataclass
class Bundle:
    commit: str
    repository_id: int
    runs: dict
    infos: dict
    assets: dict
    manifest: dict


def collect_bundle(api, commit, repository_id, runs, release_repository=None):
    assets, infos, provenance = {}, {}, {}
    scope = runs["android"].get("scope", "all")
    selected = tuple(PACKAGES) if scope == "all" else (scope,)
    builds = [("android", selected)]
    if "ios" in runs:
        builds.append(("ios", ("ios",)))
    for platform, targets in builds:
        run = runs[platform]
        artifacts = api.pages(f"actions/runs/{run['id']}/artifacts", "artifacts")
        for target in targets:
            name = (f"jingkan-android-{target}-{commit}" if platform == "android"
                    else f"jingkan-ios-simulator-{commit}")
            matches = [a for a in artifacts if a.get("name") == name]
            if not matches:
                raise RebuildRequired(f"{target}: missing build artifact.")
            require(len(matches) == 1, f"{target}: ambiguous build artifact.")
            artifact = api.request(f"actions/artifacts/{matches[0]['id']}", allow_404=True)
            if artifact is None or artifact.get("expired") is True:
                raise RebuildRequired(f"{target}: build artifact expired or was deleted.")
            identity = artifact.get("workflow_run") or {}
            require(artifact.get("id") == matches[0]["id"] and artifact.get("name") == name
                    and artifact.get("expired") is False
                    and identity.get("id") == run["id"]
                    and identity.get("repository_id") == repository_id
                    and identity.get("head_repository_id") == repository_id
                    and identity.get("head_branch") == "main" and identity.get("head_sha") == commit,
                    f"{target}: expired artifact or producer identity mismatch.")
            digest = artifact.get("digest", "")
            require(re.fullmatch(r"sha256:[0-9a-f]{64}", digest), f"{target}: missing artifact digest.")
            require(type(artifact.get("size_in_bytes")) is int
                    and 0 < artifact["size_in_bytes"] <= MAX_ARCHIVE, f"{target}: invalid artifact size.")
            archive = download_artifact(api, artifact, target)
            infos[target], product_assets = validate_payload(target, unpack_artifact(archive), commit)
            require(not assets.keys() & product_assets.keys(), "Release asset filename collision.")
            assets.update(product_assets)
            provenance[target] = {"id": artifact["id"], "name": name, "digest": digest,
                                  "runId": run["id"], "runAttempt": run.get("run_attempt", 1)}
    require(scope != "all" or infos["phone"]["certificateSha256"] == infos["tv"]["certificateSha256"],
            "Phone and TV APKs have different signing certificates.")
    manifest = {
        "schemaVersion": 1, "commit": commit, "repositoryId": repository_id,
        "runs": {k: {"id": v["id"], "attempt": v.get("run_attempt", 1),
                     "workflowId": v["workflow_id"]} for k, v in runs.items()},
        "artifacts": provenance,
        "versions": {k: {field: info[field] for field in
                          (("version", "versionCode", "package") if k in PACKAGES
                           else ("version", "buildNumber", "bundleIdentifier"))}
                     for k, info in infos.items()},
        "assets": {name: {"sha256": sha256(data), "size": len(data)}
                   for name, data in sorted(assets.items())},
    }
    if release_repository:
        targets = {}
        for target in selected:
            info = infos[target]
            minimum = info.get("minSdkVersion")
            # These original main APKs were independently inspected with aapt.
            if minimum is None and commit == "d5b851a2f411d1948dea3691ddd8d4818f0bc365":
                minimum = 24
            require(type(minimum) is int and minimum > 0,
                    f"{target}: verified minimum Android SDK is missing.")
            targets[target] = {
                "package": info["package"], "version": info["version"],
                "versionCode": info["versionCode"], "minSdkVersion": minimum,
                "abis": info["abis"], "sha256": info["sha256"],
                "sizeBytes": len(assets[info["filename"]]),
                "apkUrl": (f"https://github.com/{release_repository}/releases/download/"
                           f"{build_tag(commit, scope)}/{urllib.parse.quote(info['filename'], safe='')}"),
            }
        completed = [run.get("updated_at", "") for run in runs.values()]
        require(all(re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", date)
                    for date in completed), "Build completion timestamps are missing.")
        assets["update-manifest.json"] = json_bytes({
            "schemaVersion": 1, "publishedAt": max(completed),
            "releaseNotes": "此版本已通过发布校验。下载完成后，请按系统提示确认安装。",
            "targets": targets,
        })
        manifest["releaseRepository"] = release_repository
        manifest["assets"]["update-manifest.json"] = {
            "sha256": sha256(assets["update-manifest.json"]),
            "size": len(assets["update-manifest.json"]),
        }
    assets["RELEASE_INFO.json"] = json_bytes(manifest)
    assets["SHA256SUMS"] = "".join(
        f"{sha256(data)}  {name}\n" for name, data in sorted(assets.items())
    ).encode()
    return Bundle(commit, repository_id, runs, infos, assets, manifest)


def verify_tag(api, tag, commit, required=False):
    reference = api.request(f"git/ref/tags/{tag}", allow_404=True)
    if reference is None:
        require(not required, "Published release tag is missing.")
        return
    obj = reference.get("object", {})
    for _ in range(5):
        if obj.get("type") == "commit":
            require(obj.get("sha") == commit, "Existing release tag points to another commit.")
            return
        require(obj.get("type") == "tag" and SHA.fullmatch(obj.get("sha", "")), "Invalid release tag.")
        obj = api.request(f"git/tags/{obj['sha']}").get("object", {})
    raise ReleaseError("Release tag exceeded the dereference limit.")


def find_release(api, tag):
    release = api.request(f"releases/tags/{tag}", allow_404=True)
    if release is not None:
        return release
    # Some release/tag API responses omit drafts. Listing includes owned drafts.
    matches = [r for r in api.pages("releases") if r.get("tag_name") == tag]
    require(len(matches) <= 1, "Multiple releases use the requested build tag.")
    return matches[0] if matches else None


def verify_asset(api, asset, name, payload):
    require(asset.get("name") == name and asset.get("state") == "uploaded"
            and asset.get("size") == len(payload), f"Release asset mismatch: {name}.")
    digest = asset.get("digest")
    if digest:
        require(digest == "sha256:" + sha256(payload), f"Release asset digest mismatch: {name}.")
    else:
        data = api.download(f"releases/assets/{asset['id']}")
        require(sha256(data) == sha256(payload), f"Release asset checksum mismatch: {name}.")


def listed_assets(api, release_id):
    result = {}
    for asset in api.pages(f"releases/{release_id}/assets"):
        name = asset.get("name")
        require(isinstance(name, str) and name not in result, "Duplicate or invalid release asset name.")
        result[name] = asset
    return result


def verify_all_assets(api, release_id, expected):
    actual = listed_assets(api, release_id)
    require(set(actual) == set(expected), "Release assets are incomplete or contain unexpected files.")
    for name, payload in expected.items():
        verify_asset(api, actual[name], name, payload)


def is_repairable_starter(asset, expected_size):
    return (asset.get("state") == "starter" and type(asset.get("size")) is int
            and asset["size"] in (0, expected_size) and asset.get("digest") in (None, ""))


def inspect_draft_assets(api, release_id, expected):
    actual = listed_assets(api, release_id)
    require(set(actual) <= set(expected), "Existing draft contains unexpected assets.")
    starters = {}
    # GitHub can retain the request's Content-Length on a failed starter. Only
    # zero or this exact expected length is eligible, and no digest may exist.
    # Check every other asset before deleting even one failed upload.
    for name, asset in actual.items():
        if is_repairable_starter(asset, len(expected[name])):
            require(type(asset.get("id")) is int and asset["id"] > 0,
                    "Starter asset has an invalid identity.")
            starters[name] = asset
        else:
            verify_asset(api, asset, name, expected[name])
    return actual, starters


def repair_draft_starters(api, release, expected, dry_run=False):
    require(release.get("draft") is True, "Only an unpublished draft can have failed uploads removed.")
    actual, starters = inspect_draft_assets(api, release["id"], expected)
    if dry_run or not starters:
        return actual, len(starters)
    for name, original in starters.items():
        # Re-list membership and check the exact ID. A replaced or completed upload
        # must never be deleted using an earlier snapshot's classification.
        fresh, candidates = inspect_draft_assets(api, release["id"], expected)
        if name not in candidates:
            continue
        current = fresh[name]
        require(current["id"] == original["id"], "Starter asset changed during validation.")
        current = api.request(f"releases/assets/{original['id']}")
        require(current.get("id") == original["id"] and current.get("name") == name
                and current.get("size") == original.get("size")
                and is_repairable_starter(current, len(expected[name])),
                "Starter asset changed during validation.")
        draft = api.request(f"releases/{release['id']}")
        require(draft.get("id") == release["id"] and draft.get("draft") is True
                and draft.get("tag_name") == release.get("tag_name")
                and draft.get("target_commitish") == release.get("target_commitish"),
                "Release changed; no failed upload was removed.")
        print(f"Removing failed starter upload {name} from draft {release['id']}", flush=True)
        api.request(f"releases/assets/{original['id']}", "DELETE")
    actual, remaining = inspect_draft_assets(api, release["id"], expected)
    require(not remaining, "Starter uploads remain; retry the draft after validation.")
    return actual, len(starters)


def release_text(api, source_api, bundle, tag):
    run_url = f"https://github.com/{source_api.repository}/actions/runs/"
    download_url = f"https://github.com/{api.repository}/releases/download/{tag}/"
    scope = bundle_scope(bundle)
    if scope != "all":
        update = parse_json(bundle.assets["update-manifest.json"], "Android update manifest")
        labels = {"phone": "手机", "tv": "电视"}
        links = []
        for target, label in labels.items():
            row = update["targets"][target]
            status = "本次更新" if target == scope else "沿用已发布版本"
            links.append(f"- {label} v{row['version']}（{status}）[下载 APK]({row['apkUrl']})")
        return {
            "name": f"静看 · {labels[scope]} v{bundle.infos[scope]['version']}（{bundle.commit[:12]}）",
            "body": "\n".join(links) + f"\n\n[本次构建]({run_url}{bundle.runs['android']['id']})",
        }
    ios = bundle.infos.get("ios")
    ios_name, ios_body, ios_run = "", "", ""
    if ios:
        ios_name = f" / iOS 模拟器 v{ios['version']}"
        ios_body = (
            f"- iOS 模拟器：v{ios['version']}（构建 {ios['buildNumber']}），"
            f"[下载 iOS 模拟器包]({download_url}{urllib.parse.quote(ios['artifact'], safe='')})。"
            "仅用于 Mac 上的 iOS 模拟器，不能安装到 iPhone 或 iPad，也不是 IPA。\n"
        )
        ios_run = f" · [iOS 模拟器]({run_url}{bundle.runs['ios']['id']})"
    return {
        "name": (f"静看 · 手机 v{bundle.infos['phone']['version']} / 电视 v{bundle.infos['tv']['version']}"
                 f"{ios_name}（{bundle.commit[:12]}）"),
        "body": (
            f"来自 main 分支已验证的提交 `{bundle.commit}`。\n\n"
            f"- Android 手机：v{bundle.infos['phone']['version']}"
            f"（内部版本 {bundle.infos['phone']['versionCode']}），"
            f"[下载手机版 APK]({download_url}{urllib.parse.quote(bundle.infos['phone']['filename'], safe='')})。\n"
            f"- Android TV：v{bundle.infos['tv']['version']}"
            f"（内部版本 {bundle.infos['tv']['versionCode']}），"
            f"[下载电视版 APK]({download_url}{urllib.parse.quote(bundle.infos['tv']['filename'], safe='')})。\n"
            f"{ios_body}\n"
            f"原始构建：[Android 手机及电视]({run_url}{bundle.runs['android']['id']}){ios_run}。\n\n"
            "构建来源和附件校验和记录在 `RELEASE_INFO.json` 与 `SHA256SUMS` 中。"
        ),
    }


def publish(api, bundle, dry_run=False, source_api=None):
    source_api = source_api or api
    tag = build_tag(bundle.commit, bundle_scope(bundle))
    release = find_release(api, tag)
    target_commit = bundle.commit
    if api.repository != source_api.repository:
        destination = api.request("")
        require(destination.get("private") is False and destination.get("id") != bundle.repository_id,
                "Download repository must be public and separate from the source repository.")
        # Public tags point only to the download repository's own README history.
        # The private source commit is recorded in metadata, never pushed here.
        destination_head = api.request("branches/" + destination["default_branch"])["commit"]["sha"]
        target_commit = release.get("target_commitish") if release else destination_head
        require(isinstance(target_commit, str) and SHA.fullmatch(target_commit), "Invalid public tag target.")
        ancestry = api.request(f"compare/{target_commit}...{destination_head}")
        require(ancestry.get("status") in ("identical", "ahead")
                and ancestry.get("merge_base_commit", {}).get("sha") == target_commit,
                "Public tag must refer to the download repository's own history.")
    verify_tag(api, tag, target_commit)
    if release is not None:
        require(release.get("tag_name") == tag, "Unexpected existing release identity.")
        if not release.get("draft"):
            verify_tag(api, tag, target_commit, required=True)
            verify_all_assets(api, release["id"], bundle.assets)
            return "Existing published release verified; no changes."
        require(release.get("target_commitish") == target_commit,
                "Existing draft targets a different commit.")

    current_main = verify_main(source_api, bundle.commit)
    fresh_runs = select_runs(source_api, bundle.commit, bundle.repository_id,
                             include_ios="ios" in bundle.runs,
                             release_run_id=bundle.runs["android"].get("release_run_id"), scope=bundle_scope(bundle))
    require(run_identity(fresh_runs) == run_identity(bundle.runs),
            "Build runs changed during validation; retry after they complete.")
    if dry_run:
        if release is not None:
            _, repairable = repair_draft_starters(api, release, bundle.assets, dry_run=True)
            if repairable:
                return (f"Dry run: all required products verified; {repairable} failed starter upload(s) "
                        "can be repaired on retry; no release changes.")
        return "Dry run: all required products verified; no release changes."
    if release is None:
        release = api.request("releases", "POST", {
            "tag_name": tag, "target_commitish": target_commit, "draft": True,
            "prerelease": False, "make_latest": "false",
            **release_text(api, source_api, bundle, tag),
        })
        require(release.get("draft") is True and release.get("tag_name") == tag
                and release.get("target_commitish") == target_commit,
                "GitHub returned an unexpected draft release.")
    actual, _ = repair_draft_starters(api, release, bundle.assets)
    upload_names = sorted(bundle.assets)
    if bundle_scope(bundle) != "all" or any(name.endswith(".jkd") for name in upload_names):
        # Save the selected base before any other assets, while the release is a draft.
        upload_names.remove("update-manifest.json")
        upload_names.insert(0, "update-manifest.json")
    for name in upload_names:
        payload = bundle.assets[name]
        if name not in actual:
            print(f"Uploading {name} ({len(payload)} bytes)", flush=True)
            uploaded = api.upload(release["id"], name, payload)
            verify_asset(api, uploaded, name, payload)
    verify_all_assets(api, release["id"], bundle.assets)
    verify_tag(api, tag, target_commit)
    # Revalidate the draft and its producer before making it public.
    fresh = api.request(f"releases/{release['id']}")
    require(fresh.get("draft") is True and fresh.get("tag_name") == tag
            and fresh.get("target_commitish") == target_commit,
            "Release changed during upload; no publication attempted.")
    current_main = verify_main(source_api, bundle.commit)
    fresh_runs = select_runs(source_api, bundle.commit, bundle.repository_id,
                             include_ios="ios" in bundle.runs,
                             release_run_id=bundle.runs["android"].get("release_run_id"), scope=bundle_scope(bundle))
    require(run_identity(fresh_runs) == run_identity(bundle.runs),
            "Build runs changed during upload; draft retained for review.")
    promote = current_main == bundle.commit
    if bundle_scope(bundle) != "all":
        # Two independent builds can finish out of order. Compare each platform
        # against Latest, including the row pinned in a retried draft.
        latest = api.request("releases/latest")
        live = published_update(api, latest)
        update = parse_json(bundle.assets["update-manifest.json"], "Android update manifest")
        promote = all(update["targets"][key]["versionCode"] >= live["targets"][key]["versionCode"]
                      for key in PACKAGES)
        if bundle.runs["android"].get("release_run_id"):
            require(promote, "A newer Android version is already live. Refusing to replace it.")
    elif not promote and bundle.runs["android"].get("release_run_id"):
        # Ordinary pushes can advance main while a release is compiling.
        # Only advance Latest along source history, never across divergent builds.
        previous = api.request("releases/latest", allow_404=True)
        if previous is None:
            promote = True
        else:
            match = BUILD_TAG.fullmatch(previous.get("tag_name", ""))
            if match and match[2]:
                live = published_update(api, previous)
                promote = all(bundle.infos[key]["versionCode"] >= live["targets"][key]["versionCode"]
                              for key in PACKAGES)
            elif match:
                comparison = source_api.request(f"compare/{match[1]}...{bundle.commit}")
                promote = (comparison.get("status") in ("ahead", "identical") and
                           comparison.get("merge_base_commit", {}).get("sha") == match[1])
    result = api.request(f"releases/{release['id']}", "PATCH", {
        "draft": False, "target_commitish": target_commit,
        "make_latest": "true" if promote else "false",
        **release_text(api, source_api, bundle, tag),
    })
    require(result.get("draft") is False and result.get("tag_name") == tag,
            "GitHub did not confirm release publication.")
    verify_tag(api, tag, target_commit, required=True)
    verify_all_assets(api, release["id"], bundle.assets)
    suffix = " and iOS Simulator app" if "ios" in bundle.runs else ""
    return f"Published verified phone APK, TV APK{suffix}."


def update_manifest_asset(api, assets):
    asset = assets.get("update-manifest.json")
    if not asset or asset.get("state") != "uploaded":
        return None
    data = api.download(f"releases/assets/{asset['id']}")
    verify_asset(api, asset, "update-manifest.json", data)
    return parse_json(data, "Android update manifest")


def published_update(api, release):
    require(release and not release.get("draft") and not release.get("prerelease")
            and BUILD_TAG.fullmatch(release.get("tag_name", "")), "Expected a published Android release.")
    update = update_manifest_asset(api, listed_assets(api, release["id"]))
    require(update and update.get("schemaVersion") == 1 and isinstance(update.get("targets"), dict)
            and all(isinstance(update["targets"].get(t), dict)
                    and update["targets"][t].get("package") == PACKAGES[t]
                    and type(update["targets"][t].get("versionCode")) is int for t in PACKAGES),
            "Published Android update manifest is incomplete.")
    return update


def inherit_other_target(api, bundle):
    scope = bundle_scope(bundle)
    other = "tv" if scope == "phone" else "phone"
    current = find_release(api, build_tag(bundle.commit, scope))
    # Pin the carried link on retry, even after another release goes live.
    saved = update_manifest_asset(api, listed_assets(api, current["id"])) if current else None
    prior = saved or published_update(api, api.request("releases/latest"))
    row = prior["targets"][other]
    prefix = f"https://github.com/{api.repository}/releases/download/"
    url = row.get("apkUrl", "")
    require(isinstance(url, str) and url.startswith(prefix), "Unexpected APK download repository.")
    tag, _, filename = url[len(prefix):].partition("/")
    match = BUILD_TAG.fullmatch(tag)
    require(match and match[2] in (None, other) and SAFE_NAME.fullmatch(filename)
            and filename.endswith(".apk"), "Invalid retained APK location.")
    origin = find_release(api, tag)
    require(origin and origin.get("tag_name") == tag and not origin.get("draft")
            and not origin.get("prerelease"), "Retained APK release is unavailable.")
    assets = listed_assets(api, origin["id"])
    original = update_manifest_asset(api, assets)
    require(original and original.get("targets", {}).get(other) == row, "Retained update metadata changed.")
    name = f"android-{other}-BUILD_INFO.json"
    metadata = assets.get(name)
    require(metadata and metadata.get("size", 0) <= MAX_METADATA, "Missing retained build metadata.")
    data = api.download(f"releases/assets/{metadata['id']}")
    verify_asset(api, metadata, name, data)
    info = parse_json(data, name)
    apk = assets.get(filename)
    require(apk and type(apk.get("size")) is int and 0 < apk["size"] <= MAX_ARCHIVE
            and apk.get("state") == "uploaded" and apk["size"] == row.get("sizeBytes"),
            "Retained APK is missing or incomplete.")
    digest = apk.get("digest")
    if not digest:
        digest = "sha256:" + sha256(api.download(f"releases/assets/{apk['id']}"))
    require(info.get("commit") == match[1] and info.get("target") == other
            and info.get("filename") == filename and info.get("package") == PACKAGES[other]
            and info.get("certificateSha256") == bundle.infos[scope]["certificateSha256"]
            and all(info.get(k) == row.get(k) for k in ("package", "version", "versionCode", "sha256", "abis"))
            and digest == "sha256:" + row["sha256"], "Retained Android APK verification failed.")
    update = parse_json(bundle.assets["update-manifest.json"], "Android update manifest")
    update["targets"][other] = row
    bundle.manifest["retained"] = {other: {"tag": tag, "sha256": row["sha256"]}}
    refresh_assets(bundle, {"update-manifest.json": json_bytes(update)})


def add_apk_deltas(api, bundle):
    from apk_delta import make_delta

    update = parse_json(bundle.assets["update-manifest.json"], "Android update manifest")
    tag = build_tag(bundle.commit, bundle_scope(bundle))
    current = find_release(api, tag)
    current_assets = listed_assets(api, current["id"]) if current else {}
    existing = update_manifest_asset(api, current_assets)
    if existing is None and any(name != "update-manifest.json" for name in current_assets):
        # Preserve drafts started before this publisher supported deltas.
        return
    if existing is not None:
        # Retrying an upload must use the originally selected base, even after newer publications.
        base_tag = existing.get("deltaBaseTag")
        if base_tag is None:
            return
        require(isinstance(base_tag, str) and BUILD_TAG.fullmatch(base_tag),
                "Invalid archived patch base tag.")
        previous = find_release(api, base_tag)
        require(previous and not previous.get("draft"), "Archived patch base release is unavailable.")
    else:
        candidates = [row for row in api.pages("releases")
                      if not row.get("draft") and not row.get("prerelease")
                      and BUILD_TAG.fullmatch(row.get("tag_name") or "")
                      and row["tag_name"] != tag
                      and isinstance(row.get("published_at"), str)
                      and row["published_at"] < update["publishedAt"]]
        if not candidates:
            return
        previous = max(candidates, key=lambda row: (row["published_at"], row["id"]))
        base_tag = previous["tag_name"]

    try:
        prior_assets = listed_assets(api, previous["id"])
        prior = update_manifest_asset(api, prior_assets)
    except ReleaseError:
        if existing is not None:
            raise
        print("Previous release metadata unavailable; publishing full APKs.")
        return
    if not prior or prior.get("schemaVersion") != 1 or not isinstance(prior.get("targets"), dict):
        return

    patches = {}
    for target, row in update["targets"].items():
        if target not in bundle.infos or (existing is not None and "delta" not in existing.get("targets", {}).get(target, {})):
            continue
        base = prior["targets"].get(target)
        if not isinstance(base, dict) or base.get("package") != row["package"]:
            continue
        version, digest, size = base.get("versionCode"), base.get("sha256"), base.get("sizeBytes")
        if (type(version) is not int or not 0 < version < row["versionCode"]
                or not isinstance(digest, str) or not HASH.fullmatch(digest)
                or type(size) is not int or not 0 < size <= MAX_ARCHIVE):
            continue
        prefix = f"https://github.com/{api.repository}/releases/download/{base_tag}/"
        url = base.get("apkUrl")
        source_assets = prior_assets
        if not isinstance(url, str):
            continue
        if not url.startswith(prefix):
            # A single-target release can reference an earlier APK.
            root = f"https://github.com/{api.repository}/releases/download/"
            origin_tag = url[len(root):].partition("/")[0]
            if not url.startswith(root) or not BUILD_TAG.fullmatch(origin_tag):
                continue
            origin = find_release(api, origin_tag)
            if not origin or origin.get("draft") or origin.get("prerelease"):
                continue
            source_assets = listed_assets(api, origin["id"])
            prefix = root + origin_tag + "/"
        name = urllib.parse.unquote(url[len(prefix):])
        asset = source_assets.get(name)
        if not SAFE_NAME.fullmatch(name) or not name.endswith(".apk") or not asset or asset.get("size") != size:
            continue
        try:
            base_apk = api.download(f"releases/assets/{asset['id']}")
        except ReleaseError:
            if existing is not None:
                raise
            print(f"{target}: previous APK unavailable; publishing the full APK.")
            continue
        if len(base_apk) != size or sha256(base_apk) != digest:
            continue

        target_name = bundle.infos[target]["filename"]
        patch_name = target_name.removesuffix(".apk") + ".jkd"
        try:
            patch = make_delta(base_apk, bundle.assets[target_name])
        except (zipfile.BadZipFile, struct.error, ValueError):
            continue
        if len(patch) * 5 > row["sizeBytes"] * 4:
            continue
        patches[patch_name] = patch
        row["delta"] = {
            "baseVersionCode": version, "baseSha256": digest,
            "sizeBytes": len(patch), "sha256": sha256(patch),
            "url": row["apkUrl"].removesuffix(".apk") + ".jkd",
        }
    if patches:
        update["deltaBaseTag"] = base_tag
    if existing is not None:
        require(update == existing, "Rebuilt patch manifest differs from the existing release.")
    if not patches:
        return
    patches["update-manifest.json"] = json_bytes(update)
    refresh_assets(bundle, patches)


def refresh_assets(bundle, patches):
    bundle.assets.update(patches)
    bundle.manifest["assets"].update({
        name: {"sha256": sha256(data), "size": len(data)} for name, data in patches.items()
    })
    bundle.assets["RELEASE_INFO.json"] = json_bytes(bundle.manifest)
    bundle.assets["SHA256SUMS"] = "".join(
        f"{sha256(data)}  {name}\n" for name, data in sorted(bundle.assets.items()) if name != "SHA256SUMS"
    ).encode()


def run(api, commit, dry_run=False, release_api=None, *, include_ios=False, release_run_id=None, scope="all"):
    require(isinstance(commit, str) and SHA.fullmatch(commit), "--commit requires a full lowercase 40-character SHA.")
    if release_api:
        require(release_api.repository.casefold() != api.repository.casefold(),
                "Explicit download repository must be separate from the source repository.")
    repository_id = api.request("")["id"]
    verify_main(api, commit)
    runs = select_runs(api, commit, repository_id, include_ios=include_ios, release_run_id=release_run_id, scope=scope)
    scope = runs["android"].get("scope", "all")
    require(scope == "all" or (release_api and not include_ios), "Single APK requires the Android download repository.")
    bundle = collect_bundle(api, commit, repository_id, runs,
                            release_api.repository if release_api else None)
    if scope != "all":
        inherit_other_target(release_api, bundle)
    if release_api and release_api.repository == "suijiafeng/jingkan-releases":
        add_apk_deltas(release_api, bundle)
    return publish(release_api or api, bundle, dry_run, source_api=api)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--target", choices=("phone", "tv", "all"), default="all")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--check-main", action="store_true", help="Only verify main ancestry before building")
    parser.add_argument("--include-ios", action="store_true", help="Verify or retry legacy combined releases")
    args = parser.parse_args()
    try:
        api = GitHub(os.environ.get("GITHUB_REPOSITORY", ""),
                     os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN", ""))
        if args.check_main:
            verify_main(api, args.commit)
            return 0
        destination = os.environ.get("RELEASE_REPOSITORY")
        release_api = GitHub(destination, os.environ.get("RELEASE_TOKEN", "")) if destination else None
        print(run(api, args.commit, args.dry_run, release_api, include_ios=args.include_ios,
                  release_run_id=os.environ.get("RELEASE_RUN_ID"), scope=args.target))
    except Pending as error:
        report_failure(args.commit, args.target, pending=True)
        print(f"Release not ready: {error}", file=sys.stderr)
        return 1
    except ReleaseError as error:
        report_failure(args.commit, args.target, rebuild=isinstance(error, RebuildRequired),
                       preflight=args.check_main)
        print(f"Release failed: {error}", file=sys.stderr)
        return 1
    except Exception:
        # Do not print urllib request objects, signed URLs, tokens or raw responses.
        report_failure(args.commit, args.target, preflight=args.check_main)
        print("Release failed unexpectedly; no error details containing credentials were printed.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
