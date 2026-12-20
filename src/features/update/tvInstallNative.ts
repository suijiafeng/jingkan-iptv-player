import Constants from "expo-constants";
import * as DocumentPicker from "expo-document-picker";
import { DeviceEventEmitter, NativeModules } from "react-native";
import { t } from "../../i18n/core";
import type { UpdateNative } from "./appUpdateController";
import { appUpdateNative } from "./appUpdateNative";
import type { SavedTvApk, TvInstallIO } from "./tvInstallController";
import { fetchUpdateManifest } from "./updateIO";
import type { NearbyTv } from "./tvTarget";

function installer() {
  return NativeModules.JingkanTvInstaller as {
    install(token: string, address: string, port: number): Promise<void>;
    discover(): Promise<NearbyTv[]>;
    stopDiscovery(): void;
    getSavedApk(): Promise<SavedTvApk | null>;
    prepareImport(id: string, uri: string): Promise<void>;
    cancelImport(id: string): void;
    commitImport(id: string): Promise<SavedTvApk>;
    saveDownload(id: string): Promise<SavedTvApk>;
    clearSavedApk(): Promise<void>;
  };
}

export const tvDiscovery = {
  discover: async () => installer().discover(),
  stop: () => installer().stopDiscovery(),
};

export const tvInstallNative: TvInstallIO = {
  getSavedApk: async () => installer().getSavedApk(),
  saveDownload: async (id) => installer().saveDownload(id),
  clearSavedApk: async () => installer().clearSavedApk(),
  async pickApk() {
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        "application/vnd.android.package-archive",
        "application/octet-stream",
      ],
      multiple: false,
      copyToCacheDirectory: false,
    });
    if (result.canceled) return null;
    return result.assets[0].uri;
  },
  prepareImport: async (id, uri) => installer().prepareImport(id, uri),
  commitImport: async (id) => installer().commitImport(id),
  cancelImport(id) {
    try {
      installer().cancelImport(id);
    } catch {
      // A detached native host will discard the temporary file on shutdown.
    }
  },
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
    const listener = DeviceEventEmitter.addListener(
      "JingkanTvInstallStarted",
      (token: string) => {
        if (token === id) onTransfer();
      },
    );
    try {
      await installer().install(id, ip, port);
    } finally {
      listener.remove();
    }
  },
};
