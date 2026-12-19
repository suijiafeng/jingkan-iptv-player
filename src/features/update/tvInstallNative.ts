import Constants from "expo-constants";
import { DeviceEventEmitter, NativeModules } from "react-native";
import { t } from "../../i18n/core";
import type { UpdateNative } from "./appUpdateController";
import { appUpdateNative } from "./appUpdateNative";
import type { TvInstallIO } from "./tvInstallController";
import { fetchUpdateManifest } from "./updateIO";

export const tvInstallNative: TvInstallIO = {
  fetchManifest(signal) {
    const endpoint: unknown =
      Constants.expoConfig?.extra?.jingkanUpdateEndpoint;
    return fetchUpdateManifest(
      typeof endpoint === "string" ? endpoint : "",
      signal,
    );
  },
  async download(release) {
    const updater = NativeModules.JingkanAppUpdate as {
      startTvDownload: UpdateNative["startDownload"];
    };
    return updater.startTvDownload({
      packageName: release.package,
      apkUrl: release.apkUrl,
      versionCode: release.versionCode,
      sha256: release.sha256,
      sizeBytes: release.sizeBytes,
      title: t("tvInstall.title"),
      description: t("tvInstall.downloading"),
    });
  },
  getDownload: appUpdateNative.getDownload,
  verifyDownload: appUpdateNative.verifyDownload,
  cancelDownload: appUpdateNative.cancelDownload,
  async install(id, ip, port, onTransfer) {
    const installer = NativeModules.JingkanTvInstaller as {
      install(token: string, address: string, port: number): Promise<void>;
    };
    const listener = DeviceEventEmitter.addListener(
      "JingkanTvInstallStarted",
      (token: string) => {
        if (token === id) onTransfer();
      },
    );
    try {
      await installer.install(id, ip, port);
    } finally {
      listener.remove();
    }
  },
};
