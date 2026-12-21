import { useTheme } from "./theme";
import { useLanguage } from "./i18n/react";
import { t, subscribeLanguage } from "./i18n/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  AppState,
  BackHandler,
  Keyboard,
  StyleSheet,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Channel, Source } from "./domain/types";
import { groupSourceSubscriptions } from "./domain/sourceSubscriptions";
import { ErrorNotice } from "./components/ui";
import { hideToast, showToast, ToastHost } from "./components/Toast";
import { ConsentHost } from "./features/common/ConsentDialog";

import { useChannelFilters } from "./features/channel/useChannelFilters";
import { useSettingsNavigation } from "./features/settings/useSettingsNavigation";
import { SettingsScreen } from "./features/settings/SettingsScreen";
import { hideDiagnostics } from "./features/settings/diagnosticAccess";
import {
  type HeaderProps,
  type ListTab,
  type Tab,
} from "./features/channel/ChannelListParts";
import { ChannelTabs } from "./features/channel/ChannelTabs";
import { useAppSettings } from "./features/home/useAppSettings";
import { useChannelListData } from "./features/home/useChannelListData";
import { usePlayback } from "./features/home/usePlayback";
import { useSourceImport } from "./features/home/useSourceImport";
import { sourceChoiceLabels } from "./features/source/sourceChoiceLabels";
import { useChannelActions } from "./features/home/useChannelActions";
import { useDataControls } from "./features/home/useDataControls";
import { ChannelListPage } from "./features/home/ChannelListPage";
import { useSleepTimer } from "./features/player/useSleepTimer";
import { SleepWarning } from "./features/player/SleepTimerPanel";
import { HomePlayer } from "./features/home/HomePlayer";
import {
  SourceDialogs,
  type SourceEditor,
} from "./features/home/SourceDialogs";
import { StartupScreen } from "./features/home/StartupScreen";
import { FirstRunGuide } from "./features/guide/FirstRunGuide";

/** 手机端首页：顶部选台标签、独立设置页和播放器。 */
export default function App() {
  const { styles: theme } = useTheme();
  useLanguage();
  useEffect(() => hideDiagnostics, []);
  const [error, setError] = useState(""),
    [tab, setTab] = useState<ListTab>("all"),
    [manage, setManage] = useState(false),
    [editor, setEditor] = useState<SourceEditor | null>(null);
  const settingsPage = useSettingsNavigation();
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
  const { sourceId, group, search, query } = filters;
  const list = useChannelListData({
    repo,
    tab,
    sourceId,
    group,
    query,
    reconcileSources: filters.reconcileSources,
  });
  const { changed, channels, sources } = list;
  const sourceLabels = useMemo(() => sourceChoiceLabels(sources), [sources]);
  const sourceCount = useMemo(
    () => groupSourceSubscriptions(sources).length,
    [sources],
  );
  const playback = usePlayback({
    repo,
    setError,
    mounted,
    permissionEpoch: settings.permissionEpoch,
    guardRemote: settings.guardRemote,
    guardPrivateNetwork: settings.guardPrivateNetwork,
    allowPrivateNetworks: settings.allowPrivateNetworks,
    channels,
    listSettled: list.listSettled,
    fullList: list.fullList,
  });
  const { playing, playerMini } = playback;
  const sleepTimer = useSleepTimer(
    !!playing,
    () => {
      playback.closePlayer();
      showToast(t("sleep.stopped"));
    },
    (event) => showToast(t(`sleep.${event}`)),
    repo,
  );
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
    playing,
    onRenamed: (source: Source, name: string) =>
      playback.patchChannels(list.sourceRenamed(source, name)),
    mounted,
    remoteRef: settings.remoteRef,
    permissionEpoch: settings.permissionEpoch,
    guardRemote: settings.guardRemote,
    guardPrivateNetwork: settings.guardPrivateNetwork,
    checkNetwork: settings.checkNetwork,
    reconcilePlayingSources: playback.reconcilePlayingSources,
    reportPlaybackError: () => {
      playback.stopPlayback();
      setError(t("playlist.edit.savedReopen"));
    },
  };
  const pendingSourceEditor = useRef<Source | null>(null);
  const importer = useSourceImport({
    repo,
    setError,
    ...sourceNetwork,
    changed,
    onImported: (fromManagement) => {
      showToast(t("source.added"));
      if (fromManagement) return;
      setManage(false);
      settingsPage.close();
      setTab("all");
      filters.reset();
    },
    onExistingSource: (source) => {
      setError("");
      if (manage) setEditor({ source, page: "details" });
      else {
        pendingSourceEditor.current = source;
        setManage(true);
      }
    },
    onReturnToManagement: () => setManage(true),
  });
  const controls = useDataControls({
    repo,
    setError,
    settings,
    list,
    playback,
    importer,
    filters,
    setTab: (next) => {
      settingsPage.close();
      setTab(next);
    },
  });

  // 进入后台时停止网络任务。iOS 的临时失焦不影响导入和检测。
  const { cancelTask, taskRunning } = importer;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "background") return;
      if (taskRunning()) cancelTask();
    });
    return () => subscription.remove();
  }, [cancelTask, taskRunning]);

  const changeTab = (key: Tab) => {
    if (key === tab) return;
    Keyboard.dismiss();
    if (key === "settings") {
      settingsPage.open();
      return;
    }
    filters.switchTab(tab, key);
    list.restoreOnNextLoad(key);
    setTab(key);
  };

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
        if (editor) return true; // 原生弹层由 onRequestClose 处理放弃修改。
        if (manage) {
          setManage(false);
          return true;
        }
        if (settingsPage.visible) {
          settingsPage.close();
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

  if (!repo)
    return (
      <StartupScreen
        failed={settings.startupFailed}
        onRetry={settings.retryStartup}
      />
    );

  const enabledSources = sources.filter((source) => source.enabled);
  /** 筛选条件变化后，当前标签从顶部重新开始。 */
  const restartList = () => list.scrollToTopOnNextLoad(tab);
  const openSources = () => {
    Keyboard.dismiss();
    setError("");
    setManage(true);
  };
  const listHeaderProps: HeaderProps = {
    tab,
    sources: enabledSources,
    sourceLabels,
    search,
    sourceId,
    groups: list.groups,
    group,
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
    onGroupChange: (nextGroup) => {
      restartList();
      Keyboard.dismiss();
      filters.setGroup(nextGroup);
    },
  };
  const showList = list.hasCurrentList && !list.listError;
  const rows = showList ? channels : [];
  const previous = list.previousTab;
  const visibleHeader = previous
    ? {
        ...listHeaderProps,
        tab: previous.tab,
        search: previous.query,
        group: previous.group,
        sourceId: previous.sourceId,
      }
    : listHeaderProps;
  const showFavorites =
    visibleHeader.tab === "favorites" &&
    (showList || (!!previous && !list.listError));
  const disabledFavoritesError = showFavorites
    ? list.disabledFavoritesError
    : "";
  const playerExpanded = !!playing && !playerMini;
  return (
    <SafeAreaView
      style={theme.screen}
      edges={["top", "bottom", "left", "right"]}
    >
      {/* 展开的播放器覆盖这部分内容，期间需对 TalkBack 隐藏。播放器停靠后，页面仍可使用。 */}
      <View
        style={appStyles.fill}
        {...settingsPage.panHandlers}
        importantForAccessibility={
          playerExpanded ? "no-hide-descendants" : "auto"
        }
        accessibilityElementsHidden={playerExpanded}
      >
        {!!error && !manage && !editor && !importer.form && (
          <View style={appStyles.errorBanner}>
            <ErrorNotice message={error} onDismiss={() => setError("")} />
          </View>
        )}
        <ChannelTabs
          tab={visibleHeader.tab}
          onChange={changeTab}
          settings={settingsPage}
        />
        <View style={appStyles.pages}>
          <View
            style={appStyles.fill}
            pointerEvents={settingsPage.visible ? "none" : "auto"}
            importantForAccessibility={
              settingsPage.visible ? "no-hide-descendants" : "auto"
            }
            accessibilityElementsHidden={settingsPage.visible}
          >
            <ChannelListPage
              key={visibleHeader.tab}
              switchingTab={!!previous}
              initialOffset={list.initialOffset}
              onTabChange={changeTab}
              listRef={list.listRef}
              onListScroll={list.onListScroll}
              onScrollBeginDrag={list.scrollRestore.cancel}
              onScrollSettled={list.saveTabOffset}
              listLoading={list.listLoading && !previous}
              pendingFilter={list.pendingFilter}
              listError={
                list.listError || (!rows.length ? disabledFavoritesError : "")
              }
              listIncomplete={list.listIncomplete}
              listTailError={list.listTailError || disabledFavoritesError}
              headerProps={visibleHeader}
              rows={
                list.pendingFilter || (previous && !list.listError)
                  ? channels
                  : rows
              }
              disabledFavorites={showFavorites ? list.disabledFavorites : []}
              onEnableFavoriteSource={async (id) => {
                const source = sources.find((item) => item.id === id);
                if (source) await controls.setSourceEnabled(source, true);
              }}
              currentChannel={playing}
              emptyActions={{
                hasSources: sources.length > 0,
                hasEnabledSources: enabledSources.length > 0,
                filtered:
                  !!(previous?.query ?? query) ||
                  (visibleHeader.tab === "all" &&
                    (!!visibleHeader.sourceId || visibleHeader.group !== null)),
                onRetry: changed,
                onAddUrl: () => importer.startForm("url"),
                onAddFile: () => importer.startForm("file"),
                onShowAll: () => {
                  setTab("all");
                  filters.reset();
                },
                onResetFilters: () => {
                  Keyboard.dismiss();
                  restartList();
                  filters.reset();
                },
                onManageSources: openSources,
              }}
              artworkEnabled={settings.artworkEnabled}
              onPlay={onRowPlay}
              onFavorite={onRowFavorite}
              onRemoveRecent={
                visibleHeader.tab === "recent" ? onRowRemoveRecent : undefined
              }
              recentBusy={recentBusy}
              reserveMiniBar={!!playing && playerMini}
            />
          </View>
          {settingsPage.visible && (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                theme.screen,
                { transform: [{ translateX: settingsPage.translateX }] },
              ]}
            >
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
                onAllowRemote={settings.guardRemote}
                backgroundPlayback={settings.backgroundPlayback}
                onBackgroundPlaybackChange={(value) =>
                  settings.saveToggle("backgroundPlayback", value)
                }
                miniPlayer={settings.miniPlayer}
                onMiniPlayerChange={(value) =>
                  settings.saveToggle("miniPlayer", value)
                }
                allowPrivateNetworks={settings.allowPrivateNetworks}
                onAllowPrivateNetworksChange={(value) => {
                  if (!value) playback.revokePrivatePlayback();
                  void settings.saveToggle("allowPrivateNetworks", value);
                }}
                onClearAll={controls.clearAll}
                dataError={error}
                onDismissDataError={() => setError("")}
              />
            </Animated.View>
          )}
        </View>
      </View>
      <SourceDialogs
        repo={repo}
        sources={sources}
        managing={manage}
        onManagementShow={() => {
          const source = pendingSourceEditor.current;
          pendingSourceEditor.current = null;
          if (source) setEditor({ source, page: "details" });
        }}
        setManaging={setManage}
        editor={editor}
        setEditor={setEditor}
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
              ? JSON.stringify([tab, sourceId, group, query])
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
  pages: { flex: 1, overflow: "hidden" },
  errorBanner: { padding: 12 },
});
