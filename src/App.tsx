import { useTheme } from "./theme";
import { useLanguage } from "./i18n/react";
import { t, subscribeLanguage } from "./i18n/core";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AppState,
  BackHandler,
  Keyboard,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Channel, Source } from "./domain/types";
import { groupSourceSubscriptions } from "./domain/sourceSubscriptions";
import {
  effectiveCountry,
  regionBasis,
  useRegionPreference,
} from "./features/region/useRegionPreference";
import { ErrorNotice } from "./components/ui";
import { hideToast, showToast, ToastHost } from "./components/Toast";
import { ConsentHost } from "./features/common/ConsentDialog";

import { useChannelFilters } from "./features/channel/useChannelFilters";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { hideDiagnostics } from "./features/settings/diagnosticAccess";
import {
  type HeaderProps,
  type ListTab,
  type Tab,
} from "./features/channel/ChannelListParts";
import { BottomTabs } from "./features/channel/BottomTabs";
import { useAppSettings } from "./features/home/useAppSettings";
import { useChannelListData } from "./features/home/useChannelListData";
import { usePlayback } from "./features/home/usePlayback";
import { useSourceImport } from "./features/home/useSourceImport";
import { sourceChoiceLabels } from "./features/source/sourceChoiceLabels";
import { useSourceTasks } from "./features/home/useSourceTasks";
import { useChannelActions } from "./features/home/useChannelActions";
import { useDataControls } from "./features/home/useDataControls";
import { ChannelListPage } from "./features/home/ChannelListPage";
import { useSleepTimer } from "./features/player/useSleepTimer";
import { SleepWarning } from "./features/player/SleepTimerPanel";
import { HomePlayer } from "./features/home/HomePlayer";
import { SourceDialogs } from "./features/home/SourceDialogs";
import { StartupScreen } from "./features/home/StartupScreen";
import { FirstRunGuide } from "./features/guide/FirstRunGuide";

/**
 * 主页面：底部标签切换频道列表或设置，承载来源对话框和播放器
 * （全屏，或停靠在标签栏上方的小条）。状态及其规则放在
 * features/home 下的各个 hook 中。
 */
export default function App() {
  const { styles: theme } = useTheme();
  useLanguage();
  useEffect(() => hideDiagnostics, []);
  const [error, setError] = useState(""),
    [tab, setTab] = useState<Tab>("all"),
    [manage, setManage] = useState(false),
    [rename, setRename] = useState<Source | null>(null),
    // 停靠播放器下方标签栏的高度。
    [tabsHeight, setTabsHeight] = useState(0);
  useEffect(
    () =>
      subscribeLanguage(() => {
        setError("");
        hideToast();
      }),
    [],
  );
  const settings = useAppSettings({ setError, setTab });
  const { repo, mounted } = settings;
  // 频道页和播放器选台面板共享同一份筛选状态。
  const filters = useChannelFilters();
  const { sourceId, group, language, search, query } = filters;
  const region = useRegionPreference(repo, setError);
  const countryKey = JSON.stringify([
    region.preference.mode,
    region.preference.countryCode,
    region.result.countryCode,
  ]);
  // “定位当前频道”暂时显示所有国家/地区，直到偏好发生变化。
  const countryBypassed = filters.countryBypass === countryKey;
  const list = useChannelListData({
    repo,
    tab,
    sourceId,
    group,
    language,
    query,
    region,
    countryKey,
    countryBypassed,
  });
  const { changed, channels, sources } = list;
  const sourceLabels = useMemo(() => sourceChoiceLabels(sources), [sources]);
  const sourceCount = useMemo(
    () => groupSourceSubscriptions(sources).length,
    [sources],
  );
  const country = countryBypassed
    ? null
    : effectiveCountry(region.preference, region.result, list.facets.countries);
  const playback = usePlayback({
    repo,
    setError,
    mounted,
    permissionEpoch: settings.permissionEpoch,
    guardRemote: settings.guardRemote,
    channels,
    listSettled: list.listSettled,
    fullList: list.fullList,
  });
  const { playing, playerMini } = playback;
  const sleepTimer = useSleepTimer(!!playing, () => {
    playback.closePlayer();
    showToast(t("sleep.stopped"));
  }, (event) => showToast(t(`sleep.${event}`)), repo);
  const actions = useChannelActions({
    repo,
    setError,
    mounted,
    list,
    playback,
  });
  const { recentBusy } = actions;
  // 添加和编辑来源时，用于联网及回传结果的接口。
  const sourceNetwork = {
    mounted,
    remoteRef: settings.remoteRef,
    permissionEpoch: settings.permissionEpoch,
    guardRemote: settings.guardRemote,
    checkNetwork: settings.checkNetwork,
    reconcilePlayingSources: playback.reconcilePlayingSources,
    reportPlaybackError: () => {
      playback.stopPlayback();
      setError(t("playlist.edit.savedReopen"));
    },
  };
  const sourceTasks = useSourceTasks({
    repo,
    setError,
    mounted,
    permissionEpoch: settings.permissionEpoch,
    guardRemote: settings.guardRemote,
    checkNetwork: settings.checkNetwork,
    changed,
  });
  const pendingSourceEditor = useRef<Source | null>(null);
  const importer = useSourceImport({
    repo,
    setError,
    ...sourceNetwork,
    changed,
    onImported: () => {
      // 表单覆盖在管理页上打开；保存列表后显示其频道。
      setManage(false);
      setTab("all");
      filters.reset();
    },
    onExistingSource: (source) => {
      setError("");
      if (manage) setRename(source);
      else {
        pendingSourceEditor.current = source;
        setManage(true);
      }
    },
    onReturnToManagement: () => setManage(true),
    onFillLanguages: (sourceId) => void sourceTasks.runLanguageLookup(sourceId),
  });
  const controls = useDataControls({
    repo,
    setError,
    settings,
    list,
    playback,
    importer,
    sourceTasks,
    region,
    filters,
    setTab,
  });

  // 进入后台时停止网络任务。iOS 的临时失焦不影响导入和检测。
  const { cancelTask, taskRunning } = importer;
  const { stopLanguageLookup } = sourceTasks;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "background") return;
      if (taskRunning()) cancelTask();
      stopLanguageLookup();
    });
    return () => subscription.remove();
  }, [cancelTask, taskRunning, stopLanguageLookup]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        // 展开的播放器接管返回键，停靠小条则交给
        // 先处理当前页面自己的对话框，只有其它层都关闭后才停止播放
        // 处于打开状态。
        if (playing && !playerMini) return false;
        // 表单可能位于编辑页上方，因此先处理表单。
        if (importer.form) {
          void importer.backForm();
          return true;
        }
        if (rename) {
          setRename(null);
          return true;
        }
        if (manage) {
          setManage(false);
          return true;
        }
        return false;
      },
    );
    return () => subscription.remove();
  });

  // 行组件已记忆化；传入稳定的处理函数，再由它调用最新闭包。
  const rowActions = useRef({
    play: (_channel: Channel) => {},
    favorite: (_channel: Channel) => {},
    removeRecent: (_channel: Channel) => {},
  });
  useEffect(() => {
    rowActions.current = {
      play: (channel) => void playback.play(channel),
      favorite: (channel) => void actions.favorite(channel),
      removeRecent: (channel) => {
        setError("");
        void actions
          .removeRecent(channel)
          .catch(() => setError(t("history.removeFailed")));
      },
    };
  });
  const onRowPlay = useCallback(
    (channel: Channel) => rowActions.current.play(channel),
    [],
  );
  const onRowFavorite = useCallback(
    (channel: Channel) => rowActions.current.favorite(channel),
    [],
  );
  const onRowRemoveRecent = useCallback(
    (channel: Channel) => rowActions.current.removeRecent(channel),
    [],
  );

  const changeTab = (key: Tab) => {
    filters.switchTab(
      tab === "settings" ? null : tab,
      key === "settings" ? null : key,
    );
    list.restoreOnNextLoad(key);
    setTab(key);
  };

  if (!repo)
    return (
      <StartupScreen
        failed={settings.startupFailed}
        onRetry={settings.retryStartup}
      />
    );

  const listTab: ListTab = tab === "settings" ? "all" : tab;
  const enabledSources = sources.filter((source) => source.enabled);
  /** 筛选条件变化后，当前标签从顶部重新开始。 */
  const restartList = () => list.scrollToTopOnNextLoad(tab);
  const openSources = () => {
    Keyboard.dismiss();
    setError("");
    setManage(true);
  };
  const listHeaderProps: HeaderProps = {
    tab: listTab,
    sources: enabledSources,
    sourceLabels,
    search,
    sourceId,
    facets: list.facets,
    facetSelection: { country, language, content: group },
    countryHint: countryBypassed
      ? t("region.showingAll")
      : regionBasis(region.preference, region.result, country),
    onManageSources: openSources,
    onSearchChange: (text) => {
      restartList();
      filters.setSearch(text);
    },
    onClearSearch: () => {
      restartList();
      filters.clearSearch();
    },
    onSourceChange: (id) => {
      restartList();
      filters.setSource(id);
    },
    onFacetChange: (selection, kind) => {
      restartList();
      Keyboard.dismiss();
      filters.setFacets(selection);
      if (kind === "country") {
        filters.setCountryBypass(null);
        void region.selectManualCountry(selection.country);
      }
    },
  };
  const showList = list.hasCurrentList && !list.listError;
  const rows = showList ? channels : [];
  const disabledFavoritesError =
    tab === "favorites" && showList ? list.disabledFavoritesError : "";
  const playerExpanded = !!playing && !playerMini;
  return (
    <SafeAreaView
      style={theme.screen}
      edges={["top", "bottom", "left", "right"]}
    >
      {/* 展开的播放器覆盖这部分内容，期间需对 TalkBack 隐藏。播放器停靠后，页面仍可使用。 */}
      <View
        style={appStyles.fill}
        importantForAccessibility={
          playerExpanded ? "no-hide-descendants" : "auto"
        }
        accessibilityElementsHidden={playerExpanded}
      >
        {!!error && !manage && !rename && !importer.form && (
          <View style={appStyles.errorBanner}>
            <ErrorNotice message={error} onDismiss={() => setError("")} />
          </View>
        )}
        {tab === "settings" ? (
          <SettingsScreen
            sleepTimer={sleepTimer}
            reserveMiniBar={!!playing && playerMini}
            repo={repo}
            onRestoreBackup={controls.restoreBackup}
            sourceCount={sourceCount}
            remoteAllowed={settings.remoteAllowed}
            revokePending={settings.revokePending}
            artworkAllowed={settings.artworkAllowed}
            artworkSaving={settings.artworkSaving}
            artworkRevokePending={settings.artworkRevokePending}
            onRetryArtworkRevoke={() => void settings.changeArtwork(false)}
            onArtworkChange={(value) => void settings.changeArtwork(value)}
            onManageSources={openSources}
            onRevoke={() => void controls.revoke()}
            onAllowRemote={() => void settings.guardRemote()}
            miniPlayer={settings.miniPlayer}
            onMiniPlayerChange={(value) =>
              settings.saveToggle("miniPlayer", value)
            }
            onClearAll={controls.clearAll}
            dataError={error}
            onDismissDataError={() => setError("")}
          />
        ) : (
          <ChannelListPage
            listRef={list.listRef}
            scrollY={list.scrollY}
            onListScroll={list.onListScroll}
            onScrollBeginDrag={list.scrollRestore.cancel}
            onScrollSettled={list.saveTabOffset}
            listLoading={list.listLoading}
            pendingFilter={list.pendingFilter}
            listError={
              list.listError || (!rows.length ? disabledFavoritesError : "")
            }
            listIncomplete={list.listIncomplete}
            listTailError={list.listTailError || disabledFavoritesError}
            headerProps={listHeaderProps}
            rows={list.pendingFilter ? channels : rows}
            disabledFavorites={
              tab === "favorites" && showList ? list.disabledFavorites : []
            }
            onEnableFavoriteSource={async (id) => {
              const source = sources.find((item) => item.id === id);
              if (source) await controls.setSourceEnabled(source, true);
            }}
            currentChannel={playing}
            emptyActions={{
              hasSources: sources.length > 0,
              filtered:
                !!query ||
                (tab === "all" &&
                  (!!sourceId ||
                    group !== null ||
                    language !== null ||
                    country !== null)),
              onRetry: changed,
              onAddUrl: () => importer.startForm("url"),
              onAddFile: () => importer.startForm("file"),
              onShowAll: () => {
                setTab("all");
                filters.reset();
                void region.selectManualCountry(null);
              },
              onResetFilters: () => {
                Keyboard.dismiss();
                restartList();
                filters.reset();
                // 清除结果只是临时操作，保留已保存的地区偏好。
                if (tab === "all") filters.setCountryBypass(countryKey);
              },
              onManageSources: openSources,
            }}
            artworkEnabled={settings.artworkEnabled}
            onPlay={onRowPlay}
            onFavorite={onRowFavorite}
            onRemoveRecent={tab === "recent" ? onRowRemoveRecent : undefined}
            recentBusy={recentBusy}
            reserveMiniBar={!!playing && playerMini}
          />
        )}
        <View
          onLayout={(event) => setTabsHeight(event.nativeEvent.layout.height)}
        >
          <BottomTabs tab={tab} onChange={changeTab} />
        </View>
      </View>
      <SourceDialogs
        repo={repo}
        sources={sources}
        managing={manage}
        onManagementShow={() => {
          const source = pendingSourceEditor.current;
          pendingSourceEditor.current = null;
          if (source) setRename(source);
        }}
        setManaging={setManage}
        renaming={rename}
        setRenaming={setRename}
        error={error}
        setError={setError}
        importer={importer}
        onRemoveSource={controls.removeSource}
        onSetSourceEnabled={controls.setSourceEnabled}
        changed={changed}
        editDeps={sourceNetwork}
      />
      <FirstRunGuide
        visible={settings.guideVisible}
        onFinish={(exit) => {
          settings.finishGuide();
          if (exit) importer.startForm(exit);
        }}
      />
      {playing && (
        <HomePlayer
          playing={playing}
          playback={playback}
          sleepDeadline={sleepTimer.deadline}
          settings={settings}
          tabsHeight={tabsHeight}
          error={error}
          onDismissError={() => setError("")}
          onFavorite={(channel) => void actions.favorite(channel)}
          onStarted={actions.recordStarted}
          onRouteResult={actions.rememberStream}
          onAvailability={(channel, ok) =>
            void actions.recordAvailability(channel, ok)
          }
          sheet={{
            filters: listHeaderProps,
            channels: rows,
            rangeKey: list.hasCurrentList
              ? JSON.stringify([
                  tab,
                  sourceId,
                  group,
                  language,
                  countryKey,
                  countryBypassed,
                  query,
                ])
              : null,
            loading: list.listLoading,
            loadingMore: list.listIncomplete && !list.listLoading,
            loadError: list.listLoading
              ? ""
              : list.listError || list.listTailError,
            onRetry: changed,
          }}
        />
      )}
      <ConsentHost />
      {playing && sleepTimer.warning && <SleepWarning timer={sleepTimer} />}
      <ToastHost />
    </SafeAreaView>
  );
}

const appStyles = StyleSheet.create({
  fill: { flex: 1 },
  errorBanner: { padding: 12 },
});
