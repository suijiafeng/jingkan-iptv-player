/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const { automaticVersions } = require("./scripts/auto-version.cjs");

module.exports = ({ config }) => {
  const locales = Object.fromEntries(
    fs
      .readdirSync(path.join(__dirname, "locales"))
      .filter((file) => file.endsWith(".json"))
      .sort()
      .map((file) => [path.basename(file, ".json"), `./locales/${file}`]),
  );
  const teamId = process.env.EXPO_IOS_TEAM_ID?.trim();
  const bundleIdentifier = process.env.EXPO_IOS_BUNDLE_IDENTIFIER?.trim();
  const isTV = ["1", "true"].includes(process.env.EXPO_TV);
  const isTvQA = isTV && process.env.EXPO_TV_QA === "1";
  const versions = automaticVersions();
  const updateEndpoint =
    process.env.JINGKAN_UPDATE_ENDPOINT === undefined
      ? "https://github.com/suijiafeng/jingkan-releases/releases/latest/download/update-manifest.json"
      : process.env.JINGKAN_UPDATE_ENDPOINT.trim();
  const extra = { ...config.extra, jingkanUpdateEndpoint: updateEndpoint };
  const plugins = [...config.plugins, "./plugins/withAppUpdate"];

  return {
    ...config,
    locales,
    ...(versions
      ? {
          version: versions.phone.version,
          android: {
            ...config.android,
            versionCode: versions.phone.versionCode,
          },
        }
      : {}),
    extra,
    plugins,
    ...(isTV
      ? {
          name: isTvQA ? "静看电视版测试" : "静看电视版",
          version: versions?.tv.version ?? config.version,
          scheme: isTvQA ? "jingkan-tv-qa" : "jingkan-tv",
          orientation: "landscape",
          icon: "./assets/tv-icon.png",
          android: {
            ...config.android,
            package: isTvQA
              ? "com.jingkan.television.qa"
              : "com.jingkan.television",
            versionCode: versions?.tv.versionCode ?? 69,
            adaptiveIcon: {
              ...config.android.adaptiveIcon,
              foregroundImage: "./assets/tv-adaptive-icon.png",
              monochromeImage: "./assets/tv-adaptive-icon.png",
            },
          },
          extra: { ...extra, jingkanAndroidTv: true },
          plugins: [
            ...plugins,
            "./plugins/withTvLandscape",
            "./plugins/withTvAudio",
            [
              "@react-native-tvos/config-tv",
              { androidTVBanner: "./assets/tv-banner.png" },
            ],
          ],
        }
      : {}),
    ios: {
      ...config.ios,
      infoPlist: {
        ...config.ios.infoPlist,
        CFBundleLocalizations: Object.keys(locales),
      },
      ...(versions ? { buildNumber: versions.ios.buildNumber } : {}),
      ...(teamId ? { appleTeamId: teamId } : {}),
      ...(bundleIdentifier ? { bundleIdentifier } : {}),
    },
  };
};
