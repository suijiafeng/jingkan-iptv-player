import { zhHans } from "../../i18n/zhHans";
import { createTvStyles, useTvTheme } from "./tvTheme";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  StyleSheet,
  Text,
  View,
  useTVEventHandler,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { openRepository, type Repository } from "../../data/repository";
import {
  createTvRepository,
  loadTvResumeChannel,
  rawTvGroupKey,
} from "./tvRepository";
import type { Channel, Source } from "../../domain/types";
import { setLanguagePreference } from "../../i18n/core";
import { sourceGroupKey } from "../player/sourceFailover";
import { logDiagnostic } from "../settings/diagnostics";
import { hideDiagnostics } from "../settings/diagnosticAccess";
import { useThemePreference } from "../settings/ThemeRuntime";
import { readThemePreference } from "../settings/themePreference";
import { TvChannelChooser, type TvChooserFocus } from "./TvChannelChooser";
import { TvChannelSearch, type TvChannelSearchHandle } from "./TvChannelSearch";
import {
  buildTvCatalog,
  createTvCatalogCache,
  channelsInCategory,
  browseCategory,
  channelsInScope,
  groupTvChannels,
  type TvLanguageScope,
  type TvCategory,
  type TvCatalog,
} from "./tvCatalog";
import { TvPlayer, type TvRouteOptions } from "./TvPlayer";
import {
  TvPlaybackFailure,
  TvRoutePicker,
  TvStartScreen,
} from "./TvStartScreen";
import { channelTitle } from "../../domain/channelLabels";
import { SleepTimerPanel } from "../player/SleepTimerPanel";
import { useSleepTimer } from "../player/useSleepTimer";
import { TvSettings, type TvSettingsHandle } from "./TvSettings";
import {
  TvButton,
  TvDialog,
  TvLayoutContext,
  TvPanelBackgroundContext,
  TvPlaybackNotice,
  TvTextScaleContext,
} from "./TvUi";
import { getTvLayout, getTvPanelFrame } from "./tvLayout";
import { adjustTvVolume } from "./tvAudio";
import { useTvAvailability } from "./useTvAvailability";
import {
  indexTvChannelOrder,
  nextTvChannel,
  unavailableLast,
} from "./tvChannelOrder";
import {
  defaultTvPreferences,
  readTvPreferences,
  TV_CHOOSER_TIMEOUT_MS,
  TV_LAST_CHANNEL_KEY,
  TV_PREFERENCES_KEY,
  type TvPreferences,
} from "./tvPreferences";

type Layer = "closed" | "channels" | "search" | "settings" | "routes" | "sleep" | "exit";
const TV_CHANNEL_SEARCH_ENABLED = false;

export default function TvApp() {
  const { applyPreference } = useThemePreference();
  const { tvColors, tvPanelBackground } = useTvTheme();
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const [repo, setRepo] = useState<Repository | null>(null);
  const [bootAttempt, setBootAttempt] = useState(0);
  const [revision, setRevision] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sources, setSources] = useState<Source[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [searchChannels, setSearchChannels] = useState<Channel[]>([]);
  const [catalog, setCatalog] = useState<TvCatalog>(() =>
    buildTvCatalog([], []),
  );
  const [readCatalog] = useState(createTvCatalogCache);
  const [playback, setPlayback] = useState<Channel>();
  const [retryKey, setRetryKey] = useState(0);
  const [retryAvailable, setRetryAvailable] = useState(false);
  const [routeOptions, setRouteOptions] = useState<TvRouteOptions>({
    status: "loading",
  });
  const [manualRoute, setManualRoute] = useState<Channel>();
  const [layer, setLayerState] = useState<Layer>("closed");
  const [chooserSession, setChooserSession] = useState(0);
  const [chooserFocus, setChooserFocus] = useState<TvChooserFocus>("channel");
  const [searchScope, setSearchScope] = useState<TvLanguageScope>("chinese");
  const [category, setCategory] = useState<TvCategory>("all");
  const [settingsPage, setSettingsPage] = useState<"sources" | "add">(
    "sources",
  );
  const [preferences, setPreferences] = useState(defaultTvPreferences);
  const preferencesRef = useRef(preferences);
  const preferenceQueue = useRef<Promise<void>>(Promise.resolve());
  const layerRef = useRef<Layer>(layer);
  const playbackRef = useRef(playback);
  const actualSource = useRef<Channel | undefined>(undefined);
  const [actualSourceId, setActualSourceId] = useState<string>();
  const selectionGeneration = useRef(0);
  const pendingImport = useRef<Source | undefined>(undefined);
  const lastChannelStep = useRef(0);
  const loadedRepository = useRef<Repository | null>(null);
  const settingsRef = useRef<TvSettingsHandle>(null);
  const searchRef = useRef<TvChannelSearchHandle>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const lastSaved = useRef("");
  const alive = useRef(true);
  const {
    unavailableKeys,
    setSavedChannels,
    reportPlayback,
    recordPlaybackSuccess,
    routeEvidence,
  } = useTvAvailability({
    repo,
    sourceRevision: revision,
  });
  const channelGroups = useMemo(
    () => groupTvChannels(channels, catalog),
    [channels, catalog],
  );
  const hideUnavailable = preferences.hideUnavailable;
  const orderUnavailable = hideUnavailable ? undefined : unavailableKeys;
  const channelOrders = useMemo(
    () =>
      new Map(
        [...channelGroups].map(([group, rows]) => [
          group,
          indexTvChannelOrder(unavailableLast(rows, orderUnavailable)),
        ]),
      ),
    [channelGroups, orderUnavailable],
  );

  const setLayer = useCallback((next: Layer) => {
    layerRef.current = next;
    setLayerState(next);
    if (idleTimer.current !== undefined) clearTimeout(idleTimer.current);
  }, []);
  const setChannel = useCallback(
    (next: Channel | undefined) => {
      if (
        playbackRef.current?.id !== next?.id ||
        playbackRef.current?.streamUrl !== next?.streamUrl
      ) {
        actualSource.current = undefined;
        setRetryAvailable(false);
        setRouteOptions({ status: "loading" });
        setManualRoute(undefined);
        setActualSourceId(next?.sourceId);
        if (layerRef.current === "routes") setLayer("closed");
      }
      playbackRef.current = next;
      setPlayback(next);
    },
    [setLayer],
  );
  const sleepTimer = useSleepTimer(!!playback, () => {
    selectionGeneration.current++;
    setChannel(undefined);
    setLayer("closed");
    setNotice(zhHans["sleep.stopped"]);
  }, (event) => setNotice(zhHans[`sleep.${event}`]), repo);
  const [dismissedWarning, setDismissedWarning] = useState<number | null>(null);
  const sleepWarning = sleepTimer.warning && dismissedWarning !== sleepTimer.deadline;
  const resetIdle = useCallback(() => {
    if (idleTimer.current !== undefined) clearTimeout(idleTimer.current);
    if (layerRef.current !== "channels" || AppState.currentState !== "active")
      return;
    idleTimer.current = setTimeout(
      () => setLayer("closed"),
      TV_CHOOSER_TIMEOUT_MS,
    );
  }, [setLayer]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (idleTimer.current !== undefined) clearTimeout(idleTimer.current);
    };
  }, []);
  useEffect(() => {
    setLanguagePreference("zh-Hans");
    let current = true;
    void openRepository()
      .then((value) => {
        if (current) setRepo(createTvRepository(value));
      })
      .catch(() => {
        if (current) setError("无法打开本地频道库，请重试。");
      });
    return () => {
      current = false;
    };
  }, [bootAttempt]);

  useEffect(() => {
    if (!repo) return;
    let current = true;
    const initial = loadedRepository.current !== repo;
    const generation = selectionGeneration.current;
    const hadPlayback = !!playbackRef.current;
    void (async () => {
      try {
        let saved: { id?: string; groupKey?: string } = {};
        let resumed: Channel | undefined;
        if (initial) {
          const [prefs, lastChannel, theme] = await Promise.all([
            readTvPreferences(repo),
            repo.getSetting<{ id?: string; groupKey?: string }>(
              TV_LAST_CHANNEL_KEY,
              {},
            ),
            readThemePreference(repo),
          ]);
          if (!current) return;
          saved = lastChannel;
          preferencesRef.current = prefs;
          setPreferences(prefs);
          applyPreference(theme);
          // The first frame can load while the full directory is being indexed.
          resumed = await loadTvResumeChannel(repo, saved).catch(() => undefined);
          if (!current) return;
          if (resumed && !playbackRef.current) setChannel(resumed);
        }

        const [nextSources, nextChannels, metadata, nextSearchChannels] =
          await Promise.all([
            repo.listSources(),
            repo.listChannels(),
            repo.listChannelCatalogMetadata(),
            TV_CHANNEL_SEARCH_ENABLED
              ? repo.listChannels({ includeVariants: true })
              : [],
          ]);
        if (!current) return;
        const nextCatalog = readCatalog(metadata, nextSources);
        let nextPlayback: Channel | undefined;
        let message = "";
        if (initial) {
          if (resumed) {
            const loaded = await repo.getChannel(resumed.id);
            if (loaded?.active && loaded.streamUrl === resumed.streamUrl)
              nextPlayback = loaded;
          }
          if (typeof saved.groupKey === "string" && saved.groupKey) {
            if (!nextPlayback) {
              let variants = await repo.listChannelSources(
                saved.groupKey,
                saved.id,
              );
              if (!variants.length && typeof saved.id === "string") {
                const previous = await repo.getChannel(saved.id);
                if (previous?.active)
                  variants = await repo.listChannelSources(
                    sourceGroupKey(previous),
                    previous.id,
                  );
              }
              nextPlayback =
                variants.find((item) => item.id === saved.id) ?? variants[0];
            }
            if (!nextPlayback && nextChannels.length)
              message = "上次观看的频道已失效，请重新选台。";
          } else {
            [nextPlayback] = await repo.listChannels({ mode: "recent", limit: 1 });
          }
        } else {
          const base = playbackRef.current;
          const actual = actualSource.current ?? base;
          if (base && actual) {
            const variants = await repo.listChannelSources(
              sourceGroupKey(actual),
              actual.id,
            );
            if (!current) return;
            const stillValid = variants.find((item) => item.id === actual.id);
            nextPlayback =
              stillValid?.streamUrl === actual.streamUrl
                ? base
                : (stillValid ?? variants[0]);
            if (!nextPlayback && nextChannels.length)
              message = "当前频道已不可用，请重新选台。";
          }
        }
        const imported = pendingImport.current;
        if (imported && !playbackRef.current) {
          const importedKeys = new Set(
            metadata
              .filter((item) => item.sourceId === imported.id)
              .map((item) => item.groupKey),
          );
          const importedChannels = nextChannels.filter((item) =>
            importedKeys.has(sourceGroupKey(item)),
          );
          const importedChinese = channelsInScope(
            importedChannels,
            "chinese",
            nextCatalog,
          );
          const pool = importedChinese.length
            ? importedChinese
            : channelsInScope(nextChannels, "chinese", nextCatalog);
          const candidates = pool.length
            ? pool
            : importedChannels.length
              ? importedChannels
              : nextChannels;
          nextPlayback = channelsInCategory(
            candidates,
            browseCategory(candidates, nextCatalog),
            nextCatalog,
          )[0];
        }
        if (!current) return;
        loadedRepository.current = repo;
        setSources(nextSources);
        setChannels(nextChannels);
        setSavedChannels(nextChannels);
        setSearchChannels(nextSearchChannels);
        setCatalog(nextCatalog);
        setError("");
        setReady(true);
        const selectionUnchanged = generation === selectionGeneration.current;
        if (selectionUnchanged) setChannel(nextPlayback);
        if (selectionUnchanged && (initial || (!hadPlayback && imported))) {
          setCategory(browseCategory(nextChannels, nextCatalog, nextPlayback));
        }
        if (message && selectionUnchanged) setNotice(message);
        if (imported) {
          pendingImport.current = undefined;
          setNotice(`已添加 ${imported.channelCount} 个频道`);
          if (layerRef.current !== "exit") setLayer("closed");
        }
        if (initial) {
          if (layerRef.current !== "exit")
            setLayer(
              !nextPlayback && nextChannels.length ? "channels" : "closed",
            );
          setChooserSession((value) => value + 1);
        } else if (
          !imported &&
          selectionUnchanged &&
          hadPlayback &&
          !nextPlayback &&
          layerRef.current !== "settings" &&
          layerRef.current !== "search" &&
          layerRef.current !== "exit"
        ) {
          setLayer(nextChannels.length ? "channels" : "closed");
          setCategory(browseCategory(nextChannels, nextCatalog));
          setChooserSession((value) => value + 1);
        }
      } catch {
        if (current) {
          setError("无法读取本地频道，请重试。");
          if (layerRef.current === "settings")
            setNotice("频道列表未能更新，请返回后重试。");
        }
      }
    })();
    return () => {
      current = false;
    };
  }, [
    repo,
    revision,
    readCatalog,
    setChannel,
    setLayer,
    applyPreference,
    setSavedChannels,
  ]);

  useEffect(() => {
    resetIdle();
    return () => {
      if (idleTimer.current !== undefined) clearTimeout(idleTimer.current);
    };
  }, [layer, chooserSession, resetIdle]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") resetIdle();
      else if (idleTimer.current !== undefined) clearTimeout(idleTimer.current);
    });
    return () => subscription.remove();
  }, [resetIdle]);
  const showChooser = useCallback(
    (focus: TvChooserFocus) => {
      setChooserFocus(focus);
      setChooserSession((value) => value + 1);
      setLayer("channels");
    },
    [setLayer],
  );
  const openChannels = useCallback(() => {
    const playing = playbackRef.current;
    setCategory(browseCategory(channels, catalog, playing, category));
    showChooser("channel");
  }, [category, channels, catalog, showChooser]);
  const selectableRoutes =
    routeOptions.status === "ready" && routeOptions.routes.length > 1
      ? routeOptions
      : undefined;
  const routeOptionsMessage =
    routeOptions.status === "loading"
      ? "正在读取线路…"
      : routeOptions.status === "error"
        ? "无法读取线路，请重试。"
        : "当前频道没有其他可切换线路。";
  const openRoutes = () => {
    if (layerRef.current !== "closed" || !playbackRef.current) return;
    if (selectableRoutes || routeOptions.status === "loading") {
      setNotice("");
      setLayer("routes");
      return;
    }
    setNotice(routeOptionsMessage);
  };

  useTVEventHandler((event) => {
    if (sleepWarning && layerRef.current === "closed") return;
    // Use the native key classification even while the player is starting.
    if (
      layerRef.current === "closed" &&
      ready &&
      !error &&
      !retryAvailable &&
      channels.length > 0 &&
      (event.eventType === "select" || event.eventType === "longSelect") &&
      (event.eventKeyAction === undefined || Number(event.eventKeyAction) === 1)
    ) {
      if (event.eventType === "longSelect") openRoutes();
      else openChannels();
      return;
    }
    if (
      layerRef.current === "closed" &&
      ready &&
      !error &&
      playbackRef.current &&
      !retryAvailable &&
      ["left", "right", "longLeft", "longRight"].includes(event.eventType) &&
      (event.eventKeyAction === undefined || Number(event.eventKeyAction) === 1)
    ) {
      void adjustTvVolume(
        ["left", "longLeft"].includes(event.eventType) ? -1 : 1,
      )
        .then((result) => {
          if (alive.current && result.fixed)
            setNotice("请使用遥控器音量键调节音量");
        })
        .catch(() => {
          if (alive.current) setNotice("暂时无法调节音量，请使用遥控器音量键");
        });
      return;
    }
    if (
      layerRef.current === "closed" &&
      ready &&
      !error &&
      ["up", "down", "longUp", "longDown"].includes(event.eventType) &&
      // Android TV sends ordinary D-pad events on release by default.
      // Handle that edge only, so a press never skips two channels.
      (event.eventKeyAction === undefined || Number(event.eventKeyAction) === 1)
    ) {
      const now = Date.now();
      if (now - lastChannelStep.current < 280) return;
      lastChannelStep.current = now;
      const playing = playbackRef.current;
      let order = channelOrders.get(category);
      if (
        !order?.channels.length ||
        (playing && !order.positions.has(sourceGroupKey(playing)))
      )
        order = channelOrders.get(
          browseCategory(channels, catalog, playing, category),
        );
      if (!order?.channels.length) return;
      const next = nextTvChannel(
        order,
        playing,
        ["down", "longDown"].includes(event.eventType) ? 1 : -1,
        hideUnavailable ? unavailableKeys : undefined,
      );
      if (!next) {
        if (
          order.channels.length > 1 ||
          (playing && unavailableKeys.has(sourceGroupKey(playing)))
        )
          setNotice("暂时没有其他可切换频道，按 OK 选台");
        return;
      }
      selectionGeneration.current++;
      logDiagnostic("channel_zapped", playing?.id, next.id);
      setChannel(next);
      setRetryKey((value) => value + 1);
      setNotice(next.name);
      return;
    }
    if (
      [
        "up",
        "down",
        "left",
        "right",
        "select",
        "longSelect",
        "longUp",
        "longDown",
        "longLeft",
        "longRight",
      ].includes(event.eventType)
    )
      resetIdle();
  });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3200);
    return () => clearTimeout(timer);
  }, [notice]);
  const onRetryAvailable = useCallback(
    (channel: Channel, available: boolean) => {
      const current = playbackRef.current;
      if (
        alive.current &&
        current &&
        sourceGroupKey(current) === sourceGroupKey(channel)
      )
        setRetryAvailable(available);
    },
    [],
  );
  const onRouteOptionsChange = useCallback(
    (channel: Channel, options: TvRouteOptions) => {
      const current = playbackRef.current;
      if (
        !alive.current ||
        current?.id !== channel.id ||
        current.streamUrl !== channel.streamUrl
      )
        return;
      setRouteOptions(options);
    },
    [],
  );
  const onAvailability = useCallback(
    (channel: Channel, unavailable: boolean) => {
      const current = playbackRef.current;
      const key = sourceGroupKey(channel);
      if (!alive.current || !current || sourceGroupKey(current) !== key) return;
      reportPlayback(channel, unavailable);
    },
    [reportPlayback],
  );

  const openSearch = () => {
    setSearchScope(category === "international" ? "international" : "chinese");
    setLayer("search");
  };
  const closeSearch = () => showChooser("search");
  const openSettings = (page: "sources" | "add" = "sources") => {
    setSettingsPage(page);
    setLayer("settings");
  };
  const closeSettings = () => {
    if (channels.length) showChooser("settings");
    else setLayer("closed");
  };
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (sleepWarning && layerRef.current === "closed") {
          setDismissedWarning(sleepTimer.deadline);
          return true;
        }
        if (layerRef.current === "settings")
          return settingsRef.current?.back() ?? true;
        if (layerRef.current === "search")
          return searchRef.current?.back() ?? true;
        if (
          layerRef.current === "channels" ||
          layerRef.current === "routes" ||
          layerRef.current === "sleep" ||
          layerRef.current === "exit"
        ) {
          setLayer("closed");
          return true;
        }
        setLayer("exit");
        return true;
      },
    );
    return () => subscription.remove();
  }, [setLayer, sleepWarning, sleepTimer.deadline]);

  const play = (channel: Channel) => {
    logDiagnostic("channel_selected", playbackRef.current?.id, channel.id);
    selectionGeneration.current++;
    setManualRoute(undefined);
    actualSource.current = undefined;
    setActualSourceId(channel.sourceId);
    setChannel(channel);
    setRetryAvailable(false);
    setRetryKey((value) => value + 1);
    setLayer("closed");
    setNotice("");
  };
  const favoritePending = useRef(new Set<string>());
  const favorite = (channel: Channel) => {
    if (!repo) return;
    const key = sourceGroupKey(channel);
    if (favoritePending.current.has(key)) return;
    favoritePending.current.add(key);
    resetIdle();
    void repo
      .toggleFavorite(channel.id)
      .then((selected) => {
        if (!alive.current) return;
        setChannels((items) =>
          items.map((row) =>
            sourceGroupKey(row) === key ? { ...row, favorite: selected } : row,
          ),
        );
        setSearchChannels((items) =>
          items.map((row) =>
            sourceGroupKey(row) === key ? { ...row, favorite: selected } : row,
          ),
        );
        if (playbackRef.current && sourceGroupKey(playbackRef.current) === key)
          setChannel({ ...playbackRef.current, favorite: selected });
        setNotice(selected ? "已收藏频道" : "已取消收藏");
      })
      .catch(() => {
        if (alive.current) setNotice("无法更新收藏，请重试。");
      })
      .finally(() => favoritePending.current.delete(key));
  };
  const onStarted = useCallback(
    (channel: Channel) => {
      const current = playbackRef.current;
      if (
        !alive.current ||
        !current ||
        sourceGroupKey(current) !== sourceGroupKey(channel)
      )
        return;
      actualSource.current = channel;
      recordPlaybackSuccess(channel);
      setActualSourceId(channel.sourceId);
      if (!repo || lastSaved.current === channel.id) return;
      lastSaved.current = channel.id;
      void repo
        .setSetting(TV_LAST_CHANNEL_KEY, {
          id: channel.id,
          groupKey: rawTvGroupKey(channel),
        })
        .catch(() => {
          if (!alive.current) return;
          if (lastSaved.current === channel.id) lastSaved.current = "";
          setNotice("未能保存上次观看的频道。");
        });
    },
    [repo, recordPlaybackSuccess],
  );
  const savePreferences = useCallback(
    (patch: Partial<TvPreferences>) => {
      if (!repo) return Promise.reject(new Error("频道库尚未就绪"));
      const next = preferenceQueue.current.then(async () => {
        const value = { ...preferencesRef.current, ...patch };
        await repo.setSetting(TV_PREFERENCES_KEY, value);
        if (alive.current) {
          preferencesRef.current = value;
          setPreferences(value);
        }
      });
      preferenceQueue.current = next.catch(() => undefined);
      return next;
    },
    [repo],
  );
  const scale = preferences.fontSize === "large" ? 1.15 : 1;
  const tvLayout = getTvLayout(width, height);
  const panelFrame = getTvPanelFrame(
    tvLayout,
    !!playback,
    layer === "settings",
  );
  const panelBackground = playback
    ? tvPanelBackground[preferences.background]
    : undefined;
  const noChannels = ready && channels.length === 0;
  const noSources = sources.length === 0;
  const enabledSources = sources.filter((source) => source.enabled);
  const noSelectedChannels =
    enabledSources.some((source) => source.channelCount > 0) &&
    enabledSources.every((source) => source.visibleChannelCount === 0);

  const screen = (
    <TvTextScaleContext.Provider value={scale}>
      <View style={styles.root}>
        <StatusBar hidden />
        {playback && repo && (
          <TvPlayer
            channel={playback}
            repository={repo}
            overlayVisible={layer !== "closed" || retryAvailable || !!notice || sleepWarning}
            sleepDeadline={sleepTimer.deadline}
            retryKey={retryKey}
            manualRoute={manualRoute}
            startImmediately={!ready}
            sourcesRevision={revision}
            contentFit={preferences.contentFit}
            autoFallback={preferences.autoFallback}
            routeEvidence={routeEvidence}
            onStarted={onStarted}
            onAvailability={onAvailability}
            onRetryAvailable={onRetryAvailable}
            onRouteOptionsChange={onRouteOptionsChange}
          />
        )}
        {((!ready && !playback) || error) && layer !== "settings" && layer !== "exit" ? (
          <View
            style={[
              styles.empty,
              { paddingHorizontal: tvLayout.x, paddingVertical: tvLayout.y },
            ]}
          >
            <View
              style={[
                styles.welcomeCard,
                tvLayout.compact && styles.compactWelcome,
              ]}
            >
              <Text style={styles.welcomeBrand}>静看 TV</Text>
              {!error && <ActivityIndicator color={tvColors.accent} />}
              <Text style={[styles.emptyTitle, { fontSize: 20 * scale }]}>
                {error || "正在打开频道库…"}
              </Text>
              {!!error && (
                <TvButton
                  compactAction
                  title="重试"
                  preferred
                  style={styles.emptyButton}
                  onPress={() => {
                    setError("");
                    if (repo) setRevision((value) => value + 1);
                    else setBootAttempt((value) => value + 1);
                  }}
                />
              )}
            </View>
          </View>
        ) : noChannels && noSources && layer === "closed" ? (
          <TvStartScreen onAdd={() => openSettings("add")} />
        ) : noChannels && layer === "closed" ? (
          <View
            style={[
              styles.empty,
              { paddingHorizontal: tvLayout.x, paddingVertical: tvLayout.y },
            ]}
          >
            <View
              style={[
                styles.welcomeCard,
                tvLayout.compact && styles.compactWelcome,
              ]}
            >
              <Text style={styles.welcomeBrand}>静看 TV</Text>
              <Text style={[styles.emptyTitle, { fontSize: 29 * scale }]}>
                {noSelectedChannels ? "尚未选择观看频道" : "没有可播放的频道"}
              </Text>
              <Text style={[styles.emptyHint, { fontSize: 16 * scale }]}>
                {noSelectedChannels
                  ? "在播放源中勾选频道。"
                  : "请启用播放源，或刷新节目单。"}
              </Text>
              <TvButton
                compactAction
                title="管理播放源"
                preferred
                style={styles.emptyButton}
                onPress={() => openSettings("sources")}
              />
            </View>
          </View>
        ) : ready && layer === "closed" && playback && retryAvailable ? (
          <TvPlaybackFailure
            channel={channelTitle(playback.name).title}
            onRetry={() => {
              setRetryAvailable(false);
              setNotice("");
              setRetryKey((value) => value + 1);
            }}
            onChoose={openChannels}
            onSwitchRoute={selectableRoutes ? openRoutes : undefined}
          />
        ) : ready && layer === "closed" ? (
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel="打开频道列表"
            accessibilityHint={playback ? "长按确定键换线路" : undefined}
            accessibilityActions={[
              { name: "activate", label: "打开频道列表" },
              ...(playback ? [{ name: "longpress", label: "换线路" }] : []),
            ]}
            onAccessibilityAction={(event) => {
              if (layerRef.current !== "closed") return;
              if (event.nativeEvent.actionName === "longpress") openRoutes();
              else if (event.nativeEvent.actionName === "activate") openChannels();
            }}
            focusable
            hasTVPreferredFocus
            style={styles.fullscreenTarget}
          >
            {!playback && (
              <Text style={[styles.emptyHint, { fontSize: 16 * scale }]}>
                按 OK 选择频道
              </Text>
            )}
          </View>
        ) : null}
        {ready &&
          repo &&
          (layer === "channels" ||
            layer === "search" ||
            layer === "settings") && (
            <View
              testID="tv-screen-panel"
              style={[
                styles.overlay,
                {
                  ...panelFrame,
                  backgroundColor: panelBackground ?? tvColors.sidebar,
                },
              ]}
            >
              {layer === "channels" ? (
                <TvChannelChooser
                  key={chooserSession}
                  categoryRows={channelGroups.get(category) ?? []}
                  category={category}
                  initialFocus={chooserFocus}
                  current={playback}
                  unavailableKeys={unavailableKeys}
                  hideUnavailable={hideUnavailable}
                  onCategory={setCategory}
                  onPlay={play}
                  onFavorite={favorite}
                  onSettings={() => openSettings()}
                  onOpenSleepTimer={playback ? () => setLayer("sleep") : undefined}
                  onSearch={TV_CHANNEL_SEARCH_ENABLED ? openSearch : undefined}
                  onActivity={resetIdle}
                />
              ) : layer === "search" ? (
                <TvChannelSearch
                  ref={searchRef}
                  channels={searchChannels}
                  catalog={catalog}
                  initialScope={searchScope}
                  current={playback}
                  unavailableKeys={unavailableKeys}
                  hideUnavailable={preferences.hideUnavailable}
                  onPlay={(channel) => {
                    setCategory(
                      browseCategory(channels, catalog, channel, category),
                    );
                    play(channel);
                  }}
                  onFavorite={favorite}
                  onClose={closeSearch}
                />
              ) : (
                <TvSettings
                  ref={settingsRef}
                  repository={repo}
                  sources={sources}
                  initialPage={settingsPage}
                  currentSourceId={actualSourceId ?? playback?.sourceId}
                  preferences={preferences}
                  onPreferencesChange={savePreferences}
                  onChanged={() => setRevision((value) => value + 1)}
                  onClose={closeSettings}
                  onImported={(source) => {
                    pendingImport.current = source;
                  }}
                />
              )}
            </View>
          )}
        {layer === "routes" && playback && (
          <TvRoutePicker
            channel={channelTitle(playback.name).title}
            routes={selectableRoutes?.routes ?? []}
            currentRouteId={selectableRoutes?.current.id}
            status={selectableRoutes ? undefined : routeOptionsMessage}
            onCancel={() => setLayer("closed")}
            onSelect={(route) => {
              if (layerRef.current !== "routes" || !selectableRoutes) return;
              setLayer("closed");
              if (!retryAvailable && route.id === selectableRoutes.current.id)
                return;
              selectionGeneration.current++;
              logDiagnostic("manual_stream_selected", route.id);
              setManualRoute(route);
              setRetryAvailable(false);
              setRetryKey((value) => value + 1);
            }}
          />
        )}
        {layer === "sleep" && playback && (
          <SleepTimerPanel tv timer={sleepTimer} close={() => setLayer("channels")} />
        )}
        {layer === "closed" && sleepWarning && (
          <TvDialog title="播放将在 1 分钟后停止。" actions={
            <>
              <TvButton title="延长 30 分钟" preferred compactAction onPress={sleepTimer.extend} />
              <TvButton title="取消定时" compactAction onPress={sleepTimer.cancel} />
            </>
          } />
        )}
        {layer === "exit" && (
          <TvDialog
            title="退出静看 TV？"
            actions={
              <>
                <TvButton
                  title="继续观看"
                  preferred
                  compactAction
                  onPress={() => setLayer("closed")}
                />
                <TvButton
                  title="退出应用"
                  compactAction
                  onPress={() => {
                    setLayer("closed");
                    hideDiagnostics();
                    BackHandler.exitApp();
                  }}
                />
              </>
            }
          />
        )}
        {!!notice && layer !== "exit" && <TvPlaybackNotice message={notice} />}
      </View>
    </TvTextScaleContext.Provider>
  );
  return (
    <TvLayoutContext.Provider value={tvLayout}>
      <TvPanelBackgroundContext.Provider value={panelBackground}>
        {screen}
      </TvPanelBackgroundContext.Provider>
    </TvLayoutContext.Provider>
  );
}
const useStyles = createTvStyles(({ tvColors }) => ({
  root: { flex: 1, backgroundColor: tvColors.background },
  fullscreenTarget: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
  },
  overlay: {
    position: "absolute",
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: tvColors.border,
  },
  empty: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  welcomeCard: {
    width: 540,
    maxWidth: "86%",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 24,
    paddingVertical: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tvColors.border,
    backgroundColor: tvColors.sidebar,
  },
  compactWelcome: { paddingVertical: 20, paddingHorizontal: 18 },
  welcomeBrand: {
    color: tvColors.secondary,
    fontSize: 18,
    fontWeight: "600",
  },
  emptyTitle: { color: tvColors.text, fontWeight: "700", textAlign: "center" },
  emptyHint: { color: tvColors.secondary, textAlign: "center" },
  emptyButton: {
    minWidth: 148,
    alignSelf: "center",
    marginTop: 8,
  },
}));
