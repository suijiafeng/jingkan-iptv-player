import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AppNavigation } from './components/AppNavigation';
import type { ActiveTab, ChannelRecord, PlaylistSource } from './types';
import { useAppLibrary, type CommitData, type ImportCommitPayload } from './hooks/useAppLibrary';
import { useAppSettings } from './hooks/useAppSettings';
import { useSourceProber } from './hooks/useSourceProber';
import { clearAllStoredData, loadAppData, updateAppData, type AppStorageData } from './data/storage';
import { createBackupPayload, type RestoreBackupResult } from './data/backup';
import { downloadJsonFile } from './lib/formatters';
import { preferredRouteId } from './lib/mediaRecovery';
import { resolveLocale, t } from './i18n/core';
import { OnboardingView } from './components/OnboardingView';
import { VideoPlayer } from './components/VideoPlayer';
import { ChannelListView } from './components/ChannelListView';
import type { ImportMode } from './components/ImportModal';
import { RouteDrawer } from './components/RouteDrawer';
import { NetworkAuthModal } from './components/NetworkAuthModal';
import { IS_STATIC_PREVIEW } from './previewMode';
import { isHttpOnlyChannel, isHttpOnlyStreamUrl } from './domain/streamProxy';

const SourcesView = lazy(() =>
  import('./components/SourcesView').then((mod) => ({ default: mod.SourcesView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((mod) => ({ default: mod.SettingsView }))
);
const ImportModal = lazy(() =>
  import('./components/ImportModal').then((mod) => ({ default: mod.ImportModal }))
);

const DEFAULT_IMPORT_MODE = IS_STATIC_PREVIEW ? 'file' : 'url';

function readLibrary() {
  try {
    return loadAppData();
  } catch {
    return null;
  }
}

export default function App() {
  const [data, setData] = useState(readLibrary);
  const [writeFailed, setWriteFailed] = useState(false);
  const reload = useCallback(() => setData(readLibrary()), []);
  useEffect(() => {
    window.addEventListener('storage', reload);
    return () => window.removeEventListener('storage', reload);
  }, [reload]);

  const commit = useCallback<CommitData>((update) => {
    let skipped = false;
    const saved = updateAppData((previous) => {
      const patch = update(previous);
      skipped = patch === null;
      return patch;
    });
    if (saved) setData(saved);
    setWriteFailed(!saved && !skipped);
    return Boolean(saved);
  }, []);

  if (!data) {
    const locale = resolveLocale('system');
    return <main className="standby min-h-dvh text-center p-6">
      <div className="standby-content gap-6">
        <p role="alert">{t(locale, '无法读取本机数据，请检查浏览器存储')}</p>
        <button type="button" onClick={reload}>{t(locale, '重试')}</button>
      </div>
    </main>;
  }

  return <Workspace data={data} commit={commit} reload={reload} writeFailed={writeFailed} />;
}

function Workspace({ data, commit, reload, writeFailed }: {
  data: AppStorageData;
  commit: CommitData;
  reload: () => void;
  writeFailed: boolean;
}) {
  const library = useAppLibrary(data, commit);
  const settings = useAppSettings(data, commit);
  const [serverSupportsPrivateNetworks, setServerSupportsPrivateNetworks] = useState(!IS_STATIC_PREVIEW);
  useEffect(() => {
    if (IS_STATIC_PREVIEW) return;
    const controller = new AbortController();
    fetch('/api/capabilities', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (typeof payload?.allowPrivateNetwork === 'boolean') {
          setServerSupportsPrivateNetworks(payload.allowPrivateNetwork);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const effectiveAllowPrivateNetworks =
    !IS_STATIC_PREVIEW && serverSupportsPrivateNetworks && settings.permissions.allowPrivateNetworks;

  const { failedProbeSourceId, probingSourceId, probeSourceRoutes, stopProbe } = useSourceProber(
    library.rawChannels,
    library.sources,
    settings.permissions.allowPlaylistNetwork,
    effectiveAllowPrivateNetworks,
    library.applyProbeResults
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('channels');
  const [activeMemberIds, setActiveMemberIds] = useState<string[]>([]);
  const [activeRouteId, setActiveRouteId] = useState<string>();
  const [isManualMiniMode, setIsManualMiniMode] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);

  // Modal & Drawer state
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importInitialMode, setImportInitialMode] = useState<ImportMode>(DEFAULT_IMPORT_MODE);
  const [editingSource, setEditingSource] = useState<PlaylistSource | null>(null);
  const [isRouteDrawerOpen, setIsRouteDrawerOpen] = useState(false);

  // Network authorization gate
  const [isNetworkAuthOpen, setIsNetworkAuthOpen] = useState(false);
  const [pendingAuthorizedAction, setPendingAuthorizedAction] = useState<
    (() => void) | null
  >(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  const activeChannel = useMemo(() => {
    for (const id of activeMemberIds) {
      const channel = library.visibleByMember.get(id);
      if (channel) return channel;
    }
    return null;
  }, [library.visibleByMember, activeMemberIds]);
  const activeRouteIndex = useMemo(() => {
    if (!activeChannel) return 0;
    const found = activeChannel.routes.findIndex((route) => route.id === activeRouteId);
    if (found >= 0 && (!IS_STATIC_PREVIEW || !isHttpOnlyStreamUrl(activeChannel.routes[found].url))) {
      return found;
    }
    if (IS_STATIC_PREVIEW) {
      const firstHttps = activeChannel.routes.findIndex((route) => !isHttpOnlyStreamUrl(route.url));
      if (firstHttps >= 0) return firstHttps;
    }
    return Math.max(0, found);
  }, [activeChannel, activeRouteId]);

  useEffect(() => {
    if (!activeChannel) {
      setIsRouteDrawerOpen(false);
      if (activeMemberIds.length) setActiveMemberIds([]);
      return;
    }
    const members = activeChannel.memberIds;
    if (
      members.length !== activeMemberIds.length ||
      members.some((id, index) => id !== activeMemberIds[index])
    ) {
      setActiveMemberIds(members);
    }
    setActiveRouteId(activeChannel.routes[activeRouteIndex]?.id);
  }, [activeChannel, activeMemberIds, activeRouteIndex]);

  const handleSelectChannel = useCallback(
    (channel: ChannelRecord) => {
      const selected = library.visibleByMember.get(channel.id);
      if (!selected) return;
      if (IS_STATIC_PREVIEW && isHttpOnlyChannel(selected.routes)) return;
      setActiveMemberIds(selected.memberIds);
      setActiveRouteId(preferredRouteId(selected, library.recentEntries, IS_STATIC_PREVIEW));
      setIsManualMiniMode(false);
    },
    [library.visibleByMember, library.recentEntries]
  );

  const handleSelectRouteIndex = useCallback((index: number) => {
    const route = activeChannel?.routes[index];
    if (!route) return;
    if (IS_STATIC_PREVIEW && isHttpOnlyStreamUrl(route.url)) return;
    setActiveRouteId(route.id);
  }, [activeChannel]);

  const requireNetworkAuthorization = useCallback(
    (onAuthorized: () => void) => {
      if (settings.permissions.allowPlaylistNetwork) {
        onAuthorized();
        return;
      }
      setPendingAuthorizedAction(() => onAuthorized);
      setIsNetworkAuthOpen(true);
    },
    [settings.permissions.allowPlaylistNetwork]
  );

  const handleApproveNetworkAuth = useCallback(() => {
    if (!settings.grantPlaylistNetworkAccess()) return;
    setIsNetworkAuthOpen(false);
    const queuedAction = pendingAuthorizedAction;
    setPendingAuthorizedAction(null);
    if (queuedAction) queuedAction();
  }, [settings.grantPlaylistNetworkAccess, pendingAuthorizedAction]);

  const handleConfirmImport = useCallback(
    (payload: ImportCommitPayload) => {
      const result = library.commitImportedSource(payload);
      if (result !== 'saved') return result;
      setEditingSource(null);
      setActiveTab((tab) => (tab === 'settings' ? tab : 'channels'));
      return result;
    },
    [library.commitImportedSource]
  );

  const handleProbeSource = useCallback(
    (sourceId: string) => {
      requireNetworkAuthorization(() => {
        void probeSourceRoutes(sourceId);
      });
    },
    [requireNetworkAuthorization, probeSourceRoutes]
  );

  const handleExportBackup = useCallback(() => {
    const backupPayload = createBackupPayload(loadAppData());
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadJsonFile(`jingkan-tv-backup-${dateStamp}.json`, backupPayload);
  }, []);

  const handleRestoreBackup = useCallback(
    (restored: RestoreBackupResult): { ok: boolean; message: string } => {
      try {
        if (!library.replaceLibraryFromBackup(restored)) {
          return {
            ok: false,
            message: t(settings.locale, '保存失败，请检查浏览器存储空间和权限'),
          };
        }
        stopProbe();
        setActiveMemberIds([]);

        const nextLocale = resolveLocale(restored.language, settings.systemLanguage);
        return {
          ok: true,
          message: t(
            nextLocale,
            '已恢复 {sources} 个来源、{channels} 个频道和 {favorites} 个收藏。权限和语言已重置。',
            {
              sources: restored.sources.length,
              channels: restored.channels.length,
              favorites: restored.favoriteIds.length,
            }
          ),
        };
      } catch {
        return {
          ok: false,
          message: t(settings.locale, '备份文件格式无效或已损坏。'),
        };
      }
    },
    [
      library.replaceLibraryFromBackup,
      stopProbe,
      settings.systemLanguage,
      settings.locale,
    ]
  );

  const handleClearAllData = useCallback(() => {
    if (!clearAllStoredData()) return false;
    stopProbe();
    reload();
    setActiveMemberIds([]);
    setIsManualMiniMode(false);
    setActiveTab('channels');
    return true;
  }, [reload, stopProbe]);

  const openImportDialog = useCallback(
    (mode: ImportMode, sourceToEdit?: PlaylistSource) => {
      setEditingSource(sourceToEdit ?? null);
      setImportInitialMode(mode);
      setIsImportModalOpen(true);
    },
    []
  );

  const isPlayerTab = activeTab !== 'settings';
  const hasSources = library.sources.length > 0;
  const shouldShowOnboarding = !hasSources && isPlayerTab;
  const shouldFloatPlayer =
    Boolean(activeChannel) &&
    (isManualMiniMode || (!isPlayerTab && settings.preferences.backgroundPlayback));
  const playableChannels = useMemo(
    () =>
      IS_STATIC_PREVIEW
        ? library.mergedChannels.filter((ch) => !isHttpOnlyChannel(ch.routes))
        : library.mergedChannels,
    [library.mergedChannels]
  );
  const lastPlayed = library.recentEntries.find((entry) => {
    const visible = library.visibleByMember.get(entry.channelId);
    return Boolean(visible && (!IS_STATIC_PREVIEW || !isHttpOnlyChannel(visible.routes)));
  });
  const shouldDockPlayer = hasSources && isPlayerTab && !shouldFloatPlayer;

  const hideSidebar = isDesktopSidebarCollapsed && Boolean(activeChannel);

  return (
    <div className="isolate min-h-dvh flex flex-col bg-canvas text-foreground">
      {!shouldShowOnboarding && (
        <AppNavigation
          activeTab={activeTab}
          locale={settings.locale}
          hasSources={hasSources}
          onNavigate={(tab) => {
            setActiveTab(tab);
            setIsDesktopSidebarCollapsed(false);
          }}
          onChangeTheme={(theme) => settings.updatePreferences({ theme })}
          onImport={isPlayerTab ? () => openImportDialog(DEFAULT_IMPORT_MODE) : undefined}
        />
      )}

      {writeFailed && !isNetworkAuthOpen && !isImportModalOpen && (
        <p role="alert" className="sticky top-[var(--header-height)] z-40 bg-canvas px-4 py-3 text-center text-sm text-danger">
          {t(settings.locale, '保存失败，请检查浏览器存储空间和权限')}
        </p>
      )}
      {/* Main Content Workspace */}
      <main
        className={`flex-1 w-full mx-auto ${
          shouldShowOnboarding
            ? 'relative'
            : shouldDockPlayer
            ? 'pb-24 md:pb-8 lg:pb-0'
            : 'workspace-page max-w-[1600px] px-4 sm:px-6 lg:px-8 pt-5 sm:pt-8 pb-24 md:pb-10'
        }`}
      >
        {shouldShowOnboarding ? (
          <OnboardingView
            locale={settings.locale}
            onStartImport={() => openImportDialog(DEFAULT_IMPORT_MODE)}
          />
        ) : (
          <div
            className={
              shouldDockPlayer
                ? hideSidebar
                  ? 'grid grid-cols-1 gap-2 lg:block'
                  : 'library-dock grid grid-cols-1 items-start gap-2'
                : 'w-full'
            }
          >
            {/* Keep the same player mounted when switching between docked and floating mode. */}
            {(shouldDockPlayer || shouldFloatPlayer) && (
              <div className={shouldDockPlayer ? 'player-column' : 'contents'}>
                <VideoPlayer
                  locale={settings.locale}
                  channel={activeChannel}
                  lastChannel={lastPlayed && library.visibleByMember.get(lastPlayed.channelId)}
                  allChannels={playableChannels}
                  activeRouteIndex={activeRouteIndex}
                  isFavorite={
                    activeChannel
                      ? library.favoriteIdSet.has(activeChannel.id)
                      : false
                  }
                  isMiniMode={shouldFloatPlayer}
                  isDesktopSidebarOpen={!isDesktopSidebarCollapsed}
                  disableShortcuts={
                    isImportModalOpen || isRouteDrawerOpen || isNetworkAuthOpen
                  }
                  preferences={settings.preferences}
                  allowPrivateNetworks={effectiveAllowPrivateNetworks}
                  onSelectChannel={handleSelectChannel}
                  onSelectRouteIndex={handleSelectRouteIndex}
                  onPlaybackHistory={library.recordRecentPlayback}
                  onOpenRouteDrawer={() => setIsRouteDrawerOpen(true)}
                  onToggleFavorite={library.toggleFavoriteChannel}
                  onToggleDesktopSidebar={() =>
                    setIsDesktopSidebarCollapsed((previous) => !previous)
                  }
                  onToggleMiniMode={(nextMini) => {
                    setIsManualMiniMode(nextMini);
                    if (!nextMini && !isPlayerTab) {
                      setActiveTab('channels');
                    }
                  }}
                  onClosePlayer={() => {
                    setActiveMemberIds([]);
                    setIsManualMiniMode(false);
                    setIsDesktopSidebarCollapsed(false);
                  }}
                />
              </div>
            )}

            {/* Active Tab View */}
            <div
              className={
                shouldDockPlayer
                  ? hideSidebar
                    ? 'lg:hidden'
                    : 'min-w-0'
                  : isPlayerTab
                    ? 'max-w-4xl mx-auto lg:mr-84 min-[1570px]:mx-auto'
                    : shouldFloatPlayer
                      ? 'w-full lg:pr-84 lg:pb-12'
                      : 'w-full'
              }
            >
              {isPlayerTab && (
                <ChannelListView
                  key={activeTab}
                  mode={activeTab}
                  locale={settings.locale}
                  channels={library.mergedChannels}
                  sources={library.sources}
                  favoriteIdSet={library.favoriteIdSet}
                  recentEntries={library.recentEntries}
                  activeChannelId={activeChannel?.id ?? null}
                  showChannelLogos={settings.permissions.showChannelLogos}
                  onSelectChannel={handleSelectChannel}
                  onToggleFavorite={library.toggleFavoriteChannel}
                  onRemoveRecent={library.removeRecentPlayback}
                  onClearRecent={library.clearRecentPlayback}
                  onCollapseDesktopSidebar={
                    shouldDockPlayer && Boolean(activeChannel)
                      ? () => setIsDesktopSidebarCollapsed(true)
                      : undefined
                  }
                />
              )}

              {activeTab === 'settings' && (
                <Suspense fallback={null}>
                  <SettingsView
                    locale={settings.locale}
                    sourceManagement={
                      <SourcesView
                        locale={settings.locale}
                        sources={library.sources}
                        failedProbeSourceId={failedProbeSourceId}
                        probingSourceId={probingSourceId}
                        onAddSource={() => openImportDialog(DEFAULT_IMPORT_MODE)}
                        onEditSource={(source) =>
                          openImportDialog(source.kind === 'url' ? 'url' : 'file', source)
                        }
                        onToggleSourceEnabled={library.toggleSourceEnabled}
                        onDeleteSource={library.removeSource}
                        onStopProbe={stopProbe}
                        onProbeSource={IS_STATIC_PREVIEW ? undefined : handleProbeSource}
                      />
                    }
                    languagePref={settings.languagePreference}
                    preferences={settings.preferences}
                    permissions={settings.permissions}
                    serverSupportsPrivateNetworks={serverSupportsPrivateNetworks}
                    onChangeLanguage={settings.updateLanguagePreference}
                    onChangePreferences={settings.updatePreferences}
                    onChangePermissions={settings.updatePermissions}
                    onExportBackup={handleExportBackup}
                    onRestoreBackup={handleRestoreBackup}
                    onClearAllData={handleClearAllData}
                  />
                </Suspense>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Modals & Drawers */}
      {isImportModalOpen && (
        <Suspense fallback={null}>
          <ImportModal
            initialMode={importInitialMode}
            editingSource={editingSource}
            locale={settings.locale}
            allowPlaylistNetwork={settings.permissions.allowPlaylistNetwork}
            allowPrivateNetworks={effectiveAllowPrivateNetworks}
            serverSupportsPrivateNetworks={serverSupportsPrivateNetworks}
            defaultAutoCompleteLanguage={settings.permissions.allowLanguageLookup}
            onRequestNetworkAuth={requireNetworkAuthorization}
            onConfirmImport={handleConfirmImport}
            onOpenSettings={shouldShowOnboarding ? () => {
              setIsImportModalOpen(false);
              setActiveTab('settings');
            } : undefined}
            onClose={() => {
              setIsImportModalOpen(false);
              setEditingSource(null);
            }}
          />
        </Suspense>
      )}

      <RouteDrawer
        open={isRouteDrawerOpen}
        locale={settings.locale}
        channel={activeChannel}
        activeRouteIndex={activeRouteIndex}
        sourcesById={library.sourcesById}
        onSelectRoute={handleSelectRouteIndex}
        onClose={() => setIsRouteDrawerOpen(false)}
      />

      <NetworkAuthModal
        open={isNetworkAuthOpen}
        locale={settings.locale}
        writeFailed={writeFailed}
        onAllow={handleApproveNetworkAuth}
        onCancel={() => {
          setIsNetworkAuthOpen(false);
          setPendingAuthorizedAction(null);
        }}
      />
    </div>
  );
}
