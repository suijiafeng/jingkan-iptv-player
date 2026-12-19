import { NativeModules } from "react-native";
import type { UpdateNative } from "./appUpdateController";
import { AppUpdateError } from "./updateManifest";

function bridge(): UpdateNative {
  const native = NativeModules.JingkanAppUpdate as UpdateNative | undefined;
  if (!native) throw new AppUpdateError("native");
  return native;
}

export const appUpdateNative: UpdateNative = {
  getInstalledInfo: async () => bridge().getInstalledInfo(),
  startDownload: async (options) => bridge().startDownload(options),
  getDownload: async (id) => bridge().getDownload(id),
  verifyDownload: async (id) => bridge().verifyDownload(id),
  cancelDownload: async (id) => bridge().cancelDownload(id),
  openInstallSettings: async () => bridge().openInstallSettings(),
  installDownload: async (id, askInstaller) =>
    bridge().installDownload(id, askInstaller),
};
