const {
  AndroidConfig,
  withAndroidManifest,
  withMainActivity,
} = require("expo/config-plugins");

function finishOnConfirmedExit(contents) {
  const signature =
    /^([ \t]+)override fun invokeDefaultOnBackPressed\(\) \{/m.exec(contents);
  if (!signature)
    throw new Error(
      "TV MainActivity has no invokeDefaultOnBackPressed override",
    );

  const [header, indent] = signature;
  const body = contents.slice(signature.index + header.length);
  const newline = body.startsWith("\r\n") ? "\r\n" : "\n";
  const lines = body.split(newline);
  const end = lines.findIndex((line) => line.trimEnd() === `${indent}}`);
  if (
    lines[0] ||
    end === -1 ||
    lines
      .slice(1, end)
      .some((line) => line.trim() && !line.startsWith(`${indent} `))
  )
    throw new Error("TV MainActivity has an unexpected back method body");

  const comment = `${indent}// JavaScript confirms exit before invoking this default action.${newline}`;
  let prefix = contents.slice(0, signature.index);
  const lastDocStart = prefix.lastIndexOf(`${newline}${indent}/**`);
  if (lastDocStart >= 0) {
    const lastDoc = prefix.slice(lastDocStart + newline.length);
    if (
      lastDoc.includes("Align the back button behavior") &&
      lastDoc.indexOf("*/") === lastDoc.length - newline.length - 2
    )
      prefix = prefix.slice(0, lastDocStart + newline.length);
  }

  const method = [
    header,
    `${indent}  finish()`,
    `${indent}}`,
    ...lines.slice(end + 1),
  ].join(newline);
  return `${prefix}${prefix.endsWith(comment) ? "" : comment}${method}`;
}

module.exports = (config) => {
  config = withAndroidManifest(config, (config) => {
    // The TV config plugin removes the manifest's default orientation.
    const activity = AndroidConfig.Manifest.getMainActivity(config.modResults);
    if (!activity) throw new Error("TV build is missing its main activity");
    activity.$["android:screenOrientation"] = "landscape";
    return config;
  });
  return withMainActivity(config, (config) => {
    if (config.modResults.language !== "kt")
      throw new Error("TV build requires a Kotlin MainActivity");
    config.modResults.contents = finishOnConfirmedExit(
      config.modResults.contents,
    );
    return config;
  });
};
