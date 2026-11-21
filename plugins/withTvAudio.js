/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require("expo/config-plugins");

const MODULE_FILE = "TvAudioModule.kt";
const AUDIO_PERMISSION = "android.permission.MODIFY_AUDIO_SETTINGS";

function registerAudioPackage(contents) {
  const packageList =
    /^([ \t]+)PackageList\(this\)\.packages\.apply \{\r?$/m.exec(contents);
  if (!packageList)
    throw new Error("TV MainApplication has an unexpected PackageList");

  const [header, indent] = packageList;
  const start = packageList.index + header.length;
  const newline = header.endsWith("\r") ? "\r\n" : "\n";
  const lines = contents.slice(start + 1).split(newline);
  const end = lines.indexOf(`${indent}}`);
  if (
    end < 0 ||
    lines
      .slice(0, end)
      .some((line) => line.trim() && !line.startsWith(`${indent}  `))
  )
    throw new Error("TV MainApplication has an unexpected PackageList body");
  if (
    lines.slice(0, end).some((line) => line.trim() === "add(TvAudioPackage())")
  )
    return contents;

  return `${contents.slice(0, start + 1)}${indent}  add(TvAudioPackage())${newline}${lines.join(newline)}`;
}

module.exports = (config) => {
  config = withAndroidManifest(config, (config) => {
    AndroidConfig.Permissions.ensurePermission(
      config.modResults,
      AUDIO_PERMISSION,
    );
    return config;
  });
  config = withMainApplication(config, (config) => {
    if (config.modResults.language !== "kt")
      throw new Error("TV build requires a Kotlin MainApplication");
    config.modResults.contents = registerAudioPackage(
      config.modResults.contents,
    );
    return config;
  });
  return withDangerousMod(config, [
    "android",
    (config) => {
      const packageName = AndroidConfig.Package.getPackage(config);
      if (!packageName)
        throw new Error("TV build requires an Android package name");
      const target = path.join(
        config.modRequest.platformProjectRoot,
        "app/src/main/java",
        ...packageName.split("."),
      );
      const template = fs.readFileSync(
        path.join(__dirname, "tv", MODULE_FILE),
        "utf8",
      );
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(
        path.join(target, MODULE_FILE),
        `package ${packageName}\n\n${template}`,
      );
      return config;
    },
  ]);
};
