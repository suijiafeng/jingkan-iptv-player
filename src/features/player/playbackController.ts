import type { AttemptFailure } from "./sourceFailover";

type PlaybackDiagnostic = (
  event: string,
  attempt?: string,
  detail?: string,
) => void;
let nextControllerId = 0;

/** 不持有来源内容的状态机：播放 URL 和原生错误均不进入 UI 状态。 */
export type PlaybackPhase =
  | "paused"
  | "checking"
  | "connecting"
  | "playing"
  | "buffering"
  | "cellular"
  | "blocked"
  | "offline"
  | "timeout"
  | "error"
  | "ended";
export type PauseReason =
  "manual" | "background" | "interrupted" | "cellular-declined";
export interface PlaybackSnapshot {
  phase: PlaybackPhase;
  attemptId: number | null;
  pauseReason?: PauseReason;
  /** 仅在 phase 为“error”时提供错误分类，绝不提供原生错误原文。 */
  failure?: AttemptFailure;
  /** 该次尝试在失败或超时前是否已经成功起播过。 */
  played?: boolean;
}
export interface ConnectionState {
  type?: string;
  isConnected?: boolean;
  isInternetReachable?: boolean;
}
interface ControllerOptions {
  diagnostic?: PlaybackDiagnostic;
  hasFallback?: boolean;
  backgroundAllowed?: boolean;
  /** 仅手机版：系统暂停正在播放的内容后，回到前台时尝试恢复。 */
  recoverOnForeground?: boolean;
  remoteAllowed: boolean;
  mobileWarning: boolean;
  checkNetwork: () => Promise<ConnectionState>;
  isAppActive: () => boolean;
  onStarted: () => void;
  onVerified?: () => void;
  onAvailability?: (ok: boolean) => void;
}
export const INITIAL_PLAY_TIMEOUT_MS = 45_000;
export const FALLBACK_CONNECT_TIMEOUT_MS = 15_000;
export const STALLED_PLAY_TIMEOUT_MS = 30_000;
export const STABLE_PLAYBACK_MS = 60_000;
/**
 * 已经播放过的直播再报告来源错误或到达末尾时，通常是落后于节目单窗口
 * （BehindLiveWindowException）、切片清单带 #EXT-X-ENDLIST，或代理长连接
 * 按周期正常断开（EOF）。新尝试会重新请求入口地址并接入直播边缘；每个时间
 * 窗口最多自动重连这么多次，超过后保留错误或结束状态，防止短视频垫片死循环。
 */
export const LIVE_RECONNECT_LIMIT = 3;
export const LIVE_RECONNECT_WINDOW_MS = 120_000;
const activePhases: PlaybackPhase[] = [
  "checking",
  "connecting",
  "playing",
  "buffering",
];
const retainedAttemptPhases: PlaybackPhase[] = [...activePhases, "paused"];
/**
 * 只有缺少网络连接才算离线。isInternetReachable 反映 Android 自身的
 * 联通性探测结果（Google connectivitycheck）；在阻止该探测的网络中
 * 可能失败，例如中国大陆，即使实际能够联网。因此应由真实请求判断。
 */
export const isOffline = (network: ConnectionState) =>
  network.isConnected === false || network.type === "NONE";
/** VPN 或未知传输类型不能证明播放正在使用不计费的 Wi-Fi。 */
export const mightUseMobileData = (network: ConnectionState) =>
  !["WIFI", "ETHERNET", "BLUETOOTH"].includes(network.type ?? "UNKNOWN");

export class PlaybackController {
  private readonly diagnosticId = ++nextControllerId;
  private options: ControllerOptions;
  private snapshot: PlaybackSnapshot;
  private listeners = new Set<() => void>();
  private generation = 0;
  private networkVersion = 0;
  private latestNetwork: ConnectionState | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private startedAttempt: number | null = null;
  private verifiedAttempt: number | null = null;
  private lastMediaTime: number | null = null;
  private connectionStartedAt = 0;
  private disposed = false;
  private pictureInPicture = false;
  private liveReconnects: number[] = [];
  private outsideForeground = false;
  private restoreOnForeground = false;
  private foregroundStopAttempt: { id: number; until: number } | null = null;

  canContinueOutsideApp = () =>
    !!this.options.backgroundAllowed || this.pictureInPicture;

  setBackgroundAllowed(allowed: boolean) {
    this.options = { ...this.options, backgroundAllowed: allowed };
    if (!this.options.isAppActive() && !this.canContinueOutsideApp())
      this.appStateChanged("background");
  }

  setPictureInPicture(id: number, enabled: boolean) {
    if (this.disposed || this.snapshot.attemptId !== id) return;
    this.pictureInPicture = enabled;
    if (
      !enabled &&
      !this.options.isAppActive() &&
      !this.options.backgroundAllowed
    )
      this.pause("background");
  }

  constructor(options: ControllerOptions) {
    this.options = options;
    this.snapshot = {
      phase: options.remoteAllowed ? "paused" : "blocked",
      attemptId: null,
    };
  }
  /** React 开发环境的 StrictMode 可能会重新执行所属的 effect。 */
  activate() {
    this.disposed = false;
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(snapshot: PlaybackSnapshot) {
    if (this.disposed) return;
    if (
      snapshot.phase !== this.snapshot.phase ||
      snapshot.attemptId !== this.snapshot.attemptId
    )
      this.diagnostic(
        `playback_${snapshot.phase}`,
        snapshot.attemptId ?? this.snapshot.attemptId,
        snapshot.failure ?? snapshot.pauseReason ?? "",
      );
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }

  diagnostic(event: string, attemptId: number | null, detail = "") {
    this.options.diagnostic?.(
      event,
      `${this.diagnosticId}-${attemptId ?? 0}`,
      detail,
    );
  }
  private clearTimer() {
    if (this.timeout !== undefined) clearTimeout(this.timeout);
    this.timeout = undefined;
  }
  private stop(
    phase: PlaybackPhase,
    pauseReason?: PauseReason,
    played = false,
  ) {
    this.pictureInPicture = false;
    ++this.generation;
    this.clearTimer();
    this.publish({
      phase,
      attemptId: null,
      ...(pauseReason ? { pauseReason } : {}),
      ...(played ? { played: true } : {}),
    });
  }
  /** 已实际播放过的流视为可达，不记录其后续失败。 */
  private fail(failure: AttemptFailure, played = false) {
    if (this.snapshot.attemptId !== null && failure !== "unknown" && !played)
      this.options.onAvailability?.(false);
    this.pictureInPicture = false;
    ++this.generation;
    this.clearTimer();
    this.publish({
      phase: "error",
      attemptId: null,
      failure,
      ...(played ? { played: true } : {}),
    });
  }
  setOnAvailability(onAvailability: ControllerOptions["onAvailability"]) {
    this.options = { ...this.options, onAvailability };
  }
  setOnStarted(onStarted: () => void) {
    this.options = { ...this.options, onStarted };
  }
  setOnVerified(onVerified: ControllerOptions["onVerified"]) {
    this.options = { ...this.options, onVerified };
  }
  setHasFallback(hasFallback: boolean) {
    if (!!this.options.hasFallback === hasFallback) return;
    this.options = { ...this.options, hasFallback };
    if (
      this.snapshot.phase === "connecting" &&
      this.snapshot.attemptId !== null
    )
      this.watchForConnection(this.snapshot.attemptId);
  }
  setPolicy(remoteAllowed: boolean, mobileWarning: boolean) {
    const revoked = this.options.remoteAllowed && !remoteAllowed;
    const newlyWarned = !this.options.mobileWarning && mobileWarning;
    this.options = { ...this.options, remoteAllowed, mobileWarning };
    if (!remoteAllowed) {
      this.restoreOnForeground = false;
      this.foregroundStopAttempt = null;
      if (revoked || this.snapshot.phase !== "blocked") this.stop("blocked");
    } else if (this.snapshot.phase === "blocked") {
      // 设置变更绝不会偷偷开始播放。
      this.stop("paused", "manual");
    } else if (
      newlyWarned &&
      this.latestNetwork &&
      mightUseMobileData(this.latestNetwork) &&
      (activePhases.includes(this.snapshot.phase) ||
        this.snapshot.attemptId !== null)
    ) {
      this.stop("cellular");
    }
  }
  async requestPlay(
    allowMobileForThisAttempt = false,
    observedNetwork?: ConnectionState,
  ): Promise<void> {
    if (this.disposed) return;
    if (!this.options.remoteAllowed) {
      this.stop("blocked");
      return;
    }
    this.pictureInPicture = false;
    if (!this.options.isAppActive() && !this.canContinueOutsideApp()) {
      this.stop("paused", "background");
      return;
    }
    this.clearTimer();
    const token = ++this.generation;
    const networkVersion = this.networkVersion;
    this.publish({ phase: "checking", attemptId: null });
    let network: ConnectionState;
    try {
      network = observedNetwork ?? (await this.options.checkNetwork());
    } catch {
      // 不属于媒体流故障，因此不会尝试其他地址。
      if (token === this.generation && !this.disposed) this.fail("unknown");
      return;
    }
    if (this.disposed || token !== this.generation) return;
    // 延迟返回的网络查询绝不能覆盖更新的连接事件。
    if (networkVersion !== this.networkVersion && this.latestNetwork)
      network = this.latestNetwork;
    this.latestNetwork = network;
    this.diagnostic("network_checked", token, network.type);
    if (!this.options.remoteAllowed) {
      this.stop("blocked");
      return;
    }
    if (!this.options.isAppActive() && !this.canContinueOutsideApp()) {
      this.stop("paused", "background");
      return;
    }
    if (isOffline(network)) {
      this.stop("offline");
      return;
    }
    if (
      this.options.mobileWarning &&
      mightUseMobileData(network) &&
      !allowMobileForThisAttempt
    ) {
      this.stop("cellular");
      return;
    }
    this.startedAttempt = null;
    this.lastMediaTime = null;
    this.connectionStartedAt = Date.now();
    this.publish({ phase: "connecting", attemptId: token });
    this.watchForConnection(token);
  }
  private watchForConnection(token: number) {
    this.clearTimer();
    const limit = this.options.hasFallback
      ? FALLBACK_CONNECT_TIMEOUT_MS
      : INITIAL_PLAY_TIMEOUT_MS;
    this.timeout = setTimeout(
      () => {
        if (this.isCurrentAttempt(token) && this.startedAttempt !== token) {
          this.options.onAvailability?.(false);
          this.stop("timeout");
        }
      },
      Math.max(0, limit - (Date.now() - this.connectionStartedAt)),
    );
  }
  pause(reason: PauseReason = "manual") {
    if (reason !== "background") {
      this.restoreOnForeground = false;
      this.foregroundStopAttempt = null;
    }
    this.stop(this.options.remoteAllowed ? "paused" : "blocked", reason);
  }
  appStateChanged(state: string) {
    if (this.disposed) return;
    if (!this.options.recoverOnForeground) {
      if (state !== "active" && !this.canContinueOutsideApp())
        this.pause("background");
      return;
    }
    if (state !== "active") {
      if (!this.outsideForeground) {
        this.outsideForeground = true;
        this.restoreOnForeground =
          activePhases.includes(this.snapshot.phase) ||
          this.snapshot.pauseReason === "interrupted";
        this.foregroundStopAttempt = null;
      }
      if (
        !this.canContinueOutsideApp() &&
        activePhases.includes(this.snapshot.phase)
      )
        this.pause("background");
      return;
    }
    if (!this.outsideForeground) return;
    this.outsideForeground = false;
    const shouldRestore = this.restoreOnForeground;
    this.restoreOnForeground = false;
    if (!this.options.remoteAllowed) return;
    if (!shouldRestore && this.snapshot.phase !== "offline") return;
    if (this.retryAfterInterruption()) return;
    const { attemptId } = this.snapshot;
    if (attemptId !== null && activePhases.includes(this.snapshot.phase)) {
      // 原生暂停可能在前台事件后才由适配层确认（400ms 去抖）。
      this.foregroundStopAttempt = { id: attemptId, until: Date.now() + 1000 };
      void this.refreshForegroundNetwork(attemptId);
    }
  }

  private async refreshForegroundNetwork(attemptId: number) {
    const version = this.networkVersion;
    try {
      const network = await this.options.checkNetwork();
      if (
        !this.outsideForeground &&
        this.isCurrentAttempt(attemptId) &&
        this.networkVersion === version
      )
        this.networkChanged(network);
    } catch {
      // 查询失败不能证明已断网，后续仍接收系统连接事件。
      this.diagnostic("foreground_network_check_failed", attemptId);
    }
  }

  /** 只恢复系统中断或故障；用户暂停、流量确认和已结束节目不自动重启。 */
  retryAfterInterruption(): boolean {
    const { phase, pauseReason } = this.snapshot;
    if (
      !["offline", "timeout", "error"].includes(phase) &&
      !(
        phase === "paused" &&
        (pauseReason === "background" || pauseReason === "interrupted")
      )
    )
      return false;
    void this.requestPlay();
    return true;
  }
  networkChanged(network: ConnectionState) {
    if (this.disposed) return;
    const previous = this.latestNetwork;
    this.latestNetwork = network;
    ++this.networkVersion;
    const hasActiveAttempt =
      activePhases.includes(this.snapshot.phase) ||
      this.snapshot.attemptId !== null;
    if (this.snapshot.pauseReason === "manual") {
      if (isOffline(network) && this.snapshot.attemptId !== null)
        this.stop("paused", "manual");
      return;
    }
    if (isOffline(network)) {
      // A media error can reach JS before Android confirms the disconnect.
      if (
        hasActiveAttempt ||
        (this.snapshot.pauseReason === "background" &&
          this.restoreOnForeground) ||
        this.snapshot.phase === "error" ||
        this.snapshot.phase === "timeout" ||
        (this.snapshot.phase === "ended" && !this.options.recoverOnForeground)
      )
        this.stop("offline");
      return;
    }
    if (
      this.options.recoverOnForeground &&
      this.snapshot.phase === "offline" &&
      !this.outsideForeground &&
      this.options.isAppActive() &&
      (network.isConnected === true ||
        (network.type && network.type !== "UNKNOWN"))
    ) {
      void this.requestPlay(false, network);
      return;
    }
    if (!hasActiveAttempt) return;
    if (
      this.options.mobileWarning &&
      mightUseMobileData(network) &&
      (!previous || !mightUseMobileData(previous))
    ) {
      // 移除本次尝试，会在确认前先卸载并释放其解码器。
      this.stop("cellular");
    }
  }
  isCurrentAttempt = (id: number) =>
    !this.disposed &&
    this.options.remoteAllowed &&
    (this.options.isAppActive() || this.canContinueOutsideApp()) &&
    this.snapshot.attemptId === id &&
    retainedAttemptPhases.includes(this.snapshot.phase);
  nativeStarted(id: number) {
    if (!this.isCurrentAttempt(id)) return;
    if (this.snapshot.phase === "playing") return;
    // 首帧之后可能直接冻结，未必会收到缓冲事件或第二次进度更新。
    this.watchForStall(id);
    this.publish({ phase: "playing", attemptId: id });
    if (this.startedAttempt !== id) {
      this.startedAttempt = id;
      this.options.onAvailability?.(true);
      this.options.onStarted();
    }
  }

  nativeFirstFrame(id: number) {
    this.nativeStarted(id);
    this.verifyPlayback(id);
  }

  private verifyPlayback(id: number) {
    if (
      !this.isCurrentAttempt(id) ||
      this.snapshot.phase !== "playing" ||
      this.verifiedAttempt === id
    )
      return;
    this.verifiedAttempt = id;
    this.diagnostic("stream_verified", id);
    this.options.onVerified?.();
  }
  /** 起播、进入缓冲或进度推进时，重新计算当前线路的卡顿超时。 */
  private watchForStall(id: number) {
    this.clearTimer();
    this.timeout = setTimeout(() => {
      if (
        this.isCurrentAttempt(id) &&
        (this.snapshot.phase === "buffering" ||
          this.snapshot.phase === "playing")
      )
        this.stop("timeout", undefined, this.startedAttempt === id);
    }, STALLED_PLAY_TIMEOUT_MS);
  }
  nativeProgress(id: number, seconds: number) {
    if (
      !this.isCurrentAttempt(id) ||
      this.startedAttempt !== id ||
      this.snapshot.phase === "paused" ||
      !Number.isFinite(seconds)
    )
      return;
    const moved = this.lastMediaTime !== null && seconds !== this.lastMediaTime;
    this.lastMediaTime = seconds;
    if (moved) {
      if (this.foregroundStopAttempt?.id === id)
        this.foregroundStopAttempt = null;
      this.watchForStall(id);
      this.verifyPlayback(id);
    }
  }
  /** 错误默认归类为 "unknown"，这种情况只允许手动重试。 */
  nativeStatus(
    id: number,
    status: string,
    failure: Exclude<AttemptFailure, "timeout"> = "unknown",
  ) {
    if (!this.isCurrentAttempt(id)) return;
    // 为了保留最后一帧而暂停的播放器，仍可能失败或报告
    // 正在加载，例如直播窗口已经推进；这两种情况都不能取消暂停：
    // 安静地释放播放器；下次点击 ▶ 时重新连接。
    if (this.snapshot.phase === "paused") {
      if (status === "error")
        this.stop("paused", this.snapshot.pauseReason ?? "manual");
      return;
    }
    if (status === "error") {
      const played = this.startedAttempt === id;
      if (
        played &&
        failure === "media" &&
        !this.options.hasFallback &&
        this.takeLiveReconnect()
      )
        // requestPlay 会丢弃旧的播放尝试及其原生播放器；
        // 用户已经允许此媒体流在当前网络上播放。
        void this.requestPlay(true);
      else this.fail(failure, played);
    } else if (status === "loading") {
      if (this.startedAttempt === id && this.snapshot.phase !== "buffering")
        this.watchForStall(id);
      this.publish({
        phase: this.startedAttempt === id ? "buffering" : "connecting",
        attemptId: id,
      });
    }
    // readyToPlay 不能证明媒体已经真正播放。
  }
  private takeLiveReconnect(): boolean {
    const now = Date.now();
    this.liveReconnects = this.liveReconnects.filter(
      (at) => now - at < LIVE_RECONNECT_WINDOW_MS,
    );
    if (this.liveReconnects.length >= LIVE_RECONNECT_LIMIT) return false;
    this.liveReconnects.push(now);
    return true;
  }
  nativeStopped(id: number) {
    if (!this.isCurrentAttempt(id)) return;
    // 缓冲也会发出 isPlaying=false；只有就绪状态下真正暂停才算
    // 由原生适配层传入此处；绝不通过错误文本猜测音频焦点状态。
    if (this.startedAttempt === id) {
      // 如果用户已经要求暂停，就保留原来的暂停原因。
      if (this.snapshot.phase === "paused") return;
      if (
        this.foregroundStopAttempt?.id === id &&
        Date.now() <= this.foregroundStopAttempt.until
      ) {
        this.foregroundStopAttempt = null;
        void this.requestPlay();
        return;
      }
      this.clearTimer();
      // 保留本次尝试，让覆盖控件可以恢复同一个原生播放器
      // 无需重新连接媒体流。
      this.publish({
        phase: "paused",
        attemptId: id,
        pauseReason: "interrupted",
      });
    }
  }
  /** 覆盖控件就地暂停了已开始且可跳转的播放尝试。无法保留该尝试时返回 false，由调用方改为停止播放。 */
  userPaused(id: number): boolean {
    if (!this.isCurrentAttempt(id) || this.startedAttempt !== id) return false;
    this.clearTimer();
    this.restoreOnForeground = false;
    this.foregroundStopAttempt = null;
    this.publish({ phase: "paused", attemptId: id, pauseReason: "manual" });
    return true;
  }
  /** 从原位暂停恢复同一个底层播放器前，先把状态切回缓冲并重启卡顿监控，避免恢复期间的缓冲或错误被“paused”分支吞掉。 */
  resume(id: number): boolean {
    if (
      !this.isCurrentAttempt(id) ||
      this.snapshot.phase !== "paused" ||
      this.startedAttempt !== id
    )
      return false;
    this.publish({ phase: "buffering", attemptId: id });
    this.watchForStall(id);
    return true;
  }
  nativeEnded(id: number) {
    // 未设置来源的空 ExoPlayer 会立即报告 ENDED。
    // 只有真正播放过的流才能结束；更早的“结束”交给
    // 等待首次连接超时或真实错误。
    if (!this.isCurrentAttempt(id) || this.startedAttempt !== id) return;
    if (
      this.snapshot.phase === "paused" &&
      this.snapshot.pauseReason !== "interrupted"
    ) {
      this.stop("paused", this.snapshot.pauseReason ?? "manual", true);
      return;
    }
    if (this.takeLiveReconnect()) {
      this.diagnostic("live_stream_reconnect", id, "ended");
      void this.requestPlay(true);
      return;
    }
    this.stop("ended", undefined, true);
  }
  dispose() {
    this.disposed = true;
    ++this.generation;
    this.clearTimer();
    this.listeners.clear();
  }
}

export function adjacentChannelIndex(
  length: number,
  currentIndex: number,
  direction: -1 | 1,
): number | null {
  const target = currentIndex + direction;
  return currentIndex < 0 || target < 0 || target >= length ? null : target;
}

/**
 * 与 adjacentChannelIndex 相似，但会跨过调用方要求跳过的频道，
 * 例如最近一次手动检测发现无法连接的频道。到达边界后不循环。
 */
export function adjacentPlayableIndex<T>(
  items: readonly T[],
  currentIndex: number,
  direction: -1 | 1,
  skip: (item: T) => boolean = () => false,
): number | null {
  if (currentIndex < 0) return null;
  for (
    let target = currentIndex + direction;
    target >= 0 && target < items.length;
    target += direction
  )
    if (!skip(items[target])) return target;
  return null;
}

/** 系统暂停不应让返回键销毁本来可以恢复的会话。 */
export function shouldCloseWhenReturning(state: PlaybackSnapshot): boolean {
  return (
    state.phase === "paused" &&
    state.pauseReason !== "background" &&
    state.pauseReason !== "interrupted"
  );
}

export function backDestination(
  sheetOpen: boolean,
  fullscreen: boolean,
): "sheet" | "fullscreen" | "close" {
  return sheetOpen ? "sheet" : fullscreen ? "fullscreen" : "close";
}
