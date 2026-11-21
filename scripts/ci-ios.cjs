/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

function main() {
  assert(process.argv.length === 2, "Usage: node scripts/ci-ios.cjs");
  assert(
    process.platform === "darwin",
    "The iOS simulator build requires macOS.",
  );
  const [major, minor] = process.versions.node.split(".").map(Number);
  assert(
    major > 24 || (major === 24 && minor >= 13),
    "Node >=24.13.0 is required.",
  );
  const environment = {
    ...process.env,
    CI: "true",
    EXPO_TV: "0",
    EXPO_TV_QA: "0",
    EXPO_NO_GIT_STATUS: "1",
    COCOAPODS_DISABLE_STATS: "true",
    FORCE_BUNDLING: "1",
  };
  delete environment.SKIP_BUNDLING;
  const capture = (command, parameters) =>
    execFileSync(command, parameters, {
      cwd: root,
      env: environment,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const run = (command, parameters) => {
    console.log(`Running ${path.basename(command)} ${parameters.join(" ")}`);
    execFileSync(command, parameters, {
      cwd: root,
      env: environment,
      stdio: "inherit",
    });
  };

  const xcode = capture("xcodebuild", ["-version"]);
  const cocoaPods = capture("pod", ["--version"]);
  const expo = path.join(root, "node_modules/.bin/expo");
  assert(
    fs.existsSync(expo),
    "Install dependencies with npm ci before building.",
  );
  const config = JSON.parse(
    capture(expo, ["config", "--type", "public", "--json"]),
  );
  assert(
    config.extra?.jingkanAndroidTv !== true,
    "The iOS build must use the mobile entry.",
  );
  assert(
    config.ios?.bundleIdentifier,
    "The mobile iOS bundle identifier is missing.",
  );

  const output = path.join(root, "dist/ios/simulator");
  const derivedData = path.join(root, "build/ios-simulator");
  fs.rmSync(output, { recursive: true, force: true });
  fs.rmSync(derivedData, { recursive: true, force: true });
  fs.mkdirSync(output, { recursive: true });
  run(expo, [
    "prebuild",
    "--platform",
    "ios",
    "--clean",
    "--no-install",
    "--skip-dependency-update",
    "react,react-native",
  ]);
  run("pod", ["install", "--project-directory=ios"]);

  const ios = path.join(root, "ios");
  const projects = fs
    .readdirSync(ios)
    .filter((entry) => entry.endsWith(".xcodeproj"));
  assert(projects.length === 1, "Expected one generated iOS app project.");
  const scheme = path.basename(projects[0], ".xcodeproj");
  const workspace = path.join(ios, `${scheme}.xcworkspace`);
  assert(
    fs.existsSync(workspace),
    "CocoaPods did not generate the app workspace.",
  );
  run("xcodebuild", [
    "-workspace",
    workspace,
    "-scheme",
    scheme,
    "-configuration",
    "Release",
    "-sdk",
    "iphonesimulator",
    "-destination",
    "generic/platform=iOS Simulator",
    "-derivedDataPath",
    derivedData,
    "CODE_SIGNING_ALLOWED=NO",
    "CODE_SIGNING_REQUIRED=NO",
    "DEVELOPMENT_TEAM=",
    "ONLY_ACTIVE_ARCH=NO",
    "build",
  ]);

  const products = path.join(
    derivedData,
    "Build/Products/Release-iphonesimulator",
  );
  const apps = fs
    .readdirSync(products)
    .filter((entry) => entry.endsWith(".app"));
  assert(apps.length === 1, "Expected one built iOS simulator app.");
  const app = path.join(products, apps[0]);
  const info = JSON.parse(
    capture("/usr/bin/plutil", [
      "-convert",
      "json",
      "-o",
      "-",
      path.join(app, "Info.plist"),
    ]),
  );
  assert(
    info.CFBundleSupportedPlatforms?.includes("iPhoneSimulator"),
    "The product must target iOS Simulator.",
  );
  assert(
    info.CFBundleIdentifier === config.ios.bundleIdentifier,
    "The built app has an unexpected bundle identifier.",
  );
  assert(
    info.CFBundleShortVersionString === config.version,
    "The built app version does not match the Expo configuration.",
  );
  assert(
    info.CFBundleVersion === config.ios.buildNumber,
    "The built app build number does not match the Expo configuration.",
  );
  assert(
    fs.existsSync(path.join(app, "main.jsbundle")),
    "The Release app is missing its offline JavaScript bundle.",
  );
  const architectures = capture("/usr/bin/lipo", [
    "-archs",
    path.join(app, info.CFBundleExecutable),
  ]).split(/\s+/);
  const version = String(info.CFBundleShortVersionString).replace(
    /[^a-z0-9._-]/gi,
    "_",
  );
  const artifact = `jingkan-ios-simulator-v${version}.app.zip`;
  const zip = path.join(output, artifact);
  run("/usr/bin/ditto", [
    "-c",
    "-k",
    "--sequesterRsrc",
    "--keepParent",
    app,
    zip,
  ]);
  const sha256 = createHash("sha256")
    .update(fs.readFileSync(zip))
    .digest("hex");
  fs.writeFileSync(path.join(output, "SHA256SUMS"), `${sha256}  ${artifact}\n`);
  fs.writeFileSync(
    path.join(output, "BUILD_INFO.json"),
    `${JSON.stringify(
      {
        platform: "iOS Simulator",
        configuration: "Release",
        codeSigningAllowed: false,
        bundleIdentifier: info.CFBundleIdentifier,
        version: info.CFBundleShortVersionString,
        buildNumber: info.CFBundleVersion,
        architectures,
        xcode,
        cocoaPods,
        node: process.version,
        commit: capture("git", ["rev-parse", "HEAD"]),
        builtAt: new Date().toISOString(),
        artifact,
        sha256,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`iOS Simulator app saved to ${path.relative(root, zip)}`);
}

try {
  main();
} catch (error) {
  console.error(`iOS simulator build failed: ${error.message}`);
  if (error.stderr) console.error(String(error.stderr).trim());
  process.exitCode = 1;
}
