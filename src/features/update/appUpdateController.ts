import { abortableDelay } from "../../lib/abort";
import { t } from "../../i18n/core";
import { zhHans } from "../../i18n/zhHans";
import {
  AppUpdateError,
  newerRelease,
  parseAppRelease,
  type AppRelease,
  type InstalledApp,
  type UpdateTarget,
} from "./updateManifest";

export interface UpdateNative {
  getInstalledInfo(): Promise<InstalledApp>;
  startDownload(options: {
    apkUrl: string;
    sha256: string;
    sizeBytes: number;
    versionCode: number;
    packageName: string;
    patchUrl?: string;
    patchSizeBytes?: number;
    patchSha256?: string;
    baseSha256?: string;
    baseVersionCode?: number;
    title?: string;
    description?: string;
  }): Promise<string>;
  getDownload(id: string): Promise<{
    status: "pending" | "downloading" | "paused" | "complete" | "failed";
    downloadedBytes: number;
    totalBytes: number;
    reason?: string;
  }>;
  verifyDownload(id: string): Promise<void>;
  cancelDownload(id: string): Promise<void>;
  openInstallSettings(): Promise<void>;
  installDownload(id: string, askInstaller: boolean): Promise<void>;
}

type Phase =
  | "idle"
  | "checking"
  | "current"
  | "available"
  | "downloading"
  | "verifying"
  | "ready"
  | "permission"
  | "installing"
  | "installer"
  | "error";
export interface UpdateState {
  phase: Phase;
  installed?: InstalledApp;
  release?: AppRelease;
  publishedNotes?: Pick<AppRelease, "version" | "releaseNotes">;
  error?: string;
  retry?: "check" | "download" | "install";
  downloadedBytes: number;
  totalBytes: number;
}

function errorCode(error: unknown): string {
  if (error instanceof AppUpdateError) return error.code;
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  )
    return error.code;
  return "unknown";
}

/** One explicit update-page session. No startup checks, silent installs or app credentials. */
export class AppUpdateController {
  private state: UpdateState = {
    phase: "idle",
    downloadedBytes: 0,
    totalBytes: 0,
  };
  private readonly listeners = new Set<() => void>();
  private operation?: AbortController;
  private downloadId?: string;
  private disposed = false;
  private installerLaunched = false;
  private fullOnlySha256?: string;

  constructor(
    private readonly options: {
      target: UpdateTarget;
      native: UpdateNative;
      fetchManifest: (signal: AbortSignal) => Promise<unknown>;
      now?: () => number;
      delay?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
    },
  ) {}

  getSnapshot = () => this.state;
  activate() {
    this.disposed = false;
    if (
      ["checking", "downloading", "verifying", "installing"].includes(
        this.state.phase,
      )
    )
      this.set({ phase: "idle" });
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(patch: Partial<UpdateState>) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }
  private begin() {
    this.operation?.abort();
    const task = new AbortController();
    this.operation = task;
    return {
      signal: task.signal,
      current: () =>
        !this.disposed && this.operation === task && !task.signal.aborted,
    };
  }
  private async removeDownload() {
    const id = this.downloadId;
    this.downloadId = undefined;
    if (id) {
      try {
        await this.options.native.cancelDownload(id);
      } catch (error) {
        // A later retry must still be able to remove the job; never replace a newer ID.
        if (!this.downloadId) this.downloadId = id;
        throw error;
      }
    }
  }

  check = async () => {
    if (
      this.disposed ||
      ["checking", "downloading", "verifying", "installing"].includes(
        this.state.phase,
      )
    )
      return;
    const task = this.begin();
    this.set({
      phase: "checking",
      error: undefined,
      retry: undefined,
      release: undefined,
    });
    try {
      await this.removeDownload();
      const installed = await this.options.native.getInstalledInfo();
      if (!task.current()) return;
      this.set({ installed });
      const release = parseAppRelease(
        await this.options.fetchManifest(task.signal),
        this.options.target,
      );
      if (!task.current()) return;
      const newer = newerRelease(release, installed);
      this.set({
        phase: newer ? "available" : "current",
        release: newer ? release : undefined,
        downloadedBytes: 0,
        totalBytes: newer
          ? (this.deltaFor(release, installed)?.sizeBytes ?? release.sizeBytes)
          : 0,
        publishedNotes:
          release.versionCode >= installed.versionCode
            ? { version: release.version, releaseNotes: release.releaseNotes }
            : undefined,
      });
    } catch (error) {
      if (task.current())
        this.set({ phase: "error", error: errorCode(error), retry: "check" });
    }
  };

  private deltaFor(release: AppRelease, installed: InstalledApp) {
    if (
      installed.supportsDelta &&
      this.fullOnlySha256 !== release.sha256 &&
      release.delta?.baseVersionCode === installed.versionCode
    )
      return release.delta;
  }

  private plannedSize(release: AppRelease, installed?: InstalledApp) {
    return (
      (installed ? this.deltaFor(release, installed)?.sizeBytes : undefined) ??
      release.sizeBytes
    );
  }

  /** 补丁仍可重试时，额外提供完整包选项。 */
  get canSwitchToFull() {
    const { phase, retry, release, installed } = this.state;
    return (
      phase === "error" &&
      retry === "download" &&
      !!release &&
      !!installed &&
      !!this.deltaFor(release, installed)
    );
  }

  download = async (mode: "auto" | "full" = "auto") => {
    const release = this.state.release;
    if (
      this.disposed ||
      !release ||
      !["available", "error"].includes(this.state.phase)
    )
      return;
    if (mode === "full") this.fullOnlySha256 = release.sha256;
    const task = this.begin();
    this.set({
      phase: "downloading",
      downloadedBytes: 0,
      totalBytes: this.plannedSize(release, this.state.installed),
      error: undefined,
      retry: undefined,
    });
    let attemptingDelta = false;
    try {
      await this.removeDownload();
      if (!task.current()) return;
      const installed = await this.options.native.getInstalledInfo();
      if (!task.current()) return;
      if (!newerRelease(release, installed)) {
        this.set({ phase: "current", installed, release: undefined });
        return;
      }
      const delta = this.deltaFor(release, installed);
      attemptingDelta = !!delta;
      const transferSize = delta?.sizeBytes ?? release.sizeBytes;
      this.set({ totalBytes: transferSize });
      if (!task.current()) return;
      const id = await this.options.native.startDownload({
        apkUrl: release.apkUrl,
        sha256: release.sha256,
        sizeBytes: release.sizeBytes,
        versionCode: release.versionCode,
        packageName: release.package,
        ...(delta
          ? {
              patchUrl: delta.url,
              patchSizeBytes: delta.sizeBytes,
              patchSha256: delta.sha256,
              baseSha256: delta.baseSha256,
              baseVersionCode: delta.baseVersionCode,
            }
          : {}),
        title:
          this.options.target === "tv"
            ? zhHans["update.notificationTitle"]
            : t("update.notificationTitle"),
        description:
          this.options.target === "tv"
            ? zhHans["update.notificationDescription"]
            : t("update.notificationDescription"),
      });
      if (!task.current()) {
        await this.options.native.cancelDownload(id);
        return;
      }
      this.downloadId = id;
      this.installerLaunched = false;
      const now = this.options.now ?? Date.now;
      const started = now();
      let lastProgress = started;
      let bytes = 0;
      while (task.current()) {
        const progress = await this.options.native.getDownload(id);
        if (!task.current()) return;
        if (progress.status === "failed") {
          // DownloadManager also reports HTTP status codes in COLUMN_REASON.
          // A missing or denied patch should not be the default retry.
          const patchUnavailable =
            attemptingDelta &&
            ["400", "401", "403", "404", "410"].includes(progress.reason ?? "");
          throw new AppUpdateError(patchUnavailable ? "delta" : "download");
        }
        if (progress.downloadedBytes > transferSize)
          throw new AppUpdateError("E_UPDATE_SIZE");
        if (progress.downloadedBytes > bytes) lastProgress = now();
        bytes = Math.max(bytes, progress.downloadedBytes);
        this.set({ downloadedBytes: bytes });
        if (progress.status === "complete") break;
        if (now() - started > 15 * 60_000 || now() - lastProgress > 120_000)
          throw new AppUpdateError("download_timeout");
        await (this.options.delay ?? abortableDelay)(700, task.signal);
      }
      if (!task.current()) return;
      this.set({ phase: "verifying" });
      await this.options.native.verifyDownload(id);
      if (task.current())
        this.set({ phase: "ready", downloadedBytes: transferSize });
    } catch (error) {
      if (!task.current()) return;
      const code = errorCode(error);
      const transientTransferError =
        code === "download" || code === "download_timeout";
      const fallBackToFull = attemptingDelta && !transientTransferError;
      if (fallBackToFull) this.fullOnlySha256 = release.sha256;
      const failure = fallBackToFull ? "delta" : code;
      await this.removeDownload().catch(() => {});
      if (task.current())
        this.set({
          phase: "error",
          error: failure,
          retry: "download",
          ...(fallBackToFull
            ? { totalBytes: release.sizeBytes, downloadedBytes: 0 }
            : {}),
        });
    }
  };

  cancel = () => {
    if (this.disposed || this.state.phase === "installing") return;
    this.operation?.abort();
    this.operation = undefined;
    const release = this.state.release;
    this.set({
      phase: release ? "available" : "idle",
      error: undefined,
      retry: undefined,
      downloadedBytes: 0,
      ...(release
        ? { totalBytes: this.plannedSize(release, this.state.installed) }
        : {}),
    });
    void this.removeDownload().catch(() => {
      if (!this.operation)
        this.set({ phase: "error", error: "cancel", retry: "check" });
    });
  };

  refreshPermission = async () => {
    const { phase } = this.state;
    const returningFromTvInstaller =
      this.options.target === "tv" &&
      phase === "installer" &&
      !this.state.installed?.canInstall;
    if (this.disposed || (phase !== "permission" && !returningFromTvInstaller))
      return;
    const task = this.begin();
    try {
      const installed = await this.options.native.getInstalledInfo();
      if (task.current())
        this.set({
          installed,
          phase: installed.canInstall ? "ready" : "permission",
          error: undefined,
          retry: undefined,
        });
    } catch {
      if (task.current())
        this.set({ phase: "permission", error: "permission_status" });
    }
  };

  openSettings = async () => {
    if (this.disposed || this.state.phase !== "permission") return;
    const task = this.begin();
    this.set({ error: undefined });
    try {
      await this.options.native.openInstallSettings();
    } catch (error) {
      if (task.current()) this.set({ error: errorCode(error) });
    }
  };

  install = async (mode: "normal" | "system" = "normal") => {
    // Only the TV permission panel offers a separate, user-initiated system prompt.
    if (this.disposed || !this.downloadId) return;
    const askInstaller = mode === "system";
    if (askInstaller) {
      if (this.options.target !== "tv" || this.state.phase !== "permission")
        return;
    } else if (!["ready", "installer", "error"].includes(this.state.phase)) return;
    const task = this.begin();
    this.set({ phase: "installing", error: undefined, retry: undefined });
    try {
      const installed = await this.options.native.getInstalledInfo();
      if (!task.current()) return;
      if (this.state.release && !newerRelease(this.state.release, installed)) {
        await this.removeDownload();
        if (task.current())
          this.set({ phase: "current", installed, release: undefined });
        return;
      }
      if (!installed.canInstall && !askInstaller) {
        this.set({ phase: "permission", installed });
        if (this.options.target === "phone") await this.openSettings();
        return;
      }
      await this.options.native.installDownload(
        this.downloadId,
        askInstaller && !installed.canInstall,
      );
      this.installerLaunched = true;
      if (task.current()) this.set({ phase: "installer", installed });
    } catch (error) {
      const code = errorCode(error);
      const redownload = [
        "E_UPDATE_HASH",
        "E_UPDATE_SIZE",
        "E_UPDATE_PACKAGE",
        "E_UPDATE_VERSION",
        "E_UPDATE_SIGNATURE",
        "E_UPDATE_MISSING",
        "E_UPDATE_CANCELLED",
        "E_UPDATE_ANDROID_VERSION",
        "E_UPDATE_ABI",
      ].includes(code);
      if (task.current() && redownload)
        await this.removeDownload().catch(() => {});
      if (task.current())
        this.set({
          phase:
            code === "E_UPDATE_PERMISSION" || (askInstaller && !redownload)
              ? "permission"
              : "error",
          error: code,
          retry: redownload ? "download" : "install",
        });
    }
  };

  /** A launched installer may still be reading the APK after this page closes. */
  dispose() {
    this.disposed = true;
    this.operation?.abort();
    this.listeners.clear();
    if (!this.installerLaunched && this.state.phase !== "installing")
      void this.removeDownload().catch(() => {});
  }
}
