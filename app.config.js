/* global __dirname */
const fs = require("node:fs");
const path = require("node:path");
const { automaticVersions } = require("./scripts/auto-version.cjs");

module.exports = ({ config }) => {
  const teamId = process.env.EXPO_IOS_TEAM_ID?.trim();
  const bundleIdentifier = process.env.EXPO_IOS_BUNDLE_IDENTIFIER?.trim();
  const isTV = ["1", "true"].includes(process.env.EXPO_TV);
  const isTvQA = isTV && process.env.EXPO_TV_QA === "1";
  const tvName = isTvQA ? "静看电视版测试" : "静看电视版";
  const locales = Object.fromEntries(
    fs
      .readdirSync(path.join(__dirname, "locales"))
      .filter((file) => file.endsWith(".json"))
      .sort()
      .map((file) => {
        const locale = path.basename(file, ".json");
        if (!isTV) return [locale, `./locales/${file}`];
        const strings = JSON.parse(
          fs.readFileSync(path.join(__dirname, "locales", file), "utf8"),
        );
        let name = isTvQA ? "Jingkan TV (QA)" : "Jingkan TV";
        if (locale === "zh-Hans") name = tvName;
        if (locale === "zh-Hant")
          name = isTvQA ? "靜看電視版測試" : "靜看電視版";
        return [
          locale,
          { ...strings, android: { ...strings.android, app_name: name } },
        ];
      }),
  );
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
          name: tvName,
          version: versions?.tv.version ?? config.version,
          scheme: isTvQA ? "jingkan-tv-qa" : "jingkan-tv",
          orientation: "landscape",
          icon: "./assets/tv-icon.png",
          android: {
            ...config.android,
            package: isTvQA
              ? "com.jingkan.television.qa"
              : "com.jingkan.television",
            versionCode: versions?.tv.versionCode ?? 84,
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
            "./plugins/withTvTransfer",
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
