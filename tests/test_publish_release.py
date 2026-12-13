"""Release boundary tests: entirely fake API and bytes, never GitHub writes."""

import copy
import gzip
import random
import struct
import importlib.util
import io
import json
import os
import tempfile
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import urllib.error
import zipfile


SPEC = importlib.util.spec_from_file_location(
    "publish_release", Path(__file__).parents[1] / "scripts" / "publish-release.py"
)
sys.path.insert(0, str(Path(SPEC.origin).parent))
release = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = release
SPEC.loader.exec_module(release)
COMMIT = "a" * 40
NEW_MAIN = "b" * 40


def archive(files):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as output:
        for name, data in files.items():
            output.writestr(name, data)
    return stream.getvalue()


def payload(target):
    data = ("fake-test-product-" + target).encode()
    info = {"commit": COMMIT, "version": "1.2.3", "sha256": release.sha256(data)}
    if target == "ios":
        filename = "jingkan-ios-simulator-v1.2.3.app.zip"
        info.update(platform="iOS Simulator", configuration="Release", codeSigningAllowed=False,
                    bundleIdentifier="com.jingkan.iptv", buildNumber="8", architectures=["arm64"],
                    artifact=filename)
        checksum_name = "SHA256SUMS"
    else:
        filename = f"jingkan-android-{target}-v1.2.3-code8-{'_'.join(release.ABIS[target])}.apk"
        info.update(target=target, package=release.PACKAGES[target], versionCode=8,
                    minSdkVersion=24, abis=sorted(release.ABIS[target]),
                    certificateSha256="c" * 64, filename=filename)
        checksum_name = filename + ".sha256"
    files = {"BUILD_INFO.json": release.json_bytes(info), filename: data,
             checksum_name: f"{info['sha256']}  {filename}\n".encode()}
    return info, files


class FakeGitHub:
    def __init__(self):
        self.repository = "test-owner/test-repository"
        self.writes = []
        self.uploads = []
        self.main = NEW_MAIN
        self.compare_status = "ahead"
        self.tag = None
        self.existing_release = None
        self.assets = {}
        self.asset_bytes = {}
        self.builds = {}
        self.artifacts = {}
        self.archives = {}
        for platform, run_id in (("android", 10), ("ios", 20)):
            self.builds[platform] = {
                "id": run_id, "run_number": 1, "run_attempt": 1,
                "head_sha": COMMIT, "head_branch": "main", "event": "push",
                "repository": {"id": 7}, "head_repository": {"id": 7},
                "workflow_id": run_id + 1, "path": release.WORKFLOWS[platform] + "@main",
                "status": "completed", "conclusion": "success",
                "updated_at": f"2026-11-22T01:{run_id:02d}:00Z",
            }
        for artifact_id, target in enumerate(("phone", "tv", "ios"), 100):
            platform = "ios" if target == "ios" else "android"
            _, files = payload(target)
            data = archive(files)
            name = (f"jingkan-ios-simulator-{COMMIT}" if target == "ios"
                    else f"jingkan-android-{target}-{COMMIT}")
            self.artifacts[artifact_id] = {
                "id": artifact_id, "name": name, "expired": False,
                "digest": "sha256:" + release.sha256(data), "size_in_bytes": len(data),
                "workflow_run": {"id": self.builds[platform]["id"], "repository_id": 7,
                                 "head_repository_id": 7, "head_branch": "main", "head_sha": COMMIT},
            }
            self.archives[artifact_id] = data

    def request(self, path, method="GET", payload=None, allow_404=False):
        if method != "GET":
            self.writes.append((path, method, copy.deepcopy(payload)))
            if method == "POST" and path == "releases":
                self.existing_release = {**payload, "id": 50}
            elif method == "PATCH" and path == "releases/50":
                self.existing_release.update(payload)
                self.tag = COMMIT
            elif method == "DELETE" and path.startswith("releases/assets/"):
                asset_id = int(path.rsplit("/", 1)[1])
                name = next(name for name, asset in self.assets.items() if asset["id"] == asset_id)
                self.assets.pop(name)
                self.asset_bytes.pop(asset_id, None)
                return None
            else:
                raise AssertionError("Unexpected fake mutation")
            return copy.deepcopy(self.existing_release)
        if path == "":
            return {"id": 7}
        if path == "branches/main":
            return {"commit": {"sha": self.main}}
        if path.startswith("compare/"):
            return {"status": self.compare_status, "base_commit": {"sha": COMMIT},
                    "merge_base_commit": {"sha": COMMIT}}
        if path.startswith("actions/workflows/"):
            platform = "android" if "android-build.yml" in path else "ios"
            run = self.builds[platform]
            return {"id": run["workflow_id"], "path": release.WORKFLOWS[platform]}
        if path.startswith("actions/runs/"):
            return copy.deepcopy(next(r for r in self.builds.values() if r["id"] == int(path.split("/")[2])))
        if path.startswith("actions/artifacts/"):
            return copy.deepcopy(self.artifacts[int(path.split("/")[2])])
        if path.startswith("git/ref/tags/"):
            return {"object": {"type": "commit", "sha": self.tag}} if self.tag else None
        if path.startswith("releases/tags/") or path == "releases/50":
            return copy.deepcopy(self.existing_release)
        if path.startswith("releases/assets/"):
            asset_id = int(path.rsplit("/", 1)[1])
            return copy.deepcopy(next(asset for asset in self.assets.values() if asset["id"] == asset_id))
        raise AssertionError("Unexpected fake GET: " + path)

    def pages(self, path, key=None):
        if "actions/workflows/" in path:
            platform = "android" if "android-build.yml" in path else "ios"
            return [copy.deepcopy(self.builds[platform])]
        if path.startswith("actions/runs/"):
            run_id = int(path.split("/")[2])
            return [copy.deepcopy(a) for a in self.artifacts.values() if a["workflow_run"]["id"] == run_id]
        if path == "releases":
            return [copy.deepcopy(self.existing_release)] if self.existing_release else []
        if path == "releases/50/assets":
            return copy.deepcopy(list(self.assets.values()))
        raise AssertionError("Unexpected fake list: " + path)

    def download(self, path):
        if path.startswith("actions/artifacts/"):
            return self.archives[int(path.split("/")[2])]
        return self.asset_bytes[int(path.split("/")[-1])]

    def upload(self, release_id, name, data):
        self.uploads.append(name)
        asset = {"id": 1000 + len(self.assets), "name": name, "state": "uploaded", "size": len(data),
                 "digest": "sha256:" + release.sha256(data)}
        self.assets[name] = asset
        self.asset_bytes[asset["id"]] = data
        return copy.deepcopy(asset)

    def bundle(self):
        return release.collect_bundle(self, COMMIT, 7, copy.deepcopy(self.builds))


class ReadOnlySource(FakeGitHub):
    """Model a source token that cannot mutate even if publisher routing regresses."""

    def __init__(self):
        super().__init__()
        self.calls = []
        self.source_commit = COMMIT

    def request(self, path, method="GET", payload=None, allow_404=False):
        self.calls.append((path, method))
        if method != "GET":
            raise AssertionError("Source repository must never receive a write")
        if path.startswith("compare/"):
            return {"status": "ahead", "base_commit": {"sha": self.source_commit},
                    "merge_base_commit": {"sha": self.source_commit}}
        return super().request(path, method, payload, allow_404)

    def upload(self, *_args):
        raise AssertionError("Source repository must never receive an upload")


class PublicDestination(FakeGitHub):
    """Download repository contains its own README history, not private source Git."""

    def __init__(self):
        super().__init__()
        self.repository = "test-owner/public-downloads"
        self.repository_id = 99
        self.private = False
        self.public_head = "e" * 40
        self.public_history = {self.public_head}
        self.calls = []

    def request(self, path, method="GET", payload=None, allow_404=False):
        self.calls.append((path, method))
        if path.startswith("actions/"):
            raise AssertionError("Destination repository must not supply source build artifacts")
        if method != "GET":
            result = super().request(path, method, payload, allow_404)
            if method == "PATCH":
                self.tag = payload["target_commitish"]
            return result
        if path == "":
            return {"id": self.repository_id, "private": self.private, "default_branch": "main"}
        if path == "branches/main":
            return {"commit": {"sha": self.public_head}}
        if path.startswith("compare/"):
            base, head = path.removeprefix("compare/").split("...")
            return {"status": "identical" if base == head else "ahead",
                    "base_commit": {"sha": base},
                    "merge_base_commit": {"sha": base if base in self.public_history else "0" * 40}}
        return super().request(path, method, payload, allow_404)


def rewrite_source(source, commit=COMMIT, remove_minimum=False):
    source.source_commit = commit
    for run in source.builds.values():
        run["head_sha"] = commit
    for artifact_id, artifact in source.artifacts.items():
        artifact["name"] = artifact["name"].replace(COMMIT, commit)
        artifact["workflow_run"]["head_sha"] = commit
        files = release.unpack_artifact(source.archives[artifact_id])
        info = json.loads(files["BUILD_INFO.json"])
        info["commit"] = commit
        if remove_minimum:
            info.pop("minSdkVersion", None)
        files["BUILD_INFO.json"] = release.json_bytes(info)
        data = archive(files)
        source.archives[artifact_id] = data
        artifact.update(digest="sha256:" + release.sha256(data), size_in_bytes=len(data))



def legacy_run(api, commit, dry_run=False, release_api=None):
    return release.run(api, commit, dry_run, release_api, include_ios=True)


class AndroidOnlyReleaseTests(unittest.TestCase):
    def test_android_publishes_without_any_ios_workflow_or_artifact(self):
        source = ReadOnlySource()
        del source.builds["ios"]
        del source.artifacts[102]
        del source.archives[102]
        destination = PublicDestination()
        self.assertIn("Published", release.run(source, COMMIT, release_api=destination))
        self.assertFalse(any("ios-build" in path for path, _ in source.calls))
        self.assertEqual(7, len(destination.uploads))
        body = destination.existing_release["body"]
        self.assertNotIn("iOS", body)
        manifest = json.loads(destination.asset_bytes[destination.assets["update-manifest.json"]["id"]])
        self.assertEqual({"phone", "tv"}, set(manifest["targets"]))
        self.assertEqual("2026-11-22T01:10:00Z", manifest["publishedAt"])

    def test_automatic_release_requires_matching_release_run(self):
        for title, trigger in (("Android / all", "10"), ("Android / release", "10")):
            with self.subTest(title=title, trigger=trigger):
                api = FakeGitHub()
                api.builds["android"]["display_title"] = title
                with self.assertRaisesRegex(release.ReleaseError, "Release trigger"):
                    release.run(api, COMMIT, release_run_id=trigger)
                self.assertFalse(api.writes)

    def active_build(self):
        api = FakeGitHub()
        api.builds["android"].update(display_title="Android / publish", status="in_progress", conclusion=None)
        api.jobs = [dict(name="Signed Android " + target, run_attempt=1, status="completed",
                         conclusion="success", completed_at="2026-11-22T01:09:00Z")
                    for target in ("phone", "tv")]
        pages = api.pages
        api.pages = lambda path, key=None: api.jobs if "/jobs?" in path else pages(path, key)
        return api

    def single_build(self, target):
        api = self.active_build()
        api.jobs = [job for job in api.jobs if job["name"].endswith(" " + target)]
        api.builds["android"]["display_title"] = "Android / build " + target
        dest = PublicDestination()
        old = FakeGitHub()
        original = release.collect_bundle(old, COMMIT, 7, {"android": old.builds["android"]}, dest.repository)
        for name, data in original.assets.items():
            old.upload(5, name, data)
        old_release = {"id": 5, "tag_name": "builds-" + COMMIT, "draft": False}
        request, pages = dest.request, dest.pages

        def get(path, *args, **kwargs):
            if path in ("releases/latest", "releases/tags/" + old_release["tag_name"]):
                return old_release
            return request(path, *args, **kwargs)

        dest.request = get
        dest.pages = lambda path, key=None: (list(old.assets.values()) if path == "releases/5/assets"
                                            else pages(path, key))
        dest.download = old.download
        return api, dest, old

    def test_single_publish_preserves_other_link_and_uploads_only_selected_apk(self):
        for target, other in (("phone", "tv"), ("tv", "phone")):
            with self.subTest(target=target):
                api, dest, old = self.single_build(target)
                self.assertIn("Published", release.run(api, COMMIT, release_api=dest, release_run_id="10"))
                tag = "builds-" + COMMIT + "-" + target
                self.assertEqual(dest.existing_release["tag_name"], tag)
                self.assertEqual("true", dest.writes[-1][2]["make_latest"])
                self.assertEqual([payload(target)[0]["filename"]], [n for n in dest.assets if n.endswith(".apk")])
                def rows(repo):
                    return json.loads(repo.asset_bytes[repo.assets["update-manifest.json"]["id"]])["targets"]
                self.assertEqual(rows(old)[other], rows(dest)[other])
                self.assertIn("/" + tag + "/", rows(dest)[target]["apkUrl"])
                self.assertIn(rows(old)[other]["apkUrl"], dest.existing_release["body"])
                api.builds["android"].update(status="completed", conclusion="failure")
                with self.assertRaises(release.Pending):
                    release.select_runs(api, COMMIT, 7, scope=other)
                self.assertEqual(target, release.select_runs(api, COMMIT, 7, scope=target)["android"]["scope"])

    def test_single_rejects_retained_apk_digest_mismatch(self):
        api, dest, old = self.single_build("tv")
        old.assets[payload("phone")[0]["filename"]]["digest"] = "sha256:" + "0" * 64
        with self.assertRaisesRegex(release.ReleaseError, "verification failed"):
            release.run(api, COMMIT, release_api=dest, release_run_id="10")
        self.assertFalse(dest.writes)

    def test_single_rejects_different_signing_certificate(self):
        api, dest, old = self.single_build("phone")
        asset = old.assets["android-tv-BUILD_INFO.json"]
        info = json.loads(old.asset_bytes[asset["id"]])
        info["certificateSha256"] = "d" * 64
        data = release.json_bytes(info)
        old.asset_bytes[asset["id"]] = data
        asset.update(size=len(data), digest="sha256:" + release.sha256(data))
        with self.assertRaisesRegex(release.ReleaseError, "verification failed"):
            release.run(api, COMMIT, release_api=dest, release_run_id="10")
        self.assertFalse(dest.writes)

    def test_older_dual_release_cannot_replace_newer_single(self):
        api, dest, old = self.single_build("phone")
        api = self.active_build()
        api.builds["android"]["display_title"] = "Android / build all"
        request = dest.request

        def get(path, *args, **kwargs):
            if path == "releases/latest":
                return {"id": 5, "tag_name": "builds-" + NEW_MAIN + "-phone"}
            if path == "releases/tags/builds-" + COMMIT:
                return None
            return request(path, *args, **kwargs)

        dest.request = get
        asset = old.assets["update-manifest.json"]
        update = json.loads(old.asset_bytes[asset["id"]])
        update["targets"]["phone"]["versionCode"] += 1
        data = release.json_bytes(update)
        old.asset_bytes[asset["id"]] = data
        asset.update(size=len(data), digest="sha256:" + release.sha256(data))
        release.run(api, COMMIT, release_api=dest, release_run_id="10")
        self.assertEqual("false", dest.writes[-1][2]["make_latest"])

    def test_single_rejects_rollback(self):
        api, dest, old = self.single_build("phone")
        asset = old.assets["update-manifest.json"]
        update = json.loads(old.asset_bytes[asset["id"]])
        update["targets"]["phone"]["versionCode"] += 1
        data = release.json_bytes(update)
        old.asset_bytes[asset["id"]] = data
        asset.update(size=len(data), digest="sha256:" + release.sha256(data))
        with self.assertRaisesRegex(release.ReleaseError, "newer Android version"):
            release.run(api, COMMIT, release_api=dest, release_run_id="10")
        self.assertFalse(any(method == "PATCH" for _, method, _ in dest.writes))

    def test_active_build_requires_both_successful_jobs(self):
        api = self.active_build()
        api.jobs.append(dict(api.jobs[1], run_attempt=2, conclusion="failure"))
        with self.assertRaisesRegex(release.ReleaseError, "Selected signed"):
            release.run(api, COMMIT, release_run_id="10")
        self.assertFalse(api.writes)

    def test_publish_retry_keeps_original_metadata(self):
        api = self.active_build()
        original = release.select_runs(api, COMMIT, 7, release_run_id="10")
        api.builds["android"].update(status="completed", conclusion="failure", run_attempt=2)
        retry = release.select_runs(api, COMMIT, 7)
        for field in ("id", "run_attempt", "updated_at"):
            self.assertEqual(original["android"][field], retry["android"][field])
        self.assertIn("Dry run", release.run(api, COMMIT, dry_run=True))

    def test_duplicate_without_matrix_is_not_a_build(self):
        api = self.active_build()
        api.jobs.clear()
        api.builds["android"].update(status="completed", conclusion="success")
        with self.assertRaises(release.Pending):
            release.select_runs(api, COMMIT, 7)

    def test_automatic_latest_follows_released_ancestry(self):
        for status, expected in (("ahead", "true"), ("behind", "false")):
            api = self.active_build()
            previous = "b" * 40
            request = api.request

            def get(path, *args, **kwargs):
                if path == "releases/latest":
                    return {"tag_name": "builds-" + previous}
                if path == f"compare/{previous}...{COMMIT}":
                    return {"status": status, "merge_base_commit": {"sha": previous}}
                return request(path, *args, **kwargs)

            api.request = get
            self.assertIn("Published", release.run(api, COMMIT, release_run_id="10"))
            self.assertEqual(expected, api.writes[-1][2]["make_latest"])

    def test_pending_cli_reports_failure(self):
        with patch.object(release, "GitHub", return_value=FakeGitHub()), \
                patch.object(release, "report_failure"), \
                patch.object(release, "run", side_effect=release.Pending("waiting")), \
                patch.object(sys, "argv", ["publish", "--commit", COMMIT]), \
                patch.object(sys, "stderr", io.StringIO()):
            self.assertEqual(1, release.main())

    def test_later_checks_and_single_apks_do_not_supersede_release(self):
        api = FakeGitHub()
        api.builds["android"]["display_title"] = "Android / release"
        pages = api.pages

        def with_partial_runs(path, key=None):
            rows = pages(path, key)
            if path.startswith("actions/workflows/android-build.yml/runs"):
                for index, mode in enumerate(("checks", "phone", "tv"), start=2):
                    rows.append(dict(rows[0], id=100 + index, run_number=index,
                                     display_title=f"Android / {mode}"))
            return rows

        api.pages = with_partial_runs
        self.assertIn("Dry run", release.run(api, COMMIT, dry_run=True))
        self.assertFalse(api.writes)

    def test_checks_and_single_apks_alone_are_not_release_candidates(self):
        for mode in ("checks", "phone", "tv"):
            with self.subTest(mode=mode):
                api = FakeGitHub()
                api.builds["android"]["display_title"] = f"Android / {mode}"
                with self.assertRaises(release.Pending):
                    release.run(api, COMMIT)
                self.assertFalse(api.writes)

    def test_missing_or_wrong_certificate_tv_still_blocks_release(self):
        for missing in (True, False):
            with self.subTest(missing=missing):
                source = ReadOnlySource()
                destination = PublicDestination()
                if missing:
                    del source.artifacts[101]
                else:
                    info, files = payload("tv")
                    info["certificateSha256"] = "d" * 64
                    files["BUILD_INFO.json"] = release.json_bytes(info)
                    data = archive(files)
                    source.archives[101] = data
                    source.artifacts[101].update(digest="sha256:" + release.sha256(data),
                                                 size_in_bytes=len(data))
                with self.assertRaises(release.ReleaseError):
                    release.run(source, COMMIT, release_api=destination)
                self.assertFalse(destination.writes)


class CrossRepositoryReleaseTests(unittest.TestCase):
    def test_source_is_read_only_and_public_tag_targets_only_readme_history(self):
        source = ReadOnlySource()
        destination = PublicDestination()
        result = legacy_run(source, COMMIT, release_api=destination)
        self.assertIn("Published", result)
        self.assertTrue(all(method == "GET" for _, method in source.calls))
        self.assertEqual([], source.writes)
        self.assertEqual([], source.uploads)
        self.assertEqual(9, len(destination.uploads))
        self.assertEqual(destination.public_head, destination.tag)
        self.assertNotEqual(COMMIT, destination.tag)
        self.assertTrue(all(path.startswith("releases") for path, _, _ in destination.writes))
        self.assertTrue(all(body.get("target_commitish") != COMMIT
                            for _, _, body in destination.writes))
        manifest = json.loads(destination.asset_bytes[destination.assets["RELEASE_INFO.json"]["id"]])
        self.assertEqual(COMMIT, manifest["commit"])
        self.assertEqual(7, manifest["repositoryId"])
        self.assertEqual(destination.repository, manifest["releaseRepository"])
        self.assertIn(f"github.com/{source.repository}/actions/runs/10", destination.existing_release["body"])
        self.assertIn(f"github.com/{source.repository}/actions/runs/20", destination.existing_release["body"])
        for target, label in (("phone", "下载手机版 APK"), ("tv", "下载电视版 APK"), ("ios", "下载 iOS 模拟器包")):
            info = payload(target)[0]
            filename = info["filename"] if target != "ios" else info["artifact"]
            self.assertIn(f"[{label}]", destination.existing_release["body"])
            self.assertIn(f"https://github.com/{destination.repository}/releases/download/"
                          f"builds-{COMMIT}/{filename}", destination.existing_release["body"])

    def test_update_manifest_identifies_the_correct_public_apk_and_verified_metadata(self):
        source = ReadOnlySource()
        destination = PublicDestination()
        bundle = release.collect_bundle(source, COMMIT, 7, source.builds, destination.repository)
        update = json.loads(bundle.assets["update-manifest.json"])
        self.assertEqual(1, update["schemaVersion"])
        self.assertEqual("2026-11-22T01:20:00Z", update["publishedAt"])
        self.assertEqual({"phone", "tv"}, set(update["targets"]))
        for target in ("phone", "tv"):
            row = update["targets"][target]
            info = bundle.infos[target]
            self.assertEqual(release.PACKAGES[target], row["package"])
            self.assertEqual(info["version"], row["version"])
            self.assertEqual(info["versionCode"], row["versionCode"])
            self.assertEqual(24, row["minSdkVersion"])
            self.assertEqual(info["abis"], row["abis"])
            self.assertEqual(info["sha256"], row["sha256"])
            self.assertEqual(len(bundle.assets[info["filename"]]), row["sizeBytes"])
            self.assertEqual(f"https://github.com/{destination.repository}/releases/download/"
                             f"builds-{COMMIT}/{info['filename']}", row["apkUrl"])
        checksum = release.sha256(bundle.assets["update-manifest.json"])
        self.assertIn(f"{checksum}  update-manifest.json\n".encode(), bundle.assets["SHA256SUMS"])
        self.assertEqual(checksum, bundle.manifest["assets"]["update-manifest.json"]["sha256"])

    def test_only_exact_historical_main_can_fall_back_to_verified_sdk24(self):
        source = ReadOnlySource()
        rewrite_source(source, remove_minimum=True)
        with self.assertRaisesRegex(release.ReleaseError, "minimum Android SDK"):
            legacy_run(source, COMMIT, release_api=PublicDestination())
        self.assertEqual([], source.writes)
        historical = "d5b851a2f411d1948dea3691ddd8d4818f0bc365"
        source = ReadOnlySource()
        rewrite_source(source, commit=historical, remove_minimum=True)
        bundle = release.collect_bundle(source, historical, 7, source.builds, "test-owner/public-downloads")
        update = json.loads(bundle.assets["update-manifest.json"])
        self.assertTrue(all(row["minSdkVersion"] == 24 for row in update["targets"].values()))

    def test_destination_must_be_public_and_have_different_repository_identity(self):
        for attribute, value in (("private", True), ("repository_id", 7),
                                 ("repository", "test-owner/test-repository"),
                                 ("repository", "TEST-OWNER/TEST-REPOSITORY")):
            with self.subTest(attribute=attribute, value=value):
                source = ReadOnlySource()
                destination = PublicDestination()
                setattr(destination, attribute, value)
                with self.assertRaises(release.ReleaseError):
                    legacy_run(source, COMMIT, release_api=destination)
                self.assertEqual([], source.writes)
                self.assertEqual([], destination.writes)
                self.assertEqual([], destination.uploads)

    def test_public_release_retry_never_retargets_tag_or_changes_published_assets(self):
        source = ReadOnlySource()
        destination = PublicDestination()
        legacy_run(source, COMMIT, release_api=destination)
        original_target = destination.tag
        original_writes = copy.deepcopy(destination.writes)
        original_uploads = list(destination.uploads)
        destination.public_head = "f" * 40
        destination.public_history.add(destination.public_head)
        result = legacy_run(source, COMMIT, release_api=destination)
        self.assertIn("no changes", result)
        self.assertEqual(original_target, destination.tag)
        self.assertEqual(original_writes, destination.writes)
        self.assertEqual(original_uploads, destination.uploads)
        destination.assets["update-manifest.json"]["digest"] = "sha256:" + "0" * 64
        with self.assertRaises(release.ReleaseError):
            legacy_run(source, COMMIT, release_api=destination)
        self.assertEqual(original_writes, destination.writes)
        self.assertEqual(original_uploads, destination.uploads)

    def test_cross_repository_dry_run_makes_no_writes_to_either_repository(self):
        source = ReadOnlySource()
        destination = PublicDestination()
        self.assertIn("Dry run", legacy_run(source, COMMIT, True, destination))
        self.assertEqual([], source.writes)
        self.assertEqual([], destination.writes)
        self.assertEqual([], destination.uploads)


class ReleaseBoundaryTests(unittest.TestCase):
    def test_dry_run_validates_all_products_without_mutation(self):
        api = FakeGitHub()
        self.assertIn("Dry run", legacy_run(api, COMMIT, True))
        self.assertEqual([], api.writes)
        self.assertEqual([], api.uploads)

    def test_pending_and_failed_latest_runs_cannot_publish(self):
        for status, conclusion, exception in (("in_progress", None, release.Pending),
                                              ("completed", "failure", release.ReleaseError)):
            with self.subTest(status=status):
                api = FakeGitHub()
                api.builds["ios"].update(status=status, conclusion=conclusion)
                with self.assertRaises(exception):
                    legacy_run(api, COMMIT)
                self.assertEqual([], api.writes)

    def test_foreign_repository_and_wrong_workflow_are_rejected(self):
        for change in ({"head_repository": {"id": 999}}, {"path": ".github/workflows/attacker.yml"}):
            with self.subTest(change=change):
                api = FakeGitHub()
                api.builds["android"].update(change)
                with self.assertRaises(release.ReleaseError):
                    legacy_run(api, COMMIT)
                self.assertEqual([], api.writes)

    def test_pull_request_run_is_not_a_trusted_main_build(self):
        api = FakeGitHub()
        api.builds["android"]["event"] = "pull_request"
        with self.assertRaises(release.Pending):
            legacy_run(api, COMMIT)
        self.assertFalse(api.writes)

    def invoke_release(self, api, *options):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "summary"
            env = {"GITHUB_STEP_SUMMARY": str(path), "GITHUB_REPOSITORY": api.repository}
            with patch.dict(os.environ, env, clear=True), \
                    patch.object(release, "GitHub", return_value=api), \
                    patch.object(sys, "argv", ["publish", "--commit", COMMIT, *options]), \
                    patch.object(sys, "stderr", io.StringIO()):
                result = release.main()
            return result, path.read_text() if path.exists() else ""

    def test_main_preflight_only_reads_ancestry_and_accepts_fast_forward(self):
        api = FakeGitHub()
        with patch.object(release, "run") as publish:
            self.assertEqual(self.invoke_release(api, "--check-main"), (0, ""))
            publish.assert_not_called()
        self.assertFalse(api.writes)

    def test_rewritten_main_explains_how_to_rebuild_the_selected_target(self):
        api = FakeGitHub()
        api.compare_status = "diverged"
        for options in ([], ["--check-main"]):
            code, text = self.invoke_release(api, "--target", "phone", *options)
            self.assertEqual(code, 1)
            self.assertIn(COMMIT, text)
            self.assertIn("`phone`", text)
            self.assertIn("android-build.yml", text)
            self.assertNotIn("publish-release.yml", text)
        self.assertFalse(api.writes)
        self.assertFalse(api.uploads)

    def test_main_rewritten_during_validation_blocks_draft(self):
        api = FakeGitHub()
        original = api.request
        def request(path, *args, **kwargs):
            if path.startswith("actions/artifacts/"):
                api.compare_status = "diverged"
            return original(path, *args, **kwargs)
        api.request = request
        with self.assertRaises(release.RebuildRequired):
            release.run(api, COMMIT)
        self.assertFalse(api.writes)

    def test_expired_artifacts_have_rebuild_guidance(self):
        api = FakeGitHub()
        api.artifacts[100]["expired"] = True
        code, text = self.invoke_release(api)
        self.assertEqual(code, 1)
        self.assertIn("android-build.yml", text)
        self.assertNotIn("publish-release.yml", text)
        self.assertFalse(api.writes)

    def test_transient_failure_shows_retry_link_without_leaking_api_data(self):
        api = FakeGitHub()
        with patch.object(release, "run", side_effect=release.ReleaseError("private-api-data")):
            code, text = self.invoke_release(api, "--target", "tv")
        self.assertEqual(code, 1)
        self.assertIn("publish-release.yml", text)
        self.assertIn(COMMIT, text)
        self.assertIn("`tv`", text)
        self.assertNotIn("private-api-data", text)

    def test_non_main_ancestry_and_short_sha_are_rejected(self):
        api = FakeGitHub()
        api.compare_status = "diverged"
        with self.assertRaises(release.ReleaseError):
            legacy_run(api, COMMIT)
        with self.assertRaises(release.ReleaseError):
            legacy_run(api, COMMIT[:12])
        self.assertFalse(api.writes)

    def test_missing_expired_or_cross_run_artifacts_are_rejected(self):
        for change in ({"expired": True}, {"workflow_run": {"id": 999}}, {"name": "wrong-artifact"}):
            with self.subTest(change=change):
                api = FakeGitHub()
                api.artifacts[100].update(change)
                with self.assertRaises(release.ReleaseError):
                    legacy_run(api, COMMIT)
                self.assertFalse(api.writes)

    def test_archive_digest_and_payload_checksum_are_independent_checks(self):
        api = FakeGitHub()
        api.archives[100] += b"changed"
        with self.assertRaisesRegex(release.ReleaseError, "artifact length or digest"):
            legacy_run(api, COMMIT)
        info, files = payload("phone")
        files[info["filename"]] += b"changed"
        with self.assertRaisesRegex(release.ReleaseError, "product checksum"):
            release.validate_payload("phone", files, COMMIT)

    def test_early_download_eof_retries_once_and_never_accepts_a_prefix(self):
        api = FakeGitHub()
        artifact = api.artifacts[100]
        complete = api.archives[100]
        with patch.object(api, "download", side_effect=[complete[:20], complete]) as download:
            self.assertEqual(complete, release.download_artifact(api, artifact, "phone"))
            self.assertEqual(2, download.call_count)
        with patch.object(api, "download", return_value=complete[:20]) as download:
            with self.assertRaisesRegex(release.ReleaseError, "length or digest"):
                release.download_artifact(api, artifact, "phone")
            self.assertEqual(2, download.call_count)

    def test_zip_traversal_duplicates_and_extra_files_are_rejected(self):
        _, files = payload("phone")
        info = files.pop("BUILD_INFO.json")
        files["../BUILD_INFO.json"] = info
        with self.assertRaises(release.ReleaseError):
            release.unpack_artifact(archive(files))
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as output:
            output.writestr("a", b"1")
            output.writestr("b", b"2")
            with self.assertWarns(UserWarning):
                output.writestr("a", b"3")
        with self.assertRaisesRegex(release.ReleaseError, "duplicate"):
            release.unpack_artifact(stream.getvalue())
        _, files = payload("phone")
        files["unexpected.sh"] = b"never executed"
        with self.assertRaises(release.ReleaseError):
            release.unpack_artifact(archive(files))

    def test_wrong_commit_package_sidecar_or_signed_ios_rejected(self):
        cases = [("phone", "commit", "d" * 40), ("phone", "package", "com.other.app"),
                 ("ios", "codeSigningAllowed", True), ("ios", "platform", "iOS")]
        for target, field, value in cases:
            with self.subTest(target=target, field=field):
                info, files = payload(target)
                info[field] = value
                files["BUILD_INFO.json"] = release.json_bytes(info)
                with self.assertRaises(release.ReleaseError):
                    release.validate_payload(target, files, COMMIT)
        _, files = payload("ios")
        files["SHA256SUMS"] = b"unrelated checksum\n"
        with self.assertRaises(release.ReleaseError):
            release.validate_payload("ios", files, COMMIT)

    def test_draft_publish_is_complete_and_published_repeat_is_read_only(self):
        api = FakeGitHub()
        bundle = api.bundle()
        self.assertEqual(8, len(bundle.assets))
        self.assertIn("android-phone-BUILD_INFO.json", bundle.assets)
        self.assertIn("android-tv-BUILD_INFO.json", bundle.assets)
        self.assertIn("ios-simulator-BUILD_INFO.json", bundle.assets)
        self.assertIn("Published", release.publish(api, bundle))
        self.assertIn("不能安装到 iPhone", api.existing_release["body"])
        self.assertIn("/actions/runs/10", api.existing_release["body"])
        self.assertIn("/actions/runs/20", api.existing_release["body"])
        self.assertEqual(set(bundle.assets), set(api.assets))
        self.assertEqual("false", api.writes[-1][2]["make_latest"])
        previous_writes = copy.deepcopy(api.writes)
        previous_uploads = list(api.uploads)
        self.assertIn("no changes", release.publish(api, bundle))
        self.assertEqual(previous_writes, api.writes)
        self.assertEqual(previous_uploads, api.uploads)

    def test_only_current_main_can_be_latest(self):
        api = FakeGitHub()
        api.main = COMMIT
        api.compare_status = "identical"
        release.publish(api, api.bundle())
        self.assertEqual("true", api.writes[-1][2]["make_latest"])

    def test_partial_draft_reuses_matching_assets_and_conflict_fails_before_upload(self):
        api = FakeGitHub()
        bundle = api.bundle()
        api.existing_release = {"id": 50, "tag_name": "builds-" + COMMIT,
                                "target_commitish": COMMIT, "draft": True}
        name = "RELEASE_INFO.json"
        api.upload(50, name, bundle.assets[name])
        api.uploads.clear()
        release.publish(api, bundle)
        self.assertEqual(7, len(api.uploads))
        self.assertNotIn(name, api.uploads)
        api.existing_release["draft"] = True
        api.assets[name]["digest"] = "sha256:" + "0" * 64
        api.uploads.clear()
        writes = len(api.writes)
        with self.assertRaises(release.ReleaseError):
            release.publish(api, bundle)
        self.assertEqual([], api.uploads)
        self.assertEqual(writes, len(api.writes))

    def starter_draft(self, api, bundle, size):
        api.existing_release = {"id": 50, "tag_name": "builds-" + COMMIT,
                                "target_commitish": COMMIT, "draft": True}
        name = bundle.infos["phone"]["filename"]
        api.assets[name] = {"id": 999, "name": name, "state": "starter", "size": size, "digest": None}
        return name

    def test_failed_draft_starter_with_zero_or_expected_content_length_is_replaced(self):
        for size in (0, len(payload("phone")[1][payload("phone")[0]["filename"]])):
            with self.subTest(size=size):
                api = FakeGitHub()
                bundle = api.bundle()
                name = self.starter_draft(api, bundle, size)
                api.upload(50, "SHA256SUMS", bundle.assets["SHA256SUMS"])
                api.uploads.clear()
                self.assertIn("Published", release.publish(api, bundle))
                deletes = [(path, method) for path, method, _ in api.writes if method == "DELETE"]
                self.assertEqual([("releases/assets/999", "DELETE")], deletes)
                self.assertEqual("uploaded", api.assets[name]["state"])
                self.assertEqual(1, api.uploads.count(name))
                self.assertNotIn("SHA256SUMS", api.uploads)
                # An older interrupted draft also gets the final direct download links.
                self.assertIn("[下载手机版 APK]", api.existing_release["body"])

    def test_dry_run_reports_repairable_starter_without_deleting_or_uploading(self):
        api = FakeGitHub()
        bundle = api.bundle()
        name = self.starter_draft(api, bundle, len(bundle.assets[bundle.infos["phone"]["filename"]]))
        self.assertIn("1 failed starter upload(s) can be repaired", release.publish(api, bundle, True))
        self.assertEqual("starter", api.assets[name]["state"])
        self.assertEqual([], api.writes)
        self.assertEqual([], api.uploads)

    def test_nonmatching_starter_sizes_digests_and_other_conflicts_never_delete(self):
        for changes in ({"size": 1}, {"digest": "sha256:" + "0" * 64},
                        {"state": "uploaded"}, {"size": -1}):
            with self.subTest(changes=changes):
                api = FakeGitHub()
                bundle = api.bundle()
                name = self.starter_draft(api, bundle, 0)
                api.assets[name].update(changes)
                with self.assertRaises(release.ReleaseError):
                    release.publish(api, bundle)
                self.assertEqual([], api.writes)
                self.assertEqual([], api.uploads)
        api = FakeGitHub()
        bundle = api.bundle()
        self.starter_draft(api, bundle, 0)
        api.upload(50, "SHA256SUMS", bundle.assets["SHA256SUMS"])
        api.assets["SHA256SUMS"]["digest"] = "sha256:" + "0" * 64
        api.uploads.clear()
        with self.assertRaises(release.ReleaseError):
            release.publish(api, bundle)
        self.assertEqual([], api.writes)
        self.assertEqual([], api.uploads)

    def test_published_or_just_published_release_never_has_starter_deleted(self):
        for publish_before_check in (False, True):
            with self.subTest(publish_before_check=publish_before_check):
                api = FakeGitHub()
                bundle = api.bundle()
                for name, data in bundle.assets.items():
                    api.upload(50, name, data)
                name = self.starter_draft(api, bundle, 0)
                api.uploads.clear()
                if publish_before_check:
                    request = api.request
                    def publish_while_checking(path, *args, **kwargs):
                        if path == "releases/50":
                            api.existing_release["draft"] = False
                        return request(path, *args, **kwargs)
                    api.request = publish_while_checking
                else:
                    api.existing_release["draft"] = False
                    api.tag = COMMIT
                with self.assertRaises(release.ReleaseError):
                    release.publish(api, bundle)
                self.assertEqual("starter", api.assets[name]["state"])
                self.assertEqual([], api.writes)
                self.assertEqual([], api.uploads)

    def test_starter_changed_after_listing_is_not_deleted(self):
        api = FakeGitHub()
        bundle = api.bundle()
        name = self.starter_draft(api, bundle, 0)
        request = api.request
        def complete_during_check(path, *args, **kwargs):
            if path == "releases/assets/999":
                api.assets[name].update(state="uploaded", size=len(bundle.assets[name]),
                                        digest="sha256:" + release.sha256(bundle.assets[name]))
            return request(path, *args, **kwargs)
        api.request = complete_during_check
        with self.assertRaisesRegex(release.ReleaseError, "changed during validation"):
            release.publish(api, bundle)
        self.assertEqual([], api.writes)
        self.assertEqual([], api.uploads)

    def test_published_conflict_and_existing_wrong_tag_never_mutate(self):
        api = FakeGitHub()
        bundle = api.bundle()
        release.publish(api, bundle)
        api.assets["SHA256SUMS"]["size"] += 1
        writes = len(api.writes)
        with self.assertRaises(release.ReleaseError):
            release.publish(api, bundle)
        self.assertEqual(writes, len(api.writes))
        api = FakeGitHub()
        api.tag = "e" * 40
        with self.assertRaisesRegex(release.ReleaseError, "another commit"):
            release.publish(api, api.bundle())
        self.assertFalse(api.writes)

    def test_rerun_attempt_changing_during_validation_blocks_draft_creation(self):
        api = FakeGitHub()
        bundle = api.bundle()
        api.builds["android"]["run_attempt"] = 2
        with self.assertRaisesRegex(release.ReleaseError, "changed during validation"):
            release.publish(api, bundle)
        self.assertFalse(api.writes)

    def test_new_rerun_during_upload_retains_draft_without_publishing(self):
        api = FakeGitHub()
        bundle = api.bundle()
        upload = api.upload

        def upload_then_rerun(*args):
            asset = upload(*args)
            api.builds["ios"]["run_attempt"] = 2
            api.builds["ios"]["status"] = "in_progress"
            return asset

        api.upload = upload_then_rerun
        with self.assertRaises(release.Pending):
            release.publish(api, bundle)
        self.assertTrue(api.existing_release["draft"])
        self.assertEqual(["POST"], [method for _, method, _ in api.writes])

    def test_latest_failed_run_is_not_replaced_by_older_success(self):
        api = FakeGitHub()
        api.builds["android"].update(run_number=2, conclusion="failure")
        pages = api.pages

        def with_previous_run(path, key=None):
            result = pages(path, key)
            if path.startswith("actions/workflows/android-build.yml/runs"):
                older = copy.deepcopy(result[0])
                older.update(id=5, run_number=1, conclusion="success")
                result.insert(0, older)
            return result

        api.pages = with_previous_run
        with self.assertRaisesRegex(release.ReleaseError, "Latest android"):
            legacy_run(api, COMMIT)
        self.assertFalse(api.writes)

    def test_download_uses_endpoint_media_type_and_never_forwards_authorization(self):
        for path, expected_accept in (("actions/artifacts/1/zip", "application/vnd.github+json"),
                                      ("releases/assets/1", "application/octet-stream")):
            with self.subTest(path=path):
                api = release.GitHub("owner/repo", "test-secret")
                requests = []

                class Opener:
                    def open(self, request, timeout):
                        requests.append(request)
                        if len(requests) == 1:
                            if request.get_header("Accept") != expected_accept:
                                raise urllib.error.HTTPError(request.full_url, 415, "Unsupported media type", {}, None)
                            raise urllib.error.HTTPError(request.full_url, 302, "redirect",
                                                         {"Location": "https://storage.example.test/signed"}, None)
                        return io.BytesIO(b"zip bytes")

                api.opener = Opener()
                self.assertEqual(b"zip bytes", api.download(path))
                self.assertEqual(expected_accept, requests[0].get_header("Accept"))
                self.assertEqual("Bearer test-secret", requests[0].get_header("Authorization"))
                self.assertEqual("application/octet-stream", requests[1].get_header("Accept"))
                self.assertIsNone(requests[1].get_header("Authorization"))

    def test_get_retries_are_bounded_and_mutations_are_never_automatically_retried(self):
        api = release.GitHub("owner/repo", "test-secret")

        class Opener:
            count = 0

            def open(self, request, timeout):
                self.count += 1
                raise urllib.error.HTTPError(request.full_url, 503, "unavailable", {}, None)

        api.opener = Opener()
        with patch.object(release.time, "sleep"):
            with self.assertRaisesRegex(release.ReleaseError, "HTTP 503"):
                api.request("")
            self.assertEqual(3, api.opener.count)
            with self.assertRaisesRegex(release.ReleaseError, "HTTP 503"):
                api.request("releases", "POST", {"draft": True})
            self.assertEqual(4, api.opener.count)


class ApkDeltaTests(unittest.TestCase):
    def test_patch_reuses_shifted_zip_entries_and_rebuilds_exact_apk(self):
        from apk_delta import make_delta
        unchanged = random.Random(42).randbytes(65536)
        base = archive({"manifest": b"old", "libs": unchanged})
        target = archive({"manifest": b"new asset", "libs": unchanged, "classes": b"updated"})
        patch = make_delta(base, target)
        self.assertEqual(patch, make_delta(base, target))
        self.assertLess(len(patch), len(target) // 10)
        data = io.BytesIO(gzip.decompress(patch))
        self.assertEqual(data.read(4), b"JKD1")
        rebuilt = bytearray()
        for opcode in iter(lambda: data.read(1), b"\0"):
            length, = struct.unpack(">I", data.read(4))
            if opcode == b"\1":
                rebuilt.extend(data.read(length))
            else:
                self.assertEqual(opcode, b"\2")
                offset, = struct.unpack(">I", data.read(4))
                rebuilt.extend(base[offset:offset + length])
        self.assertEqual(data.read(), b"")
        self.assertEqual(bytes(rebuilt), target)

    def test_publisher_keeps_full_apk_and_uses_previous_published_base(self):
        repository = "suijiafeng/jingkan-releases"
        base_tag = "builds-" + "b" * 40
        prefix = f"https://github.com/{repository}/releases/download/"
        name = "phone.apk"
        package = "com.jingkan.personal"
        unchanged = random.Random(10).randbytes(32768)
        base = archive({"manifest": b"old", "lib": unchanged})
        target = archive({"manifest": b"new", "lib": unchanged})
        prior_info = {"package": package, "versionCode": 7, "sha256": release.sha256(base),
                      "sizeBytes": len(base), "apkUrl": f"{prefix}{base_tag}/{name}"}
        prior_manifest = release.json_bytes({"schemaVersion": 1, "targets": {"phone": prior_info}})
        update = {"schemaVersion": 1, "publishedAt": "2026-12-12T15:00:00Z",
                  "targets": {"phone": {**prior_info, "versionCode": 8, "sizeBytes": len(target),
                    "sha256": release.sha256(target), "apkUrl": f"{prefix}builds-{COMMIT}/{name}"}}}
        previous = {"id": 1, "tag_name": base_tag, "published_at": "2026-12-12T14:00:00Z"}
        newer = {"id": 2, "tag_name": "builds-" + "c" * 40, "published_at": "2026-12-12T16:00:00Z"}

        class Destination:
            def __init__(self):
                self.repository = repository

            def request(self, path, **kwargs):
                return None

            def pages(self, path):
                if path == "releases":
                    return [newer, previous]
                assert path == "releases/1/assets"
                return [{"id": asset_id, "name": asset_name, "size": len(content), "state": "uploaded",
                         "digest": "sha256:" + release.sha256(content)}
                        for asset_id, asset_name, content in
                        [(10, "update-manifest.json", prior_manifest), (11, name, base)]]

            def download(self, path):
                return {"releases/assets/10": prior_manifest, "releases/assets/11": base}[path]

        bundle = release.Bundle(COMMIT, 1, {}, {"phone": {"filename": name}},
                                {name: target, "update-manifest.json": release.json_bytes(update)},
                                {"assets": {}})
        release.add_apk_deltas(Destination(), bundle)
        self.assertEqual(bundle.assets[name], target)
        patched_update = json.loads(bundle.assets["update-manifest.json"])
        self.assertEqual(patched_update["deltaBaseTag"], base_tag)
        delta = patched_update["targets"]["phone"]["delta"]
        self.assertEqual(delta["baseVersionCode"], 7)
        self.assertEqual(delta["sha256"], release.sha256(bundle.assets["phone.jkd"]))
        self.assertIn("phone.jkd", bundle.manifest["assets"])
        self.assertIn(b"phone.jkd", bundle.assets["SHA256SUMS"])


if __name__ == "__main__":
    unittest.main()
