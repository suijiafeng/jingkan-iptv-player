import { abortableDelay, linkedDeadline, untilAborted } from "../../lib/abort";
import type { UpdateNative } from "./appUpdateController";
import {
  AppUpdateError,
  parseAppRelease,
  type AppRelease,
} from "./updateManifest";

let importSequence = 0;

export interface SavedTvApk {
  token: string;
  version: string;
  versionCode: number;
  sizeBytes: number;
  sha256: string;
}

export interface TvInstallIO extends Pick<
  UpdateNative,
  "getDownload" | "verifyDownload" | "cancelDownload"
> {
  fetchManifest(signal: AbortSignal): Promise<unknown>;
  getSavedApk(): Promise<SavedTvApk | null>;
  saveDownload(id: string): Promise<SavedTvApk>;
  pickApk(): Promise<string | null>;
  prepareImport(id: string, uri: string): Promise<void>;
  cancelImport(id: string): void;
  commitImport(id: string): Promise<SavedTvApk>;
  clearSavedApk(): Promise<void>;
  download(release: AppRelease): Promise<string>;
  install(
    id: string,
    ip: string,
    port: number,
    onTransfer: () => void,
  ): Promise<void>;
}

type Phase =
  | "loading"
  | "ready"
  | "downloading"
  | "verifying"
  | "reading"
  | "saving"
  | "connecting"
  | "installing"
  | "success"
  | "error";
type Failure =
  | "manifest"
  | "address"
  | "download"
  | "local"
  | "importTimeout"
  | "verify"
  | "network"
  | "connect"
  | "denied"
  | "install"
  | "incompatible"
  | "newer";
interface State {
  phase: Phase;
  release?: AppRelease;
  checking?: boolean;
  saved?: SavedTvApk;
  savedReadFailed?: boolean;
  useSaved?: boolean;
  downloadedBytes: number;
  error?: Failure;
}

export function validTvAddress(ip: string, port: string): boolean {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return false;
  const parts = ip.split(".");
  if (
    parts.length !== 4 ||
    parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)
  )
    return false;
  const [first, second] = parts.map(Number);
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

function failureFor(error: unknown, fallback: Failure): Failure {
  if (!error || typeof error !== "object" || !("code" in error))
    return fallback;
  switch (error.code) {
    case "E_TV_IMPORT_TIMEOUT":
      return "importTimeout";
    case "E_TV_IMPORT":
    case "E_TV_STORAGE":
      return "local";
    case "E_TV_ADDRESS":
      return "address";
    case "E_TV_NETWORK":
      return "network";
    case "E_TV_DENIED":
      return "denied";
    case "E_TV_CONNECT":
      return "connect";
    case "E_TV_INSTALL":
      return "install";
    case "E_TV_INCOMPATIBLE":
      return "incompatible";
    case "E_TV_NEWER":
      return "newer";
    case "E_UPDATE_SIGNATURE":
    case "E_UPDATE_HASH":
    case "E_UPDATE_SIZE":
    case "E_UPDATE_VERSION":
    case "E_UPDATE_PACKAGE":
      return "verify";
    default:
      return fallback;
  }
}

/** Independent of phone self-updates. Never install from a stale page or a patch. */
export class TvInstallController {
  private state: State = { phase: "loading", downloadedBytes: 0 };
  private listeners = new Set<() => void>();
  private task?: AbortController;
  private lookup?: AbortController;
  constructor(private readonly io: TvInstallIO) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.state;
  get locked() {
    const { phase } = this.state;
    return (
      phase === "saving" || phase === "connecting" || phase === "installing"
    );
  }
  get cancellable() {
    const { phase } = this.state;
    return (
      phase === "reading" || phase === "downloading" || phase === "verifying"
    );
  }
  private set(update: Partial<State>) {
    this.state = { ...this.state, ...update };
    for (const listener of this.listeners) listener();
  }

  private get idle() {
    return (
      !!this.lookup &&
      (this.state.phase === "ready" || this.state.phase === "error")
    );
  }

  // Never wait for the public release endpoint before allowing a local install.
  async load() {
    if (this.lookup && !this.idle && this.state.phase !== "loading") return;
    this.lookup?.abort();
    const lookup = (this.lookup = new AbortController());
    this.set({ phase: "loading", checking: true, error: undefined });
    try {
      const saved = (await this.io.getSavedApk()) ?? undefined;
      if (lookup.signal.aborted) return;
      this.set({
        phase: "ready",
        saved,
        savedReadFailed: false,
        useSaved: !!saved,
      });
    } catch (error) {
      if (lookup.signal.aborted) return;
      this.set({
        phase: "ready",
        saved: undefined,
        savedReadFailed: true,
        useSaved: false,
        error: failureFor(error, "local"),
      });
    }
    await this.fetchRelease(lookup);
  }

  async recheckManifest() {
    if (!this.idle || this.state.checking) return;
    this.lookup?.abort();
    const lookup = (this.lookup = new AbortController());
    this.set({
      checking: true,
      ...(this.state.error === "manifest"
        ? { phase: "ready" as const, error: undefined }
        : {}),
    });
    await this.fetchRelease(lookup);
  }

  private async fetchRelease(lookup: AbortController) {
    try {
      const release = parseAppRelease(
        await this.io.fetchManifest(lookup.signal),
        "tv",
      );
      if (!lookup.signal.aborted) this.set({ release, checking: false });
    } catch {
      if (lookup.signal.aborted) return;
      this.set({
        checking: false,
        release: undefined,
        ...(this.idle && !this.state.saved && !this.state.error
          ? { phase: "error" as const, error: "manifest" as const }
          : {}),
      });
    }
  }

  selectSaved(useSaved: boolean) {
    if (this.idle && (useSaved ? this.state.saved : this.state.release))
      this.set({ useSaved, phase: "ready", error: undefined });
  }

  private async importApk(signal: AbortSignal) {
    const uri = await untilAborted(this.io.pickApk(), signal);
    if (!uri || signal.aborted) return;

    // 选文件的时间不计入读取时限。取消只影响本次导入，不能中断下一次重试。
    const id = String(++importSequence);
    const deadline = linkedDeadline(signal, 120_000);
    const cancel = () => this.io.cancelImport(id);
    try {
      const prepared = untilAborted(
        this.io.prepareImport(id, uri),
        deadline.signal,
      );
      deadline.signal.addEventListener("abort", cancel);
      await prepared;
      if (deadline.timedOut) throw new AppUpdateError("E_TV_IMPORT_TIMEOUT");
      if (signal.aborted) return;
    } finally {
      deadline.signal.removeEventListener("abort", cancel);
      deadline.close();
    }
    // 只有当前任务可以提交。原子替换开始后不再接受取消。
    this.set({ phase: "saving" });
    return this.io.commitImport(id);
  }

  async manageSaved(action: "pick" | "clear") {
    if (!this.idle) return;
    const task = (this.task = new AbortController());
    this.set({
      phase: action === "pick" ? "reading" : "saving",
      error: undefined,
    });
    try {
      if (action === "clear") {
        await this.io.clearSavedApk();
        if (!task.signal.aborted)
          this.set({
            saved: undefined,
            savedReadFailed: false,
            useSaved: false,
          });
      } else {
        const saved = await this.importApk(task.signal);
        if (saved && !task.signal.aborted)
          this.set({ saved, savedReadFailed: false, useSaved: true });
      }
      if (!task.signal.aborted) this.set({ phase: "ready" });
    } catch (error) {
      if (!task.signal.aborted)
        this.set({ phase: "error", error: failureFor(error, "local") });
    }
  }

  preload() {
    return this.run();
  }

  async start(ip: string, port: string) {
    if (!this.idle) return;
    if (!validTvAddress(ip, port)) {
      this.set({ phase: "error", error: "address" });
      return;
    }
    await this.run({ ip, port: Number(port) });
  }

  private async run(target?: { ip: string; port: number }) {
    if (!this.idle) return;
    const { release, saved, useSaved } = this.state;
    const task = (this.task = new AbortController());
    const { signal } = task;
    let failure: Failure = "download";
    const install = async (id: string) => {
      if (!target || signal.aborted) return;
      failure = "connect";
      this.set({ phase: "connecting", error: undefined });
      await this.io.install(id, target.ip, target.port, () => {
        failure = "install";
        if (!signal.aborted) this.set({ phase: "installing" });
      });
      if (!signal.aborted) this.set({ phase: "success" });
    };
    try {
      if (target && useSaved && saved) {
        await install(saved.token);
        return;
      }
      if (!release) return;
      this.set({ phase: "downloading", downloadedBytes: 0, error: undefined });
      const id = await this.io.download(release);
      // Cancellation during verification must invalidate the native token immediately.
      const cleanup = () => {
        // Android also retries failed cleanup on the next download or app launch.
        void this.io.cancelDownload(id).catch(() => {});
      };
      if (signal.aborted) return cleanup();
      signal.addEventListener("abort", cleanup);
      try {
        const started = Date.now();
        let lastProgress = started;
        while (!signal.aborted) {
          const progress = await this.io.getDownload(id);
          if (signal.aborted) return;
          const bytes = progress.downloadedBytes;
          if (progress.status === "failed" || bytes > release.sizeBytes)
            throw new Error("TV download failed");
          if (progress.status === "complete") break;
          if (bytes > this.state.downloadedBytes) lastProgress = Date.now();
          if (
            Date.now() - lastProgress > 120_000 ||
            Date.now() - started > 900_000
          )
            throw new Error("TV download timed out");
          this.set({ phase: "downloading", release, downloadedBytes: bytes });
          await abortableDelay(700, signal);
        }
        if (signal.aborted) return;
        failure = "verify";
        this.set({ downloadedBytes: release.sizeBytes, phase: "verifying" });
        await this.io.verifyDownload(id);
        if (signal.aborted) return;
        if (target) {
          await install(id);
        } else {
          failure = "local";
          this.set({ phase: "saving" });
          const prepared = await this.io.saveDownload(id);
          if (!signal.aborted)
            this.set({
              phase: "ready",
              saved: prepared,
              savedReadFailed: false,
              useSaved: true,
            });
        }
      } finally {
        signal.removeEventListener("abort", cleanup);
        if (!signal.aborted) cleanup();
      }
    } catch (error) {
      if (!signal.aborted)
        this.set({
          phase: "error",
          downloadedBytes: 0,
          error: failureFor(error, failure),
        });
    }
  }

  cancel() {
    if (!this.cancellable) return;
    this.task?.abort();
    this.set({
      phase: "ready",
      downloadedBytes: 0,
    });
  }

  dispose() {
    this.lookup?.abort();
    this.lookup = undefined;
    this.task?.abort();
    this.task = undefined;
    this.listeners.clear();
  }
}
