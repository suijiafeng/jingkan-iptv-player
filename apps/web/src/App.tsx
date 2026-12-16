import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Settings,
  Star,
  Tv,
} from 'lucide-react';
import type { ActiveTab, ChannelRecord, PlaylistSource } from './types';
import { useAppLibrary, type CommitData, type ImportCommitPayload } from './hooks/useAppLibrary';
import { useAppSettings } from './hooks/useAppSettings';
import { useSourceProber } from './hooks/useSourceProber';
import { clearAllStoredData, loadAppData, updateAppData, type AppStorageData } from './data/storage';
import { createBackupPayload, parseAndValidateBackupJson } from './data/backup';
import { downloadJsonFile } from './lib/formatters';
import { resolveLocale, t } from './i18n/core';
import { OnboardingView } from './components/OnboardingView';
import { VideoPlayer } from './components/VideoPlayer';
import { ChannelListView } from './components/ChannelListView';
import { SourcesView } from './components/SourcesView';
import { SettingsView } from './components/SettingsView';
import { ImportModal, type ImportMode } from './components/ImportModal';
import { RouteDrawer } from './components/RouteDrawer';
import { NetworkAuthModal } from './components/NetworkAuthModal';
import { IS_STATIC_PREVIEW } from './previewMode';

const DEFAULT_IMPORT_MODE = IS_STATIC_PREVIEW ? 'file' : 'url';
const PAGE_FRAME = 'mx-auto w-full max-w-[1504px] lg:px-8';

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
    return <main className="mx-auto max-w-lg space-y-4 p-6">
      <p role="alert">{t(locale, '未能读取本机资料，请检查浏览器存储后重试。')}</p>
      <button type="button" onClick={reload}>{t(locale, '重试')}</button>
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
  const { failedProbeSourceId, probingSourceId, probeSourceRoutes, stopProbe } = useSourceProber(
    library.rawChannels,
    library.sources,
    settings.permissions.allowPlaylistNetwork,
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
    if (activeTab === 'settings') window.scrollTo(0, 0);
  }, [activeTab]);

  const activeChannel = useMemo(() => {
    for (const id of activeMemberIds) {
      const channel = library.visibleByMember.get(id);
      if (channel) return channel;
    }
    return null;
  }, [library.visibleByMember, activeMemberIds]);
  const activeRouteIndex = Math.max(0, activeChannel?.routes.findIndex((route) => route.id === activeRouteId) ?? 0);

  useEffect(() => {
    if (!activeChannel) {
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
    (channel: ChannelRecord, preferredRoute?: string) => {
      const selected = library.visibleByMember.get(channel.id);
      if (!selected) return;
      setActiveMemberIds(selected.memberIds);
      setActiveRouteId(selected.routes.find((route) => route.id === preferredRoute)?.id ?? selected.routes[0]?.id);
      setIsManualMiniMode(false);
    },
    [library.visibleByMember]
  );

  const handleSelectRouteIndex = useCallback((index: number) => {
    const route = activeChannel?.routes[index];
    if (route) setActiveRouteId(route.id);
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

  const handleImportBackupText = useCallback(
    (jsonText: string): { ok: boolean; message: string } => {
      try {
        const restored = parseAndValidateBackupJson(jsonText);
        if (!window.confirm(t(settings.locale, '恢复 {sources} 个来源和 {channels} 个频道？这会覆盖本地资料、清空最近播放，并重置界面语言和权限。', {
          sources: restored.sources.length, channels: restored.channels.length,
        }))) return { ok: true, message: t(settings.locale, '已取消恢复') };
        if (!library.replaceLibraryFromBackup(restored)) {
          return {
            ok: false,
            message: t(settings.locale, '浏览器存储空间不足或无法写入，请释放空间后重试。'),
          };
        }
        stopProbe();
        setActiveMemberIds([]);

        const nextLocale = resolveLocale(restored.language, settings.systemLanguage);
        return {
          ok: true,
          message: t(
            nextLocale,
            '已恢复备份：{sources} 个来源，{channels} 个频道，{favorites} 个收藏。权限与界面语言已重置。',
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

  const navigationItems: { id: ActiveTab; label: string; icon: typeof Tv }[] = [
    { id: 'channels', label: t(settings.locale, '频道'), icon: Tv },
    { id: 'favorites', label: t(settings.locale, '收藏'), icon: Star },
    { id: 'recent', label: t(settings.locale, '最近'), icon: Clock },
    { id: 'settings', label: t(settings.locale, '设置'), icon: Settings },
  ];

  const isPlayerTab =
    activeTab === 'channels' || activeTab === 'favorites' || activeTab === 'recent';
  const shouldShowOnboarding = library.sources.length === 0 && isPlayerTab;
  const shouldFloatPlayer =
    Boolean(activeChannel) &&
    (isManualMiniMode || (!isPlayerTab && settings.preferences.backgroundPlayback));
  const shouldDockPlayer = !shouldShowOnboarding && isPlayerTab && !shouldFloatPlayer;

  return (
    <div className="isolate min-h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100">
      {/* Quiet Slim Top Bar */}
      <header className="sticky top-0 z-30 h-[52px] sm:h-14 bg-white/85 dark:bg-[#0B0E14]/88 backdrop-blur-md border-b border-ui-line/80 dark:border-white/[0.06]">
        <div className={`${PAGE_FRAME} h-full px-4 sm:px-6 flex items-center justify-between gap-6 md:grid md:grid-cols-[1fr_auto_1fr] lg:flex lg:gap-12`}>
          <button
            type="button"
            onClick={() => setActiveTab('channels')}
            className="text-base lg:text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 md:justify-self-start"
          >
            {t(settings.locale, '静看 TV')}
          </button>

          <nav className="hidden md:flex items-center gap-6 lg:h-full lg:flex-1 lg:gap-8" aria-label="Primary">
            {navigationItems.map((item) => {
              const isCurrent = activeTab === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 lg:flex lg:h-full lg:items-center lg:gap-2 lg:px-1 lg:pt-1.5 lg:text-base lg:last:ml-auto ${
                    isCurrent
                      ? 'text-slate-900 dark:text-slate-100 border-[#2E7D6B]/55 dark:border-[#4DB6A0]/55 lg:text-[#256657] dark:lg:text-[#7AC8B8] lg:border-[#2E7D6B] dark:lg:border-[#4DB6A0]'
                      : 'text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="hidden lg:block size-[18px]" strokeWidth={1.75} aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {writeFailed && !isNetworkAuthOpen && !isImportModalOpen && (
        <p role="alert" className="sticky top-14 z-40 bg-rose-100 px-4 py-3 text-center text-sm text-rose-900">
          {t(settings.locale, '浏览器存储空间不足或无法写入，请释放空间后重试。')}
        </p>
      )}
      {/* Main Content Workspace */}
      <main
        className={`${PAGE_FRAME} flex-1 pb-24 md:pb-10 lg:pb-6 ${
          shouldShowOnboarding
            ? 'px-0 md:px-8 md:pt-6'
            : shouldDockPlayer
            ? 'px-0 pt-0 lg:pt-6'
            : 'px-4 sm:px-6 py-5 sm:py-6'
        }`}
      >
        {shouldShowOnboarding ? (
          <OnboardingView
            locale={settings.locale}
            onStartImport={(mode) => openImportDialog(mode)}
          />
        ) : (
          <div
            className={
              shouldDockPlayer
                ? isDesktopSidebarCollapsed && Boolean(activeChannel)
                  ? 'grid grid-cols-1 gap-4 lg:block'
                  : 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_clamp(20rem,27vw,25rem)] gap-4 lg:gap-6 items-start'
                : 'w-full'
            }
          >
            {/* Keep the same player mounted while switching between docked and floating modes. */}
            {(shouldDockPlayer || shouldFloatPlayer) && (
              <div
                className={
                  shouldFloatPlayer
                    ? 'contents'
                    : `[@media(min-height:32rem)]:sticky top-[52px] sm:top-14 lg:top-[72px] z-20 has-[[data-fullscreen=true]]:z-50 ${
                        isDesktopSidebarCollapsed && activeChannel ? 'lg:max-w-[1280px] lg:mx-auto' : ''
                      }`
                }
              >
                <VideoPlayer
                  locale={settings.locale}
                  channel={activeChannel}
                  allChannels={library.mergedChannels}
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
                  onSelectChannel={handleSelectChannel}
                  onSelectRouteIndex={handleSelectRouteIndex}
                  onPlaybackStarted={library.recordRecentPlayback}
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
                  ? isDesktopSidebarCollapsed && Boolean(activeChannel)
                    ? 'px-4 sm:px-6 lg:hidden'
                    : 'min-w-0 px-4 sm:px-6 lg:px-0'
                  : isPlayerTab
                    ? 'max-w-4xl mx-auto'
                    : 'w-full min-w-0'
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
                  onChangeLanguage={settings.updateLanguagePreference}
                  onChangePreferences={settings.updatePreferences}
                  onChangePermissions={settings.updatePermissions}
                  onExportBackup={handleExportBackup}
                  onImportBackupText={handleImportBackupText}
                  onClearAllData={handleClearAllData}
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 dark:bg-[#0B0E14]/95 backdrop-blur-md border-t border-ui-line dark:border-white/7 grid grid-cols-4 items-center"
        aria-label="Mobile Navigation"
      >
        {navigationItems.map((item) => {
          const Icon = item.icon;
          const isCurrent = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isCurrent ? 'page' : undefined}
              className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                isCurrent
                  ? 'text-[#2E7D6B] dark:text-[#4DB6A0]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
              <span className="text-[11px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals & Drawers */}
      {isImportModalOpen && <ImportModal
        initialMode={importInitialMode}
        editingSource={editingSource}
        locale={settings.locale}
        allowPlaylistNetwork={settings.permissions.allowPlaylistNetwork}
        defaultAutoCompleteLanguage={settings.permissions.allowLanguageLookup}
        onRequestNetworkAuth={requireNetworkAuthorization}
        onConfirmImport={handleConfirmImport}
        onClose={() => {
          setIsImportModalOpen(false);
          setEditingSource(null);
        }}
      />}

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
