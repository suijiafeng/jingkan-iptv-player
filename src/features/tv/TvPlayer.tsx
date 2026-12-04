import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";
import * as Network from "expo-network";
import type { VideoContentFit } from "expo-video";
import type { Repository } from "../../data/channelRepository";
import { channelTitle } from "../../domain/channelLabels";
import { uniqueStreams } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import { NativeAttempt } from "../player/NativeAttempt";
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
  rankedRoutes,
  type AttemptFailure,
  type FailoverRound,
} from "../player/sourceFailover";
import { TvLayoutContext } from "./TvUi";
import { darkTvColors as tvColors } from "./tvTheme";
import { applyTvPlaybackFailure } from "./tvPlaybackAvailability";
import {
  findManualTvRoute,
  tvAlternateRoutes,
  type TvRouteChoice,
} from "./tvManualRoutes";

export interface TvPlayerProps {
  channel: Channel;
  repository: Repository;
  overlayVisible: boolean;
  retryKey: number;
  manualRoute?: TvRouteChoice;
  contentFit: VideoContentFit;
  autoFallback: boolean;
  sourcesRevision?: number;
  routeEvidence?: (url: string) => Partial<Channel> | undefined;
  onStarted?: (actualChannel: Channel) => void;
  onAvailability?: (channel: Channel, unavailable: boolean) => void;
  onRetryAvailable?: (
    channel: Channel,
    available: boolean,
    alternatives: Channel[],
  ) => void;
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
    <TvChannelPlayer
      key={JSON.stringify([
        sourceGroupKey(channel),
        channel.id,
        channel.streamUrl,
        retryKey,
      ])}
      {...props}
    />
  );
}

function TvChannelPlayer({
  channel,
  repository,
  overlayVisible,
  manualRoute,
  contentFit,
  autoFallback,
  sourcesRevision,
  routeEvidence,
  onStarted,
  onAvailability,
  onRetryAvailable,
}: TvPlayerProps) {
  const groupKey = sourceGroupKey(channel);
  const [sourceQuery, setSourceQuery] = useState<{
    repository: Repository;
    revision: number | undefined;
    rows?: Channel[];
    succeeded: boolean;
  }>();
  const [initialSourceId, setInitialSourceId] = useState<string>();
  const initialLookupDone = useRef(false);
  const [selectedSourceId, setSelectedSourceId] = useState<string>();
  const keepSourceId = useRef(manualRoute?.id ?? channel.id);
  const failoverRound = useRef<FailoverRound | null>(null);
  const [currentRound, setCurrentRound] = useState<FailoverRound | null>(null);

  useEffect(() => {
    let active = true;
    void repository.listChannelSources(groupKey, keepSourceId.current).then(
      (rows) => {
        if (active) {
          if (!initialLookupDone.current) {
            initialLookupDone.current = true;
            const chosen = findManualTvRoute(rows, manualRoute);
            const preferred =
              chosen ??
              rankedRoutes(
                rows.map((row) => ({
                  ...row,
                  ...routeEvidence?.(row.streamUrl),
                })),
              )[0];
            if (preferred) {
              keepSourceId.current = preferred.id;
              setInitialSourceId(preferred.id);
              if (!chosen && preferred.lastPlayableAt != null)
                logDiagnostic("remembered_stream_selected", preferred.id);
            }
          }
          setSourceQuery({
            repository,
            revision: sourcesRevision,
            rows,
            succeeded: true,
          });
        }
      },
      () => {
        if (active) {
          initialLookupDone.current = true;
          setSourceQuery((previous) => ({
            repository,
            revision: sourcesRevision,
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
  }, [groupKey, manualRoute, repository, routeEvidence, sourcesRevision]);

  const sources = useMemo(() => {
    // A failed lookup still leaves the selected URL playable. A successful
    // lookup is authoritative about which lines are still enabled.
    if (!sourceQuery?.rows || sourceQuery.repository !== repository)
      return [channel];
    const rows = sourceQuery.rows.map((row) =>
      row.id === channel.id && row.streamUrl === channel.streamUrl
        ? channel
        : row,
    );
    return uniqueStreams(
      rows,
      selectedSourceId ?? initialSourceId ?? channel.id,
    );
  }, [channel, repository, selectedSourceId, initialSourceId, sourceQuery]);
  const source =
    sources.find(
      ({ id }) => id === (selectedSourceId ?? initialSourceId ?? channel.id),
    ) ?? sources[0];
  const sourceQuerySettled =
    sourceQuery?.repository === repository &&
    sourceQuery.revision === sourcesRevision;
  const reportAvailability = useCallback(
    (unavailable: boolean) => {
      onAvailability?.(channel, unavailable);
    },
    [channel, onAvailability],
  );
  const reportRetry = useCallback(
    (available: boolean) =>
      onRetryAvailable?.(
        channel,
        available,
        available && source && sourceQuerySettled && sourceQuery.succeeded
          ? tvAlternateRoutes(source, sources)
          : [],
      ),
    [
      channel,
      onRetryAvailable,
      source,
      sourceQuery,
      sourceQuerySettled,
      sources,
    ],
  );
  const onStable = useCallback(() => {
    failoverRound.current = null;
    setCurrentRound(null);
  }, []);
  const handleFailure = useCallback(
    (failure: Exclude<AttemptFailure, "unknown">, played = false) => {
      if (!source) return;
      if (!played)
        void repository
          .rememberPlayableStream(source.id, source.streamUrl, false)
          .catch(() => logDiagnostic("remember_stream_failed", source.id));
      const result = applyTvPlaybackFailure({
        round: failoverRound.current,
        current: source,
        sources: rankedRoutes(
          sources.map((row) => ({ ...row, ...routeEvidence?.(row.streamUrl) })),
        ),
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

  if (!sourceQuery || !source) return null;

  return (
    <TvPlaybackAttempt
      key={JSON.stringify([source.id, source.streamUrl])}
      source={source}
      repository={repository}
      overlayVisible={overlayVisible}
      contentFit={contentFit}
      onFailure={sourceQuerySettled ? handleFailure : undefined}
      onAvailability={reportAvailability}
      onRetryChange={reportRetry}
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
  source: Channel;
  repository: Repository;
  overlayVisible: boolean;
  contentFit: VideoContentFit;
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
  source,
  repository,
  overlayVisible,
  contentFit,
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

  const { x, y } = useContext(TvLayoutContext);
  const { attemptId, phase } = state;
  const status = overlayVisible
    ? undefined
    : state.pauseReason === "interrupted"
      ? "播放已中断"
      : tryingBackup && (phase === "checking" || phase === "connecting")
        ? "正在尝试备用线路…"
        : playbackMessages[phase];
  const buffering = phase === "buffering";
  const loading = phase === "checking" || phase === "connecting" || buffering;
  const hint = phase === "offline" ? "请检查网络连接，恢复后会自动重试" : null;
  return (
    <TVFocusGuideView
      focusable={false}
      pointerEvents="none"
      style={styles.screen}
    >
      {attemptId !== null && (
        <NativeAttempt
          key={attemptId}
          uri={source.streamUrl}
          channelId={source.id}
          attemptId={attemptId}
          controller={controller}
          title={title}
          contentFit={contentFit}
        />
      )}
      {status && (
        <View
          style={
            buffering
              ? [styles.bufferingLayer, { left: x, right: x, bottom: y }]
              : [
                  styles.statusLayer,
                  { paddingHorizontal: x, paddingVertical: y },
                ]
          }
        >
          <View style={[styles.statusPill, buffering && styles.bufferingPill]}>
            <View style={styles.statusLine}>
              {loading && (
                <ActivityIndicator
                  size={buffering ? 12 : "small"}
                  color="#89ebe0"
                />
              )}
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.statusText, buffering && styles.bufferingText]}
              >
                {status}
              </Text>
            </View>
            {hint && <Text style={styles.hint}>{hint}</Text>}
          </View>
        </View>
      )}
      {recentSaveFailed && !overlayVisible && (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.recentNotice, { bottom: y, marginHorizontal: x }]}
        >
          未能保存本次观看记录
        </Text>
      )}
    </TVFocusGuideView>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, backgroundColor: "#05090c" },
  statusLayer: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  bufferingLayer: { position: "absolute", alignItems: "flex-start" },
  statusPill: {
    maxWidth: "100%",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#354d61",
    backgroundColor: "rgba(16, 28, 42, 0.92)",
  },
  bufferingPill: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7 },
  statusLine: { flexDirection: "row", alignItems: "center", gap: 10 },
  statusText: {
    color: tvColors.text,
    fontSize: 19,
    fontWeight: "600",
    flexShrink: 1,
    textAlign: "center",
  },
  bufferingText: { fontSize: 14 },
  hint: { color: tvColors.secondary, fontSize: 15, textAlign: "center" },
  recentNotice: {
    position: "absolute",
    bottom: 28,
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: "rgba(9, 18, 23, 0.9)",
    color: "#b0c4cb",
    fontSize: 14,
  },
});
