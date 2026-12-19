import { abortableDelay } from "../../lib/abort";
import type { UpdateNative } from "./appUpdateController";
import { parseAppRelease, type AppRelease } from "./updateManifest";

export interface TvInstallIO extends Pick<
  UpdateNative,
  "getDownload" | "verifyDownload" | "cancelDownload"
> {
  fetchManifest(signal: AbortSignal): Promise<unknown>;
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
  | "connecting"
  | "installing"
  | "success"
  | "error";
type Failure =
  | "manifest"
  | "address"
  | "download"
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
  constructor(private readonly io: TvInstallIO) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.state;
  private set(state: State) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  async load() {
    if (this.task && !["loading", "error", "ready"].includes(this.state.phase))
      return;
    this.task?.abort();
    const task = (this.task = new AbortController());
    this.set({ phase: "loading", downloadedBytes: 0 });
    try {
      const raw = await this.io.fetchManifest(task.signal);
      if (task.signal.aborted) return;
      const release = parseAppRelease(raw, "tv");
      this.set({ phase: "ready", release, downloadedBytes: 0 });
    } catch {
      if (!task.signal.aborted)
        this.set({ phase: "error", downloadedBytes: 0, error: "manifest" });
    }
  }

  async start(ip: string, port: string) {
    const { phase, release } = this.state;
    if (!this.task || !release || (phase !== "ready" && phase !== "error"))
      return;
    if (!validTvAddress(ip, port)) {
      this.set({
        phase: "error",
        release,
        downloadedBytes: 0,
        error: "address",
      });
      return;
    }
    this.task.abort();
    const task = (this.task = new AbortController());
    const { signal } = task;
    let failure: Failure = "download";
    this.set({ phase: "downloading", release, downloadedBytes: 0 });
    try {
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
        const complete = { release, downloadedBytes: release.sizeBytes };
        this.set({ ...complete, phase: "verifying" });
        await this.io.verifyDownload(id);
        if (signal.aborted) return;
        failure = "connect";
        this.set({ ...complete, phase: "connecting" });
        await this.io.install(id, ip, Number(port), () => {
          failure = "install";
          if (!signal.aborted) this.set({ ...complete, phase: "installing" });
        });
        if (!signal.aborted) this.set({ ...complete, phase: "success" });
      } finally {
        signal.removeEventListener("abort", cleanup);
        if (!signal.aborted) cleanup();
      }
    } catch (error) {
      if (!signal.aborted)
        this.set({
          phase: "error",
          release,
          downloadedBytes: 0,
          error: failureFor(error, failure),
        });
    }
  }

  cancel() {
    if (this.state.phase !== "downloading" && this.state.phase !== "verifying")
      return;
    this.task?.abort();
    this.set({
      phase: "ready",
      release: this.state.release,
      downloadedBytes: 0,
    });
  }

  dispose() {
    this.task?.abort();
    this.task = undefined;
    this.listeners.clear();
  }
}
