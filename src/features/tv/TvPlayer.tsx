import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AppState,
  StyleSheet,
  TVFocusGuideView,
} from "react-native";
import * as Network from "expo-network";
import type { VideoContentFit } from "expo-video";
import type { Repository } from "../../data/channelRepository";
import { channelTitle } from "../../domain/channelLabels";
import { uniqueStreams } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import { permittedRoutes } from "../player/playbackAccess";
import { logDiagnostic } from "../settings/diagnostics";
import {
  PlaybackController,
  STABLE_PLAYBACK_MS,
  type ConnectionState,
  type PlaybackPhase,
  type PlaybackSnapshot,
} from "../player/playbackController";
import {
  hasUntriedFallback,
  sourceGroupKey,
  displayRoutes,
  preferredRoute,
  type AttemptFailure,
  type FailoverRound,
} from "../player/sourceFailover";
import { TvPlaybackNotice } from "./TvUi";
import { TvNativeAttempt, TvNativePlayer } from "./TvNativePlayer";
import { applyTvPlaybackFailure } from "./tvPlaybackAvailability";
import {
  findManualTvRoute,
  tvPlaybackRoutes,
  type TvRouteChoice,
} from "./tvManualRoutes";

export type TvRouteOptions =
  | { status: "loading" | "empty" | "restricted" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; current: Channel; routes: Channel[] };

export interface TvPlayerProps {
  channel: Channel;
  repository: Repository;
  overlayVisible: boolean;
  retryKey: number;
  manualRoute?: TvRouteChoice;
  startImmediately?: boolean;
  contentFit: VideoContentFit;
  autoFallback: boolean;
  allowPrivateNetwork: boolean;
  sleepDeadline?: number | null;
  sourcesRevision?: number;
  routeEvidence?: (url: string) => Partial<Channel> | undefined;
  onStarted?: (actualChannel: Channel) => void;
  onAvailability?: (channel: Channel, unavailable: boolean) => void;
  onRetryAvailable?: (channel: Channel, available: boolean) => void;
  onRouteOptionsChange?: (channel: Channel, options: TvRouteOptions) => void;
}

function normalizeNetwork(network: Network.NetworkState): ConnectionState {
  // Expo reports isConnected=false alongside UNKNOWN on Android, even when
  // the TV has a connection whose transport the OS cannot identify.
  if (network.type === Network.NetworkStateType.UNKNOWN && !network.isConnected)
    return {};
  return network;
}

function isAppActive() {
  const current = AppState.currentState;
  return (
    current !== "background" &&
    current !== "inactive" &&
    current !== "extension"
  );
}

const playbackMessages: Partial<Record<PlaybackPhase, string>> = {
  checking: "正在加载节目…",
  connecting: "正在加载节目…",
  buffering: "缓冲中…",
  offline: "网络已断开",
  timeout: "当前频道暂时无法播放",
  error: "当前频道暂时无法播放",
  ended: "当前频道暂时无法播放",
};

export function TvPlayer(props: TvPlayerProps) {
  const { channel, retryKey } = props;
  return (
    <TvNativePlayer
      contentFit={props.contentFit}
      sleepDeadline={props.sleepDeadline}
    >
      <TvChannelPlayer
        key={JSON.stringify([
          channel.id,
          channel.streamUrl,
          retryKey,
        ])}
        {...props}
      />
    </TvNativePlayer>
  );
}

function TvChannelPlayer({
  channel,
  repository,
  overlayVisible,
  manualRoute,
  startImmediately = false,
  autoFallback,
  allowPrivateNetwork,
  sourcesRevision,
  routeEvidence,
  onStarted,
  onAvailability,
  onRetryAvailable,
  onRouteOptionsChange,
}: TvPlayerProps) {
  const groupKey = sourceGroupKey(channel);
  // 重读线路不会重挂播放器，保留正在播放的线路和已尝试过的备用线路。
  const [routeRead, setRouteRead] = useState(0);
  const [sourceQuery, setSourceQuery] = useState<{
    routeRead: number;
    repository: Repository;
    revision: number | undefined;
    groupKey: string;
    rows?: Channel[];
    succeeded: boolean;
  }>();
  const [results, setResults] = useState(
    () => new Map<string, { at: number; playable: boolean }>(),
  );
  const rememberResult = useCallback((route: TvRouteChoice & { at: number }, playable = true) => {
    const key = JSON.stringify([route.id, route.streamUrl]);
    setResults((previous) => new Map(previous).set(key, { at: route.at, playable }));
  }, []);
  const [initialSourceId, setInitialSourceId] = useState<string>();
  const [canStartWhileReading] = useState(startImmediately);
  const initialLookupDone = useRef(false);
  const [selectedSourceId, setSelectedSourceId] = useState<string>();
  const keepSourceId = useRef(manualRoute?.id ?? channel.id);
  const failoverRound = useRef<FailoverRound | null>(null);
  const [currentRound, setCurrentRound] = useState<FailoverRound | null>(null);

  useEffect(() => {
    let active = true;
    void repository.listChannelSources(groupKey, keepSourceId.current).then(
      (available) => {
        if (active) {
          const rows = displayRoutes(available);
          if (!initialLookupDone.current) {
            initialLookupDone.current = true;
            logDiagnostic("tv_routes_ready", channel.id);
            const permitted = permittedRoutes(rows, allowPrivateNetwork);
            const chosen = findManualTvRoute(permitted, manualRoute);
            const resumed = canStartWhileReading
              ? permitted.find(
                  (row) =>
                    row.id === channel.id && row.streamUrl === channel.streamUrl,
                )
              : undefined;
            const preferred =
              chosen ??
              resumed ??
              preferredRoute(
                permitted.map((row) => ({
                  ...row,
                  ...routeEvidence?.(row.streamUrl),
                })),
              );
            if (preferred) {
              keepSourceId.current = preferred.id;
              setInitialSourceId(preferred.id);
              if (!chosen && preferred.lastPlayableAt != null)
                logDiagnostic("remembered_stream_selected", preferred.id);
            }
          }
          setSourceQuery({
            routeRead,
            repository,
            revision: sourcesRevision,
            groupKey,
            rows,
            succeeded: true,
          });
        }
      },
      () => {
        if (active) {
          if (!initialLookupDone.current)
            logDiagnostic("tv_routes_read_failed", channel.id);
          initialLookupDone.current = true;
          setSourceQuery((previous) => ({
            routeRead,
            repository,
            revision: sourcesRevision,
            groupKey,
            rows:
              previous?.repository === repository ? previous.rows : undefined,
            succeeded: false,
          }));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [
    allowPrivateNetwork,
    canStartWhileReading,
    channel.id,
    channel.streamUrl,
    groupKey,
    manualRoute,
    repository,
    routeRead,
    routeEvidence,
    sourcesRevision,
  ]);

  const sources = useMemo(() => {
    // A failed lookup still leaves the selected URL playable. A successful
    // lookup is authoritative about which lines are still enabled.
    if (!sourceQuery?.rows || sourceQuery.repository !== repository)
      return permittedRoutes([channel], allowPrivateNetwork);
    const rows = permittedRoutes(sourceQuery.rows, allowPrivateNetwork).map((row) => {
      const route = row.id === channel.id && row.streamUrl === channel.streamUrl
        ? { ...channel, lastPlayableAt: row.lastPlayableAt, lastPlaybackFailureAt: row.lastPlaybackFailureAt }
        : row;
      const result = results.get(JSON.stringify([row.id, row.streamUrl]));
      if (result && result.at >= Math.max(row.lastPlayableAt ?? -1, row.lastPlaybackFailureAt ?? -1)) {
        return result.playable
          ? { ...route, lastPlayableAt: result.at, lastPlaybackFailureAt: null }
          : { ...route, lastPlaybackFailureAt: result.at };
      }
      return route;
    });
    return uniqueStreams(
      rows,
      selectedSourceId ?? initialSourceId ?? channel.id,
    );
  }, [allowPrivateNetwork, channel, repository, selectedSourceId, initialSourceId, sourceQuery, results]);
  const source =
    sources.find(
      ({ id }) => id === (selectedSourceId ?? initialSourceId ?? channel.id),
    ) ?? sources[0];
  const sourceQuerySettled =
    sourceQuery?.repository === repository &&
    sourceQuery.routeRead === routeRead &&
    sourceQuery.revision === sourcesRevision &&
    sourceQuery.groupKey === groupKey;
  useLayoutEffect(() => {
    if (!onRouteOptionsChange) return;
    if (!sourceQuerySettled) {
      onRouteOptionsChange(channel, { status: "loading" });
    } else if (!source && (sourceQuery.rows?.length ?? 1) > 0) {
      onRouteOptionsChange(channel, { status: "restricted" });
    } else if (!sourceQuery.succeeded) {
      onRouteOptionsChange(channel, {
        status: "error",
        retry: () => setRouteRead(sourceQuery.routeRead + 1),
      });
    } else if (!source) {
      onRouteOptionsChange(channel, { status: "empty" });
    } else {
      onRouteOptionsChange(channel, {
        status: "ready",
        current: source,
        routes: tvPlaybackRoutes(source, sources),
      });
    }
  }, [
    channel,
    onRouteOptionsChange,
    source,
    sourceQuery,
    sourceQuerySettled,
    sources,
  ]);
  const reportAvailability = useCallback(
    (unavailable: boolean) => {
      onAvailability?.(channel, unavailable);
    },
    [channel, onAvailability],
  );
  const reportRetry = useCallback(
    (available: boolean) => onRetryAvailable?.(channel, available),
    [channel, onRetryAvailable],
  );
  const onStable = useCallback(() => {
    failoverRound.current = null;
    setCurrentRound(null);
  }, []);
  const handleFailure = useCallback(
    (failure: Exclude<AttemptFailure, "unknown">, played = false) => {
      if (!source) return;
      rememberResult({ ...source, at: Date.now() }, false);
      void repository
        .rememberPlayableStream(source.id, source.streamUrl, false)
        .catch(() => logDiagnostic("remember_stream_failed", source.id));
      const result = applyTvPlaybackFailure({
        round: failoverRound.current,
        current: source,
        allSources: sourceQuery?.rows,
        sources: sources.map((row) => ({
          ...row,
          ...routeEvidence?.(row.streamUrl),
        })),
        failure,
        autoFallback,
        sourceListKnown: sourceQuerySettled && sourceQuery.succeeded,
      });
      failoverRound.current = result.round;
      setCurrentRound(result.round);
      if (result.next) {
        logDiagnostic("auto_switch_stream", source.id, result.next.id);
        reportRetry(false);
        keepSourceId.current = result.next.id;
        setSelectedSourceId(result.next.id);
        return;
      }
      if (result.unavailable && !played) reportAvailability(true);
      reportRetry(true);
    },
    [
      autoFallback,
      rememberResult,
      reportAvailability,
      reportRetry,
      repository,
      routeEvidence,
      source,
      sourceQuery,
      sourceQuerySettled,
      sources,
    ],
  );

  if ((!sourceQuery && !canStartWhileReading) || !source) return null;

  return (
    <TvPlaybackAttempt
      key={JSON.stringify([source.id, source.streamUrl])}
      source={source}
      repository={repository}
      overlayVisible={overlayVisible}
      onFailure={sourceQuerySettled ? handleFailure : undefined}
      onAvailability={reportAvailability}
      onRetryChange={reportRetry}
      onVerified={rememberResult}
      onStable={onStable}
      hasFallback={
        autoFallback && hasUntriedFallback(sources, source, currentRound)
      }
      tryingBackup={source.id === selectedSourceId}
      onStarted={onStarted}
    />
  );
}

interface TvPlaybackAttemptProps {
  onVerified: (route: TvRouteChoice & { at: number }) => void;
  source: Channel;
  repository: Repository;
  overlayVisible: boolean;
  onFailure?: (
    failure: Exclude<AttemptFailure, "unknown">,
    played?: boolean,
  ) => void;
  onAvailability: (unavailable: boolean) => void;
  onRetryChange: (available: boolean) => void;
  onStable: () => void;
  hasFallback: boolean;
  tryingBackup: boolean;
  onStarted?: TvPlayerProps["onStarted"];
}

function TvPlaybackAttempt({
  onVerified,
  source,
  repository,
  overlayVisible,
  onFailure,
  onAvailability,
  onRetryChange,
  onStable,
  hasFallback,
  tryingBackup,
  onStarted,
}: TvPlaybackAttemptProps) {
  const [recentSaveFailed, setRecentSaveFailed] = useState(false);
  const [title] = useState(
    () => channelTitle(source.name).title || source.name,
  );
  const [controller] = useState(
    () =>
      new PlaybackController({
        diagnostic: logDiagnostic,
        hasFallback,
        remoteAllowed: true,
        mobileWarning: false,
        checkNetwork: async () => {
          try {
            return normalizeNetwork(await Network.getNetworkStateAsync());
          } catch {
            // An unavailable connectivity check cannot rule out playback.
            return {};
          }
        },
        isAppActive,
        onStarted: () => {},
        onVerified: () => {
          onVerified({ id: source.id, streamUrl: source.streamUrl, at: Date.now() });
          void repository
            .rememberPlayableStream(source.id, source.streamUrl)
            .catch(() => logDiagnostic("remember_stream_failed", source.id));
        },
      }),
  );
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  useEffect(() => {
    controller.setHasFallback(hasFallback);
  }, [controller, hasFallback]);
  useEffect(() => {
    if (state.phase !== "playing") return;
    const timer = setTimeout(() => {
      if (controller.getSnapshot() === state) onStable();
    }, STABLE_PLAYBACK_MS);
    return () => clearTimeout(timer);
  }, [controller, state, onStable]);
  const present = useRef(false);
  const reportedTerminal = useRef<PlaybackSnapshot | null>(null);
  useLayoutEffect(() => {
    present.current = true;
    return () => {
      present.current = false;
    };
  }, []);
  const notifyStarted = useEffectEvent(() => {
    onRetryChange(false);
    onAvailability(false);
    onStarted?.(source);
  });
  const clearRetry = useEffectEvent(() => onRetryChange(false));
  const notifyOffline = useEffectEvent(() => {
    const snapshot = controller.getSnapshot();
    if (
      !present.current ||
      snapshot.phase !== "offline" ||
      reportedTerminal.current === snapshot
    )
      return;
    reportedTerminal.current = snapshot;
    onRetryChange(false);
    onAvailability(false);
  });

  useEffect(() => {
    let active = true;
    let canRetryOnNetworkRecovery = true;
    let networkRecovered = false;
    let noticeTimer: ReturnType<typeof setTimeout> | undefined;
    const retryAfterNetworkRecovery = () => {
      if (!canRetryOnNetworkRecovery || !networkRecovered || !isAppActive())
        return;
      canRetryOnNetworkRecovery = false;
      networkRecovered = false;
      void controller.requestPlay();
    };
    controller.activate();
    clearRetry();
    controller.setOnStarted(() => {
      if (!active || !present.current) return;
      canRetryOnNetworkRecovery = true;
      void repository.recordRecent(source.id).catch(() => {
        if (!active) return;
        setRecentSaveFailed(true);
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => setRecentSaveFailed(false), 3500);
      });
      notifyStarted();
    });

    let networkSubscription:
      ReturnType<typeof Network.addNetworkStateListener> | undefined;
    try {
      networkSubscription = Network.addNetworkStateListener((next) => {
        const network = normalizeNetwork(next);
        const wasOffline = controller.getSnapshot().phase === "offline";
        controller.networkChanged(network);
        notifyOffline();
        if (wasOffline) {
          networkRecovered = network.isConnected === true;
          retryAfterNetworkRecovery();
        }
      });
    } catch {
      // Startup and explicit retries can still query connectivity and try the URL.
    }
    const appSubscription = AppState.addEventListener("change", (next) => {
      const snapshot = controller.getSnapshot();
      if (next === "active") {
        if (
          snapshot.phase === "paused" &&
          snapshot.pauseReason === "background"
        )
          void controller.requestPlay();
        else if (snapshot.phase === "offline") retryAfterNetworkRecovery();
      } else if (snapshot.attemptId !== null || snapshot.phase === "checking") {
        controller.appStateChanged(next);
      }
    });
    void controller.requestPlay();
    return () => {
      active = false;
      clearTimeout(noticeTimer);
      networkSubscription?.remove();
      appSubscription.remove();
      controller.dispose();
    };
  }, [controller, repository, source.id]);

  useEffect(() => {
    if (
      !present.current ||
      controller.getSnapshot() !== state ||
      reportedTerminal.current === state
    )
      return;
    if (state.phase === "offline") {
      notifyOffline();
      return;
    }
    if (
      state.phase === "ended" ||
      (state.phase === "error" && state.failure === "unknown")
    ) {
      reportedTerminal.current = state;
      onAvailability(false);
      onRetryChange(true);
      return;
    }
    if (state.phase !== "error" && state.phase !== "timeout") return;
    const failure = state.phase === "timeout" ? "timeout" : state.failure;
    if (!onFailure || !failure || failure === "unknown") return;
    reportedTerminal.current = state;
    onFailure(failure, !!state.played);
  }, [controller, onAvailability, onRetryChange, onFailure, state]);

  const { attemptId, phase } = state;
  const status = overlayVisible
    ? undefined
    : state.pauseReason === "interrupted"
      ? "播放已中断"
      : tryingBackup && (phase === "checking" || phase === "connecting")
        ? "正在尝试备用线路…"
        : playbackMessages[phase];
  const loading =
    phase === "checking" || phase === "connecting" || phase === "buffering";
  const hint =
    phase === "offline" ? "请检查网络连接，恢复后会自动重试" : undefined;
  return (
    <TVFocusGuideView
      focusable={false}
      pointerEvents="none"
      style={styles.screen}
    >
      {attemptId !== null && (
        <TvNativeAttempt
          key={attemptId}
          uri={source.streamUrl}
          channelId={source.id}
          attemptId={attemptId}
          controller={controller}
          title={title}
        />
      )}
      {status ? (
        <TvPlaybackNotice message={status} loading={loading} detail={hint} />
      ) : recentSaveFailed && !overlayVisible ? (
        <TvPlaybackNotice message="未能保存本次观看记录" />
      ) : null}
    </TVFocusGuideView>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill },
});
