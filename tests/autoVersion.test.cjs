const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { execFileSync } = require("node:child_process");
const {
  automaticVersions,
  deriveVersions,
  versionsForCommit,
} = require("../scripts/auto-version.cjs");
const baseline = require("../version-policy.json");
const project = path.dirname(require.resolve("../package.json"));

function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function repository(context) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "jingkan-version-"));
  context.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  git(cwd, "init", "--quiet", "--initial-branch=main");
  git(cwd, "config", "user.email", "version-test@example.invalid");
  git(cwd, "config", "user.name", "Version Test");
  let count = 0;
  const commit = (name) => {
    fs.writeFileSync(path.join(cwd, `change-${++count}.txt`), name);
    git(cwd, "add", ".");
    git(cwd, "commit", "--quiet", "-m", name);
    return git(cwd, "rev-parse", "HEAD");
  };
  const parent = commit("previous release");
  const policy = { ...structuredClone(baseline), baseCommit: parent };
  fs.writeFileSync(path.join(cwd, "version-policy.json"), JSON.stringify(policy));
  const base = commit("baseline");
  return { cwd, base, policy, addCommit: commit };
}

test("same commit gives stable increments for all three platforms without changing files", (context) => {
  const repo = repository(context);
  assert.equal(versionsForCommit(repo).increment, 0);
  repo.addCommit("one new main commit");
  const before = git(repo.cwd, "status", "--porcelain");
  const result = versionsForCommit(repo);
  assert.equal(result.increment, 1);
  const expected = deriveVersions(baseline, 1);
  assert.deepEqual(result.phone, expected.phone);
  assert.deepEqual(result.tv, expected.tv);
  assert.deepEqual(result.ios, expected.ios);
  assert.deepEqual(versionsForCommit(repo), result);
  assert.equal(git(repo.cwd, "status", "--porcelain"), before);
});

test("first-parent merges count once and ignore side branch commit count", (context) => {
  const repo = repository(context);
  git(repo.cwd, "checkout", "--quiet", "-b", "feature");
  repo.addCommit("feature first");
  repo.addCommit("feature second");
  git(repo.cwd, "checkout", "--quiet", "main");
  git(
    repo.cwd,
    "merge",
    "--quiet",
    "--no-ff",
    "feature",
    "-m",
    "merge feature",
  );
  assert.equal(versionsForCommit(repo).increment, 1);
  repo.addCommit("later main commit");
  assert.equal(versionsForCommit(repo).increment, 2);
});

test("a baseline reachable only through a second parent is rejected", (context) => {
  const repo = repository(context);
  git(repo.cwd, "checkout", "--quiet", "-b", "feature");
  const secondParent = repo.addCommit("feature baseline");
  git(repo.cwd, "checkout", "--quiet", "main");
  repo.addCommit("main continues");
  git(
    repo.cwd,
    "merge",
    "--quiet",
    "--no-ff",
    "feature",
    "-m",
    "merge other baseline",
  );
  assert.throws(
    () =>
      versionsForCommit({
        ...repo,
        policy: { ...repo.policy, baseCommit: secondParent },
      }),
    /first-parent history/,
  );
  assert.throws(
    () =>
      versionsForCommit({
        ...repo,
        policy: { ...repo.policy, baseCommit: "a".repeat(40) },
      }),
    /first-parent history/,
  );
});

test("shallow history fails closed even when the visible baseline is HEAD", (context) => {
  const repo = repository(context);
  const head = repo.addCommit("after baseline");
  const target = path.join(repo.cwd, "shallow-copy");
  git(
    repo.cwd,
    "clone",
    "--quiet",
    "--depth=1",
    pathToFileURL(repo.cwd).href,
    target,
  );
  assert.throws(
    () =>
      versionsForCommit({
        cwd: target,
        policy: { ...repo.policy, baseCommit: head },
      }),
    /shallow clones/,
  );
});

test("invalid semver, counters, baseline or overflow cannot produce installable versions", () => {
  for (const mutate of [
    (policy) => {
      policy.phone.version = policy.ios.version = "1.02.3";
    },
    (policy) => {
      policy.tv.version = "1.1.7-beta";
    },
    (policy) => {
      policy.phone.versionCode = 2_100_000_000;
    },
    (policy) => {
      policy.tv.versionCode = 0;
    },
    (policy) => {
      policy.ios.buildNumber = "-1";
    },
    (policy) => {
      policy.baseCommit = "main";
    },
  ]) {
    const policy = structuredClone(baseline);
    mutate(policy);
    assert.throws(() => deriveVersions(policy, 1));
  }
  assert.throws(() => deriveVersions(baseline, -1), /nonnegative/);
  assert.throws(
    () => deriveVersions(baseline, Number.MAX_SAFE_INTEGER + 1),
    /safe integer/,
  );
});

test("local builds do not read history or apply overrides without exact CI opt-in", () => {
  for (const flag of [undefined, "0", "true", "yes"]) {
    assert.equal(
      automaticVersions({
        env: { JINGKAN_AUTO_VERSION: flag },
        cwd: "/not-a-repository",
        policy: {},
      }),
      undefined,
    );
  }
});

test("real config and CLI agree across phone, TV and iOS while local versions stay unchanged", (context) => {
  const repo = repository(context);
  fs.mkdirSync(path.join(repo.cwd, "scripts"));
  fs.cpSync(path.join(project, "locales"), path.join(repo.cwd, "locales"), {
    recursive: true,
  });
  for (const filename of [
    "app.config.js",
    "app.json",
    "scripts/auto-version.cjs",
  ]) {
    fs.copyFileSync(
      path.join(project, filename),
      path.join(repo.cwd, filename),
    );
  }
  fs.writeFileSync(
    path.join(repo.cwd, "package.json"),
    '{"name":"version-fixture"}\n',
  );
  fs.writeFileSync(
    path.join(repo.cwd, "version-policy.json"),
    JSON.stringify(repo.policy),
  );
  repo.addCommit("merge release automation");
  const loadConfig = (tv, enabled) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "-e",
          "const config=require('./app.json').expo; console.log(JSON.stringify(require('./app.config.js')({config})))",
        ],
        {
          cwd: repo.cwd,
          encoding: "utf8",
          env: {
            ...process.env,
            EXPO_TV: tv ? "1" : "0",
            EXPO_TV_QA: "0",
            JINGKAN_AUTO_VERSION: enabled ? "1" : "0",
            JINGKAN_UPDATE_ENDPOINT: "",
          },
        },
      ),
    );
  const phone = loadConfig(false, true);
  const tv = loadConfig(true, true);
  const expected = deriveVersions(baseline, 1);
  assert.equal(phone.version, expected.phone.version);
  assert.equal(phone.android.package, "com.jingkan.personal");
  assert.equal(phone.android.versionCode, expected.phone.versionCode);
  assert.equal(phone.ios.buildNumber, expected.ios.buildNumber);
  assert.equal(tv.version, expected.tv.version);
  assert.equal(tv.android.package, "com.jingkan.television");
  assert.equal(tv.android.versionCode, expected.tv.versionCode);
  assert.equal(tv.extra.jingkanAndroidTv, true);
  assert.equal(phone.extra.jingkanUpdateEndpoint, "");
  assert.equal(tv.extra.jingkanUpdateEndpoint, "");
  assert.ok(phone.plugins.includes("./plugins/withAppUpdate"));
  assert.ok(tv.plugins.includes("./plugins/withAppUpdate"));
  const localPhone = loadConfig(false, false);
  const localTv = loadConfig(true, false);
  assert.equal(localPhone.version, baseline.phone.version);
  assert.equal(localPhone.android.versionCode, baseline.phone.versionCode);
  assert.equal(localPhone.ios.buildNumber, baseline.ios.buildNumber);
  assert.equal(localTv.version, baseline.tv.version);
  assert.equal(localTv.android.versionCode, baseline.tv.versionCode);
  const preview = JSON.parse(
    execFileSync(process.execPath, ["scripts/auto-version.cjs"], {
      cwd: repo.cwd,
      encoding: "utf8",
    }),
  );
  assert.equal(preview.increment, 1);
  assert.equal(preview.phone.version, phone.version);
  assert.equal(preview.tv.versionCode, tv.android.versionCode);
  assert.equal(preview.ios.buildNumber, phone.ios.buildNumber);
});
