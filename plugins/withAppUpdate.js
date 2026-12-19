/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const {
  AndroidConfig,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainApplication,
} = require("expo/config-plugins");

const FILES = [
  "AppUpdateModule.kt",
  "AppUpdatePolicy.kt",
  "AppUpdateDelta.kt",
  "DiagnosticsModule.kt",
];
const PHONE = "com.jingkan.personal";
const PHONE_FILES = ["TvInstallerModule.kt", "TvApkStore.kt", "TvDiscovery.kt"];
const DADB = "implementation('dev.mobile:dadb:2.0.0')";

function addTvInstallerDependency(contents) {
  if (contents.includes(DADB)) return contents;
  const block = /^dependencies \{\r?$/m;
  if (!block.test(contents))
    throw new Error("TV installer requires the Android app dependencies block");
  return contents.replace(block, (line) => `${line}\n    ${DADB}`);
}
const PATHS = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
  <files-path name="verified_updates" path="app-updates/" />
  <cache-path name="diagnostic_reports" path="diagnostic-reports/" />
</paths>
`;

function registerUpdatePackage(contents, phone = false) {
  const match = /^([ \t]+)PackageList\(this\)\.packages\.apply \{\r?$/m.exec(
    contents,
  );
  if (!match)
    throw new Error(
      "App update requires the expected MainApplication PackageList",
    );
  const [header, indent] = match;
  const start = match.index + header.length;
  const newline = header.endsWith("\r") ? "\r\n" : "\n";
  const lines = contents.slice(start + 1).split(newline);
  const end = lines.indexOf(`${indent}}`);
  if (
    end < 0 ||
    lines
      .slice(0, end)
      .some((line) => line.trim() && !line.startsWith(`${indent}  `))
  )
    throw new Error("App update requires the expected PackageList body");
  const registrations = ["add(JingkanAppUpdatePackage())"];
  if (phone) registrations.push("add(JingkanTvInstallerPackage())");
  const missing = registrations
    .filter((entry) => !lines.slice(0, end).some((line) => line.trim() === entry))
    .map((entry) => `${indent}  ${entry}`);
  return contents.slice(0, start + 1) + [...missing, ...lines].join(newline);
}

function configureManifest(manifest, packageName) {
  AndroidConfig.Permissions.ensurePermission(
    manifest,
    "android.permission.INTERNET",
  );
  AndroidConfig.Permissions.ensurePermission(
    manifest,
    "android.permission.REQUEST_INSTALL_PACKAGES",
  );
  const application =
    AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const authority = `${packageName}.jingkan.update.files`;
  const name = `${packageName}.JingkanUpdateFileProvider`;
  const providers = application.provider || [];
  const matches = providers.filter(
    (provider) =>
      provider.$?.["android:authorities"] === authority ||
      provider.$?.["android:name"] === name,
  );
  if (
    matches.length > 1 ||
    (matches.length &&
      (matches[0].$["android:authorities"] !== authority ||
        matches[0].$["android:name"] !== name))
  )
    throw new Error(
      "App update FileProvider conflicts with an existing provider",
    );
  const provider = {
    $: {
      "android:name": name,
      "android:authorities": authority,
      "android:exported": "false",
      "android:grantUriPermissions": "true",
    },
    "meta-data": [
      {
        $: {
          "android:name": "android.support.FILE_PROVIDER_PATHS",
          "android:resource": "@xml/jingkan_update_paths",
        },
      },
    ],
  };
  application.provider = [
    ...providers.filter((item) => item !== matches[0]),
    provider,
  ];
  return manifest;
}

module.exports = (config) => {
  if (AndroidConfig.Package.getPackage(config) === PHONE) {
    config = withAppBuildGradle(config, (config) => {
      config.modResults.contents = addTvInstallerDependency(config.modResults.contents);
      return config;
    });
  }
  config = withAndroidManifest(config, (config) => {
    const packageName = AndroidConfig.Package.getPackage(config);
    if (!packageName)
      throw new Error("App update requires an Android package name");
    config.modResults = configureManifest(config.modResults, packageName);
    return config;
  });
  config = withMainApplication(config, (config) => {
    if (config.modResults.language !== "kt")
      throw new Error("App update requires a Kotlin MainApplication");
    config.modResults.contents = registerUpdatePackage(
      config.modResults.contents,
      AndroidConfig.Package.getPackage(config) === PHONE,
    );
    const startup = "    super.onCreate()";
    const install = "    runCatching { DiagnosticLog.install(this) }";
    if (!config.modResults.contents.includes(install)) {
      if (config.modResults.contents.split(startup).length !== 2)
        throw new Error(
          "Diagnostics requires the expected MainApplication onCreate",
        );
      config.modResults.contents = config.modResults.contents.replace(
        startup,
        `${startup}\n${install}`,
      );
    }
    return config;
  });
  return withDangerousMod(config, [
    "android",
    (config) => {
      const packageName = AndroidConfig.Package.getPackage(config);
      if (!packageName || !/^[a-zA-Z_]\w*(\.[a-zA-Z_]\w*)+$/.test(packageName))
        throw new Error("App update requires a valid Android package name");
      const root = config.modRequest.platformProjectRoot;
      const target = path.join(
        root,
        "app/src/main/java",
        ...packageName.split("."),
      );
      const xml = path.join(root, "app/src/main/res/xml");
      fs.mkdirSync(target, { recursive: true });
      fs.mkdirSync(xml, { recursive: true });
      const files = packageName === PHONE ? [...FILES, ...PHONE_FILES] : FILES;
      if (packageName === PHONE) {
        const notices = path.join(root, "app/src/main/assets/licenses");
        fs.mkdirSync(notices, { recursive: true });
        fs.copyFileSync(
          path.join(__dirname, "android/Dadb.LICENSE.txt"),
          path.join(notices, "Dadb.LICENSE.txt"),
        );
      }
      for (const file of files) {
        const template = fs.readFileSync(
          path.join(__dirname, "android", file),
          "utf8",
        );
        fs.writeFileSync(
          path.join(target, file),
          `package ${packageName}\n\n${template}`,
        );
      }
      fs.writeFileSync(path.join(xml, "jingkan_update_paths.xml"), PATHS);
      return config;
    },
  ]);
};

module.exports.registerUpdatePackage = registerUpdatePackage;
module.exports.addTvInstallerDependency = addTvInstallerDependency;
module.exports.configureManifest = configureManifest;
module.exports.PATHS = PATHS;
