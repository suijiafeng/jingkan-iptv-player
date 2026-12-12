const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.dirname(require.resolve("../package.json"));
const MAX_ANDROID_CODE = 2_100_000_000;
const COMMIT = /^[0-9a-f]{40}$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

function readPolicy(filename = path.join(root, "version-policy.json")) {
  try {
    return JSON.parse(fs.readFileSync(filename, "utf8"));
  } catch {
    throw new Error("Automatic version policy is missing or invalid JSON.");
  }
}

function versionParts(version) {
  assert(
    typeof version === "string" && SEMVER.test(version),
    "Version must be major.minor.patch without leading zeros.",
  );
  const parts = version.split(".").map(Number);
  assert(
    parts.every(Number.isSafeInteger),
    "Version components exceed the safe integer limit.",
  );
  return parts;
}

function patchVersion(version, increment) {
  const [major, minor, patch] = versionParts(version);
  assert(
    Number.isSafeInteger(patch + increment),
    "Automatic patch version overflow.",
  );
  return `${major}.${minor}.${patch + increment}`;
}

function androidCode(code, increment) {
  assert(
    Number.isSafeInteger(code) &&
      code > 0 &&
      code + increment <= MAX_ANDROID_CODE,
    "Android versionCode must stay within 1..2100000000.",
  );
  return code + increment;
}

/** Pure arithmetic: the three platforms always use the same main increment. */
function deriveVersions(policy, increment) {
  assert(
    policy && policy.schemaVersion === 1 && COMMIT.test(policy.baseCommit),
    "Invalid automatic version policy or baseline commit.",
  );
  assert(
    Number.isSafeInteger(increment) && increment >= 0,
    "Version increment must be a nonnegative safe integer.",
  );
  assert(
    policy.phone && policy.tv && policy.ios,
    "Version policy must define phone, TV and iOS.",
  );
  assert(
    policy.phone.version === policy.ios.version,
    "Phone and iOS must share the baseline marketing version.",
  );
  assert(
    typeof policy.ios.buildNumber === "string" &&
      /^[1-9]\d*$/.test(policy.ios.buildNumber),
    "iOS build number must be a positive decimal integer.",
  );
  const iosBuild = Number(policy.ios.buildNumber);
  assert(
    Number.isSafeInteger(iosBuild) &&
      Number.isSafeInteger(iosBuild + increment),
    "iOS build number overflow.",
  );
  return {
    baseCommit: policy.baseCommit,
    increment,
    phone: {
      version: patchVersion(policy.phone.version, increment),
      versionCode: androidCode(policy.phone.versionCode, increment),
    },
    tv: {
      version: patchVersion(policy.tv.version, increment),
      versionCode: androidCode(policy.tv.versionCode, increment),
    },
    ios: {
      version: patchVersion(policy.ios.version, increment),
      buildNumber: String(iosBuild + increment),
    },
  };
}

function git(cwd, args) {
  try {
    return execFileSync("git", args, {
      cwd,
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
    }).trim();
  } catch {
    throw new Error(
      "Automatic versions require readable, complete Git history; use checkout fetch-depth: 0.",
    );
  }
}

function versionsForCommit({
  cwd = root,
  policy,
  commit = "HEAD",
} = {}) {
  assert(
    commit === "HEAD" || COMMIT.test(commit),
    "Preview commit must be HEAD or a full lowercase 40-character SHA.",
  );
  assert(
    git(cwd, ["rev-parse", "--is-shallow-repository"]) === "false",
    "Automatic versions reject shallow clones; use checkout fetch-depth: 0.",
  );
  const sha = git(cwd, ["rev-parse", "--verify", `${commit}^{commit}`]);
  assert(COMMIT.test(sha), "Cannot resolve the version commit.");
  policy ??= commit === "HEAD"
    ? readPolicy(path.join(cwd, "version-policy.json"))
    : JSON.parse(git(cwd, ["show", `${sha}:version-policy.json`]));
  deriveVersions(policy, 0);
  const history = git(cwd, ["rev-list", "--first-parent", sha]).split("\n");
  const distance = history.indexOf(policy.baseCommit);
  const increment = policy.startsAfterBase ? distance - 1 : distance;
  assert(
    increment >= 0,
    "Version baseline must appear on the complete first-parent history; do not rewrite main history.",
  );
  return { commit: sha, ...deriveVersions(policy, increment) };
}

/** Local config stays unchanged unless this exact CI opt-in is present. */
function automaticVersions({
  env = process.env,
  cwd = root,
  policy,
  commit = "HEAD",
} = {}) {
  if (env.JINGKAN_AUTO_VERSION !== "1") return undefined;
  return versionsForCommit({ cwd, policy, commit });
}

module.exports = {
  automaticVersions,
  deriveVersions,
  readPolicy,
  versionsForCommit,
};

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === "--help") {
      console.log(
        "Usage: node scripts/auto-version.cjs [--commit <full SHA>]\nRead-only preview; build config applies it only with JINGKAN_AUTO_VERSION=1.",
      );
    } else {
      assert(
        args.length === 0 || (args.length === 2 && args[0] === "--commit"),
        "Usage: node scripts/auto-version.cjs [--commit <full SHA>]",
      );
      console.log(
        JSON.stringify(
          versionsForCommit({ commit: args[1] || "HEAD" }),
          null,
          2,
        ),
      );
    }
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "Automatic version calculation failed.",
    );
    process.exitCode = 1;
  }
}
