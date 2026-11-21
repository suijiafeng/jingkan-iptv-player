module.exports = ({ config }) => {
  const teamId = process.env.EXPO_IOS_TEAM_ID?.trim();
  const bundleIdentifier = process.env.EXPO_IOS_BUNDLE_IDENTIFIER?.trim();
  const isTV = ["1", "true"].includes(process.env.EXPO_TV);
  const isTvQA = isTV && process.env.EXPO_TV_QA === "1";

  return {
    ...config,
    ...(isTV
      ? {
          name: isTvQA ? "静看电视版测试" : "静看电视版",
          version: "1.1.7",
          scheme: isTvQA ? "jingkan-tv-qa" : "jingkan-tv",
          orientation: "landscape",
          icon: "./assets/tv-icon.png",
          android: {
            ...config.android,
            package: isTvQA
              ? "com.jingkan.television.qa"
              : "com.jingkan.television",
            versionCode: 15,
            adaptiveIcon: {
              ...config.android.adaptiveIcon,
              foregroundImage: "./assets/tv-adaptive-icon.png",
              monochromeImage: "./assets/tv-adaptive-icon.png",
            },
          },
          extra: { ...config.extra, jingkanAndroidTv: true },
          plugins: [
            ...config.plugins,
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
      ...(teamId ? { appleTeamId: teamId } : {}),
      ...(bundleIdentifier ? { bundleIdentifier } : {}),
    },
  };
};
