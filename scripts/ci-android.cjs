const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");

const root = path.dirname(require.resolve("../package.json"));
const targets = {
  phone: { package: "com.jingkan.personal", abis: ["arm64-v8a"], tv: false },
  tv: {
    package: "com.jingkan.television",
    abis: ["armeabi-v7a", "arm64-v8a"],
    tv: true,
  },
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const decodeProperty = (value) =>
  value.replace(/\\u([0-9a-fA-F]{4})|\\(.)/g, (_match, unicode, escaped) =>
    unicode
      ? String.fromCharCode(Number.parseInt(unicode, 16))
      : ({ n: "\n", r: "\r", t: "\t", f: "\f" }[escaped] ?? escaped),
  );

function signingEnvironment() {
  const propertiesPath = path.join(
    process.env.GRADLE_USER_HOME || path.join(os.homedir(), ".gradle"),
    "gradle.properties",
  );
  const properties = fs.existsSync(propertiesPath)
    ? fs.readFileSync(propertiesPath, "utf8")
    : "";
  const environment = {};
  for (const suffix of [
    "STORE_FILE",
    "STORE_PASSWORD",
    "KEY_ALIAS",
    "KEY_PASSWORD",
  ]) {
    const name = `JINGKAN_UPLOAD_${suffix}`;
    // Match the existing plugin: Gradle user properties precede environment
    // variables. The repository's signing helper escapes special characters.
    const match = new RegExp(`^\\s*${name}\\s*[=:]\\s*(.*)$`, "m").exec(
      properties,
    );
    const value = match ? decodeProperty(match[1].trim()) : process.env[name];
    assert(value, `Missing release signing setting: ${name}`);
    environment[name] = value;
  }
  assert(
    path.isAbsolute(environment.JINGKAN_UPLOAD_STORE_FILE) &&
      fs.existsSync(environment.JINGKAN_UPLOAD_STORE_FILE),
    "JINGKAN_UPLOAD_STORE_FILE must point to the existing absolute key path.",
  );
  return environment;
}

function main() {
  // Reject invalid input before loading Expo, touching android/, or reading keys.
  const targetName = process.argv[2];
  assert(
    process.argv.length === 3 && Object.hasOwn(targets, targetName),
    "Usage: node scripts/ci-android.cjs phone|tv",
  );
  const target = targets[targetName];
  const [major, minor] = process.versions.node.split(".").map(Number);
  assert(
    major > 24 || (major === 24 && minor >= 13),
    "Node >=24.13.0 is required.",
  );
  const environment = {
    ...process.env,
    ...signingEnvironment(),
    EXPO_TV: target.tv ? "1" : "0",
    EXPO_TV_QA: "0",
    EXPO_NO_GIT_STATUS: "1",
  };
  const capture = (command, parameters, options = {}) => {
    try {
      return execFileSync(command, parameters, {
        cwd: root,
        env: environment,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        ...options,
      });
    } catch {
      throw new Error(
        `${path.basename(command)} failed while checking build configuration or artifacts.`,
      );
    }
  };
  const run = (command, parameters, cwd = root) => {
    console.log(`Running ${path.basename(command)} ${parameters.join(" ")}`);
    try {
      execFileSync(command, parameters, {
        cwd,
        env: environment,
        stdio: "inherit",
      });
    } catch {
      throw new Error(
        `${path.basename(command)} failed; see the build output above.`,
      );
    }
  };
  const expo = path.join(root, "node_modules/expo/bin/cli");
  assert(fs.existsSync(expo), "Dependencies are missing; run npm ci first.");
  const config = JSON.parse(
    capture(process.execPath, [expo, "config", "--type", "public", "--json"]),
  );
  assert(
    config.android?.package === target.package,
    "Unexpected Android application ID.",
  );
  assert(
    (config.extra?.jingkanAndroidTv === true) === target.tv,
    "Expo selected the wrong phone/TV entry point.",
  );
  assert(
    typeof config.version === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(config.version),
    "Missing or unsafe application version.",
  );
  assert(
    Number.isSafeInteger(config.android.versionCode) &&
      config.android.versionCode > 0,
    "Android versionCode must be a positive integer.",
  );
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(os.homedir(), "Library/Android/sdk");
  const buildToolsRoot = path.join(sdk, "build-tools");
  assert(
    fs.existsSync(buildToolsRoot),
    "Android SDK build-tools were not found.",
  );
  const versions = fs
    .readdirSync(buildToolsRoot)
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort((left, right) => left.localeCompare(right, "en", { numeric: true }));
  assert(
    versions.length,
    "No stable Android build-tools installation was found.",
  );
  const buildTools = path.join(buildToolsRoot, versions.at(-1));
  const aapt = path.join(buildTools, "aapt2");
  const signer = path.join(buildTools, "apksigner");
  for (const tool of [aapt, signer])
    assert(fs.existsSync(tool), `Missing Android tool: ${path.basename(tool)}`);

  let expectedCertificate;
  let stagedApk;
  try {
    const certificate = capture(
      "keytool",
      [
        "-exportcert",
        "-keystore",
        environment.JINGKAN_UPLOAD_STORE_FILE,
        "-alias",
        environment.JINGKAN_UPLOAD_KEY_ALIAS,
        "-storepass:env",
        "JINGKAN_UPLOAD_STORE_PASSWORD",
      ],
      { encoding: null },
    );
    expectedCertificate = createHash("sha256")
      .update(certificate)
      .digest("hex");
  } catch {
    throw new Error(
      "Cannot read the configured signing certificate; check the existing key and signing settings.",
    );
  }

  const lock = path.join(root, ".expo/jingkan-ci-android.lock");
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  assert(
    !fs.existsSync(path.join(root, ".expo/jingkan-release.lock")),
    "Another release build is running in this checkout.",
  );
  try {
    fs.mkdirSync(lock);
  } catch {
    throw new Error(
      "Another Android CI build owns this checkout; use separate worktrees for phone and TV.",
    );
  }
  try {
    const versionFiles = [
      "app.json",
      "app.config.js",
      "package.json",
      "package-lock.json",
    ];
    const before = versionFiles.map((name) =>
      fs.readFileSync(path.join(root, name)),
    );
    run(process.execPath, [
      expo,
      "prebuild",
      "--platform",
      "android",
      "--clean",
      "--no-install",
      "--skip-dependency-update",
      "react,react-native",
    ]);
    run(
      "./gradlew",
      [
        ":app:assembleRelease",
        "--console=plain",
        `-PreactNativeArchitectures=${target.abis.join(",")}`,
        "-PjingkanRequireReleaseKey=true",
      ],
      path.join(root, "android"),
    );
    versionFiles.forEach((name, index) =>
      assert(
        before[index].equals(fs.readFileSync(path.join(root, name))),
        `Build unexpectedly changed ${name}.`,
      ),
    );

    const output = path.join(root, "dist/android", targetName);
    fs.mkdirSync(output, { recursive: true });
    const filename = `jingkan-android-${targetName}-v${config.version}-code${config.android.versionCode}-${target.abis.join("_")}.apk`;
    const finalApk = path.join(output, filename);
    const apk = `${finalApk}.verifying`;
    stagedApk = apk;
    // Verify an immutable copy, rather than a Gradle output another command
    // could replace between validation and upload.
    fs.copyFileSync(
      path.join(root, "android/app/build/outputs/apk/release/app-release.apk"),
      apk,
    );
    let signature;
    try {
      signature = capture(signer, [
        "verify",
        "--verbose",
        "--print-certs",
        apk,
      ]);
    } catch {
      throw new Error("APK signature verification failed.");
    }
    assert(
      !/CN=Android Debug/i.test(signature),
      "A debug signing certificate cannot be used for release artifacts.",
    );
    // Build-tools 37 labels scheme signers "V2 Signer:"; older releases use
    // "Signer #1". A certificate may be repeated for multiple signature schemes.
    const certificates = [
      ...new Set(
        [
          ...signature.matchAll(
            /^(?:Signer #\d+|V\d+(?:\.\d+)? Signer(?: #\d+)?):? certificate SHA-256 digest:\s*([0-9a-f:]+)\s*$/gim,
          ),
        ].map((match) => match[1].replace(/:/g, "").toLowerCase()),
      ),
    ];
    assert(
      /Number of signers:\s*1\b/.test(signature) &&
        certificates.length === 1 &&
        certificates[0] === expectedCertificate,
      "APK certificate differs from the configured release key.",
    );
    const badging = capture(aapt, ["dump", "badging", apk]);
    assert(
      badging.includes(`name='${target.package}'`) &&
        badging.includes(`versionName='${config.version}'`) &&
        badging.includes(`versionCode='${config.android.versionCode}'`),
      "APK package or version does not match the selected Expo configuration.",
    );
    assert(
      !/^application-debuggable/m.test(badging),
      "Release APK is debuggable.",
    );
    const abiLine = /^native-code:\s*(.*)$/m.exec(badging)?.[1] || "";
    const actualAbis = [...abiLine.matchAll(/'([^']+)'/g)]
      .map((match) => match[1])
      .sort();
    assert(
      JSON.stringify(actualAbis) === JSON.stringify([...target.abis].sort()),
      "APK native ABIs do not match the selected target.",
    );
    const manifest = capture(aapt, [
      "dump",
      "xmltree",
      apk,
      "--file",
      "AndroidManifest.xml",
    ]);
    assert(
      manifest.includes("android.intent.category.LEANBACK_LAUNCHER") ===
        target.tv,
      "APK launcher configuration does not match phone/TV.",
    );
    const entries = capture("jar", ["tf", apk]).split(/\r?\n/);
    assert(
      entries.includes("assets/index.android.bundle"),
      "APK is missing its offline JavaScript bundle.",
    );
    const checksum = createHash("sha256")
      .update(fs.readFileSync(apk))
      .digest("hex");
    const info = {
      target: targetName,
      package: target.package,
      version: config.version,
      versionCode: config.android.versionCode,
      minSdkVersion: Number(/^(?:sdkVersion|minSdkVersion):'(\d+)'/m.exec(badging)?.[1]),
      abis: actualAbis,
      certificateSha256: expectedCertificate,
      sha256: checksum,
      commit: capture("git", ["rev-parse", "HEAD"]).trim(),
      filename,
    };
    assert(Number.isSafeInteger(info.minSdkVersion) && info.minSdkVersion > 0,
      "APK minimum Android SDK could not be verified.");
    fs.renameSync(apk, finalApk);
    stagedApk = undefined;
    fs.writeFileSync(`${finalApk}.sha256`, `${checksum}  ${filename}\n`);
    fs.writeFileSync(
      path.join(output, "BUILD_INFO.json"),
      `${JSON.stringify(info, null, 2)}\n`,
    );
    console.log(
      `Verified ${path.relative(root, finalApk)}\nSHA256 ${checksum}`,
    );
  } finally {
    if (stagedApk) fs.rmSync(stagedApk, { force: true });
    fs.rmdirSync(lock);
  }
}

try {
  main();
} catch (error) {
  // Do not print child-process arguments: they may identify signing settings.
  console.error(
    error instanceof Error
      ? error.message
      : "Android build failed; check the selected target, SDK and signing configuration.",
  );
  process.exitCode = 1;
}
