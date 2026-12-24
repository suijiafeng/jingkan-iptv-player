import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Headphones,
  Keyboard,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
  Sun,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ChannelRecord,
  PlaybackPreferences,
  ResolvedLocale,
} from '../types';
import { useHlsPlayback } from '../hooks/useHlsPlayback';
import { usePlayerGestures } from '../hooks/usePlayerGestures';
import { usePlayerShortcuts } from '../hooks/usePlayerShortcuts';
import {
  DEFAULT_PLAYBACK_VOLUME,
  clampVolume,
  resolveRestoreVolume,
} from '../lib/audioPolicy';
import { resolveAdjacentChannelIndex } from '../lib/keyboardShortcuts';
import { t, translateQuality } from '../i18n/core';
import { IS_STATIC_PREVIEW } from '../previewMode';
import { StandbySurface } from './StandbySurface';
import { PlayerChannelBar } from './player/PlayerChannelBar';
import { PlayerControlBar } from './player/PlayerControlBar';

interface VideoPlayerProps {
  locale: ResolvedLocale;
  channel: ChannelRecord | null;
  lastChannel?: ChannelRecord;
  lastRouteId?: string;
  allChannels: ChannelRecord[];
  activeRouteIndex: number;
  isFavorite: boolean;
  isMiniMode: boolean;
  isDesktopSidebarOpen: boolean;
  disableShortcuts?: boolean;
  preferences: PlaybackPreferences;
  onSelectChannel: (channel: ChannelRecord, preferredRoute?: string) => void;
  onSelectRouteIndex: (index: number) => void;
  onPlaybackStarted: (channelId: string, routeId: string) => void;
  onOpenRouteDrawer: () => void;
  onToggleFavorite: (channelId: string) => void;
  onToggleDesktopSidebar: () => void;
  onToggleMiniMode: (mini: boolean) => void;
  onClosePlayer: () => void;
}

interface ShortcutHudState {
  kind: 'play' | 'pause' | 'mute' | 'unmute' | 'channel';
  label: string;
}

const CONTROLS_AUTO_HIDE_MS = 4000;
const FULLSCREEN_HINT_DURATION_MS = 3500;
const SHORTCUT_HUD_DURATION_MS = 1200;
const RECENT_MOUSE_ENTER_GUARD_MS = 350;

export function VideoPlayer({
  locale,
  channel,
  lastChannel,
  lastRouteId,
  allChannels,
  activeRouteIndex,
  isFavorite,
  isMiniMode,
  isDesktopSidebarOpen,
  disableShortcuts = false,
  preferences,
  onSelectChannel,
  onSelectRouteIndex,
  onPlaybackStarted,
  onOpenRouteDrawer,
  onToggleFavorite,
  onToggleDesktopSidebar,
  onToggleMiniMode,
  onClosePlayer,
}: VideoPlayerProps) {
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const fullscreenHintTimerRef = useRef<number | null>(null);
  const shortcutHudTimerRef = useRef<number | null>(null);
  const lastMouseEnterAtRef = useRef<number>(0);

  const [isMuted, setIsMuted] = useState(false);
  const [isAutoplayMuted, setIsAutoplayMuted] = useState(false);
  const [volume, setVolume] = useState(DEFAULT_PLAYBACK_VOLUME);
  const [isAudioOnly, setIsAudioOnly] = useState(preferences.audioOnlyDefault);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [showFullscreenEntryHint, setShowFullscreenEntryHint] = useState(false);
  const [shortcutHud, setShortcutHud] = useState<ShortcutHudState | null>(null);

  // In-player overlay controls visibility: shown when mouse is inside player or user clicks/taps player
  const [isMouseInside, setIsMouseInside] = useState(false);
  const [isTapOverlayOpen, setIsTapOverlayOpen] = useState(false);
  const [isControlsHovered, setIsControlsHovered] = useState(false);
  const [hasControlsFocus, setHasControlsFocus] = useState(false);

  const isFullscreen = isNativeFullscreen || isPseudoFullscreen;

  const clearHideControlsTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const clearFullscreenHintTimer = useCallback(() => {
    if (fullscreenHintTimerRef.current !== null) {
      window.clearTimeout(fullscreenHintTimerRef.current);
      fullscreenHintTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHideTapOverlay = useCallback(() => {
    clearHideControlsTimer();
    hideControlsTimerRef.current = window.setTimeout(() => {
      setIsTapOverlayOpen(false);
      hideControlsTimerRef.current = null;
    }, CONTROLS_AUTO_HIDE_MS);
  }, [clearHideControlsTimer]);

  const revealControlsTemporarily = useCallback(() => {
    setIsTapOverlayOpen(true);
    scheduleAutoHideTapOverlay();
  }, [scheduleAutoHideTapOverlay]);

  const clearShortcutHudTimer = useCallback(() => {
    if (shortcutHudTimerRef.current !== null) {
      window.clearTimeout(shortcutHudTimerRef.current);
      shortcutHudTimerRef.current = null;
    }
  }, []);

  const showShortcutFeedback = useCallback(
    (kind: ShortcutHudState['kind'], label: string) => {
      clearShortcutHudTimer();
      setShortcutHud({ kind, label });
      shortcutHudTimerRef.current = window.setTimeout(() => {
        setShortcutHud(null);
        shortcutHudTimerRef.current = null;
      }, SHORTCUT_HUD_DURATION_MS);
    },
    [clearShortcutHudTimer]
  );

  useEffect(() => {
    return () => {
      clearHideControlsTimer();
      clearFullscreenHintTimer();
      clearShortcutHudTimer();
    };
  }, [clearHideControlsTimer, clearFullscreenHintTimer, clearShortcutHudTimer]);

  // Reset controls visibility and browser-forced autoplay mute when switching channels
  useEffect(() => {
    clearHideControlsTimer();
    setIsTapOverlayOpen(false);
    setIsControlsHovered(false);
    setIsAutoplayMuted((wasAutoplayMuted) => {
      if (wasAutoplayMuted) {
        setIsMuted(false);
      }
      return false;
    });
  }, [channel?.id, clearHideControlsTimer]);

  // Sync audio-only default whenever channel or default setting changes
  useEffect(() => {
    setIsAudioOnly(preferences.audioOnlyDefault);
  }, [channel?.id, preferences.audioOnlyDefault]);

  // Sync browser native fullscreen state
  useEffect(() => {
    const handleFullscreenChange = () => {
      const activeFullscreen = Boolean(document.fullscreenElement);
      setIsNativeFullscreen(activeFullscreen);
      if (activeFullscreen) {
        setIsPseudoFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () =>
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Support Escape key and body scroll lock during fallback in-viewport fullscreen
  useEffect(() => {
    if (!isPseudoFullscreen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPseudoFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPseudoFullscreen]);

  // Show a brief non-intrusive exit touch hint whenever entering fullscreen
  useEffect(() => {
    clearFullscreenHintTimer();
    if (!isFullscreen) {
      setShowFullscreenEntryHint(false);
      return;
    }
    setShowFullscreenEntryHint(true);
    fullscreenHintTimerRef.current = window.setTimeout(() => {
      setShowFullscreenEntryHint(false);
      fullscreenHintTimerRef.current = null;
    }, FULLSCREEN_HINT_DURATION_MS);
  }, [isFullscreen, clearFullscreenHintTimer]);

  const handleAutoplayMuted = useCallback(() => {
    setIsMuted(true);
    setIsAutoplayMuted(true);
  }, []);

  const handleNativeAudioChange = useCallback((nativeMuted: boolean, nativeVolume: number) => {
    setIsMuted(nativeMuted);
    if (!nativeMuted) {
      setIsAutoplayMuted(false);
    }
    if (Number.isFinite(nativeVolume)) {
      setVolume(clampVolume(nativeVolume));
    }
  }, []);

  const {
    activeRoute,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    canSeek,
    playbackStatus,
    failoverTarget,
    togglePlayPause,
    seekToTime,
    retryActiveRoute,
  } = useHlsPlayback({
    videoRef: videoElementRef,
    channel,
    activeRouteIndex,
    preferences,
    volume,
    isMuted,
    onSelectRouteIndex,
    onPlaybackStarted,
    onAutoplayMuted: handleAutoplayMuted,
    onNativeAudioChange: handleNativeAudioChange,
  });

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const safeVolume = clampVolume(nextVolume);
    const videoElement = videoElementRef.current;
    if (videoElement) {
      videoElement.volume = safeVolume;
      if (safeVolume > 0) {
        videoElement.muted = false;
      }
    }
    setVolume(safeVolume);
    if (safeVolume > 0) {
      setIsMuted(false);
      setIsAutoplayMuted(false);
    }
  }, []);

  const handleUnmute = useCallback(() => {
    const restoredVolume = resolveRestoreVolume(volume);
    const videoElement = videoElementRef.current;
    if (videoElement) {
      videoElement.volume = restoredVolume;
      videoElement.muted = false;
      if (videoElement.paused) {
        void videoElement.play().catch(() => {});
      }
    }
    setVolume(restoredVolume);
    setIsMuted(false);
    setIsAutoplayMuted(false);
  }, [volume]);

  const handleToggleMute = useCallback(() => {
    const videoElement = videoElementRef.current;
    if (isMuted || volume === 0) {
      handleUnmute();
      return;
    }
    if (videoElement) {
      videoElement.muted = true;
    }
    setIsMuted(true);
    setIsAutoplayMuted(false);
  }, [handleUnmute, isMuted, volume]);

  const handleToggleFullscreen = useCallback(async () => {
    const container = playerContainerRef.current;
    if (!container) return;

    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore exit errors
      }
      setIsNativeFullscreen(false);
      setIsPseudoFullscreen(false);
      return;
    }

    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }

    if (typeof container.requestFullscreen === 'function') {
      try {
        await container.requestFullscreen();
        return;
      } catch {
        // Fallback to in-viewport immersive fullscreen if blocked by browser/iframe
      }
    }

    setIsPseudoFullscreen(true);
  }, [isPseudoFullscreen]);

  const handleStageTap = useCallback(
    (pointerType: string) => {
      if (!channel) return;

      // Guard against click-on-entry: entering the stage to click should always reveal, never immediately hide
      if (
        pointerType === 'mouse' &&
        Date.now() - lastMouseEnterAtRef.current < RECENT_MOUSE_ENTER_GUARD_MS
      ) {
        setIsTapOverlayOpen(true);
        scheduleAutoHideTapOverlay();
        return;
      }

      if (pointerType === 'mouse') {
        if (isMouseInside || isTapOverlayOpen) {
          clearHideControlsTimer();
          setIsMouseInside(false);
          setIsTapOverlayOpen(false);
        } else {
          setIsTapOverlayOpen(true);
          scheduleAutoHideTapOverlay();
        }
        return;
      }

      // Touch / pen tap toggles overlay controls with auto-hide
      setIsTapOverlayOpen((currentlyOpen) => {
        if (currentlyOpen) {
          clearHideControlsTimer();
          return false;
        }
        scheduleAutoHideTapOverlay();
        return true;
      });
    },
    [
      channel,
      clearHideControlsTimer,
      isMouseInside,
      isTapOverlayOpen,
      scheduleAutoHideTapOverlay,
    ]
  );

  const handleStageDoubleTap = useCallback(() => {
    if (!channel || isMiniMode) return;
    void handleToggleFullscreen();
  }, [channel, isMiniMode, handleToggleFullscreen]);

  const { brightness, gestureHud, gestureHandlers } = usePlayerGestures({
    enabled: Boolean(channel),
    volume,
    isMuted,
    onChangeVolume: setVolume,
    onUnmute: handleUnmute,
    onTap: handleStageTap,
    onDoubleTap: handleStageDoubleTap,
  });

  const handleShortcutTogglePlayPause = useCallback(() => {
    const videoElement = videoElementRef.current;
    const willPlay = videoElement ? videoElement.paused : !isPlaying;
    togglePlayPause();
    showShortcutFeedback(
      willPlay ? 'play' : 'pause',
      willPlay ? t(locale, '播放') : t(locale, '暂停')
    );
  }, [isPlaying, locale, showShortcutFeedback, togglePlayPause]);

  const handleShortcutToggleMute = useCallback(() => {
    const willUnmute = isMuted || volume === 0;
    handleToggleMute();
    showShortcutFeedback(
      willUnmute ? 'unmute' : 'mute',
      willUnmute ? t(locale, '已取消静音') : t(locale, '已静音')
    );
  }, [handleToggleMute, isMuted, locale, showShortcutFeedback, volume]);

  const handleShortcutNavigateChannel = useCallback(
    (direction: -1 | 1) => {
      if (allChannels.length === 0) return;
      const currentIndex = channel
        ? allChannels.findIndex((item) => item.id === channel.id)
        : -1;
      const targetIndex = resolveAdjacentChannelIndex(
        allChannels.length,
        currentIndex,
        direction
      );
      if (targetIndex < 0) return;
      const targetChannel = allChannels[targetIndex];
      if (!targetChannel) return;
      if (channel && targetChannel.id === channel.id) return;

      onSelectChannel(targetChannel);
      showShortcutFeedback(
        'channel',
        `${targetIndex + 1} / ${allChannels.length} · ${targetChannel.name}`
      );
    },
    [allChannels, channel, onSelectChannel, showShortcutFeedback]
  );

  usePlayerShortcuts({
    enabled: !disableShortcuts,
    hasActiveChannel: Boolean(channel),
    canNavigateChannels: allChannels.length > 0,
    onTogglePlayPause: handleShortcutTogglePlayPause,
    onToggleMute: handleShortcutToggleMute,
    onNavigateChannel: handleShortcutNavigateChannel,
  });

  const handlePointerEnterStage = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!channel || event.pointerType !== 'mouse') return;
      lastMouseEnterAtRef.current = Date.now();
      setIsMouseInside(true);
    },
    [channel]
  );

  const handlePointerMoveStage = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!channel || event.pointerType !== 'mouse') return;
      if (!isMouseInside) {
        setIsMouseInside(true);
      }
    },
    [channel, isMouseInside]
  );

  const handlePointerLeaveStage = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== 'mouse') return;
      clearHideControlsTimer();
      setIsMouseInside(false);
      setIsControlsHovered(false);
      setIsTapOverlayOpen(false);
    },
    [clearHideControlsTimer]
  );

  const handleTogglePiP = useCallback(async () => {
    const videoElement = videoElementRef.current;
    if (!videoElement || !('pictureInPictureEnabled' in document)) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoElement.readyState >= 1) {
        await videoElement.requestPictureInPicture();
      }
    } catch {
      // Picture-in-Picture unavailable
    }
  }, []);

  if (!channel && isMiniMode) return null;

  const isPipSupported =
    typeof document !== 'undefined' && 'pictureInPictureEnabled' in document;
  const activeQuality = translateQuality(locale, activeRoute?.quality);

  const isOverlayControlsVisible =
    Boolean(channel) &&
    playbackStatus !== 'error' &&
    (isMouseInside ||
      isTapOverlayOpen ||
      isControlsHovered ||
      hasControlsFocus ||
      (!isPlaying && playbackStatus === 'paused'));

  const isChannelLoading =
    Boolean(channel) &&
    playbackStatus !== 'error' &&
    !failoverTarget &&
    (playbackStatus === 'loading' || isBuffering);

  const isFullscreenHintVisible =
    Boolean(channel) &&
    !isMiniMode &&
    !isAudioOnly &&
    !gestureHud &&
    !isChannelLoading &&
    playbackStatus !== 'error' &&
    (isMouseInside || isTapOverlayOpen || (isFullscreen && showFullscreenEntryHint));

  const stageWrapperClassName = isPseudoFullscreen
    ? 'fixed inset-0 z-50 w-screen h-screen bg-black rounded-none border-0'
    : isMiniMode
      ? 'relative w-32 sm:w-40 shrink-0 lg:fixed lg:bottom-5 lg:right-4 lg:z-40 lg:w-80 rounded-xl bg-black border border-white/10'
      : 'relative w-full bg-black';

  return (
    <div className={isMiniMode ? 'mini-dock' : 'w-full'}>
      <div
        ref={playerContainerRef}
        data-testid="video-player-stage"
        data-playing-channel={channel?.id ?? ''}
        data-controls-visible={isOverlayControlsVisible ? 'true' : 'false'}
        data-fullscreen={isFullscreen ? 'true' : 'false'}
        onPointerEnter={handlePointerEnterStage}
        onPointerMove={handlePointerMoveStage}
        onPointerLeave={handlePointerLeaveStage}
        onFocusCapture={() => {
          if (channel) setHasControlsFocus(true);
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setHasControlsFocus(false);
          }
        }}
        className={stageWrapperClassName}
      >
        {/* Keep the floating and mobile player at 16:9. The desktop player fills the space above its controls. */}
        <div
          className={`relative w-full select-none ${channel ? 'touch-none' : ''} ${
            isFullscreen ? 'h-full' : isMiniMode ? 'aspect-video' : 'stage-frame aspect-video'
          }`}
          {...gestureHandlers}
        >
          {/* Clipped visual media & backdrop layer so More menu popover is never clipped */}
          <div className={`absolute inset-0 overflow-hidden ${isMiniMode ? 'rounded-xl' : ''}`}>
            <video
              ref={videoElementRef}
              playsInline
              className={`w-full h-full object-contain transition-opacity duration-200 ${
                !channel || isAudioOnly ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            />

            {/* Visual brightness dimmer overlay */}
            {channel && !isAudioOnly && brightness < 0.99 && (
              <div
                className="pointer-events-none absolute inset-0 bg-black"
                style={{ opacity: Math.min(0.75, 1 - brightness) }}
                aria-hidden="true"
              />
            )}

            {/* Standby Surface */}
            {!channel && (
              <StandbySurface>
                {lastChannel ? (
                  <button type="button"
                    onClick={() => onSelectChannel(lastChannel, lastRouteId)}>
                    <Play size={16} fill="currentColor" aria-hidden="true" />
                    {t(locale, '继续观看')}
                    <span className="truncate font-medium opacity-85">{lastChannel.name}</span>
                  </button>
                ) : (
                  <p>
                    {t(locale, allChannels.length ? '选择频道播放' : '所有来源已停用')}
                  </p>
                )}
              </StandbySurface>
            )}

            {channel && isAudioOnly && playbackStatus !== 'error' && (
              <div className="standby audio-stage">
                <div className="standby-content">
                  <Headphones size={28} className="text-mint" aria-hidden="true" />
                  <p className="max-w-full truncate font-medium">{channel.name}</p>
                  <p className="text-[13px] text-[#b9c9cd]">{t(locale, '仅播放声音')}</p>
                  {!isMiniMode && (
                    <button type="button" onClick={() => setIsAudioOnly(false)}>
                      {t(locale, '恢复画面')}
                    </button>
                  )}
                </div>
                {!isMiniMode && <div className="tuning-scale" aria-hidden="true" />}
              </div>
            )}

            {/* Channel Loading / Buffering Overlay */}
            {isChannelLoading && channel && (
              <div
                data-testid="player-loading-overlay"
                role="status"
                aria-live="polite"
                className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/35"
              >
                <div className="rounded-lg bg-black/75 px-4 py-2 flex items-center gap-2 text-white">
                  <Loader2
                    className="w-4 h-4 text-mint animate-spin shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-white">
                    {t(locale, '加载中…')}
                  </span>
                </div>
              </div>
            )}

            {/* Automatic Route Failover Notice */}
            {channel && failoverTarget && (
              <div className="absolute top-3 left-3 right-3 z-20 flex justify-center pointer-events-none">
                <div role="status" className="rounded-lg bg-black/80 px-3 py-2 text-xs text-amber-200">
                  {t(locale, '连接失败，正在切换到线路 {next}/{total}…', {
                    next: failoverTarget.nextRouteNumber,
                    total: failoverTarget.totalRoutes,
                  })}
                </div>
              </div>
            )}

            {/* Stream Error Fallback Overlay */}
            {channel && playbackStatus === 'error' && (
              <div role="alert" className="absolute inset-0 z-10 bg-canvas flex flex-col items-center justify-center px-3 text-center overflow-auto">
                {!isMiniMode && <AlertTriangle className="w-6 h-6 text-muted mb-3 max-sm:hidden" aria-hidden="true" />}
                <p className={isMiniMode ? 'max-lg:sr-only text-sm' : 'text-sm font-medium'}>
                  {t(locale, '线路暂时不可用')}
                </p>
                {!isMiniMode && (IS_STATIC_PREVIEW || channel.routes.length === 1) && (
                  <p className="text-xs text-muted mt-1 max-w-md leading-relaxed">
                    {t(
                      locale,
                      IS_STATIC_PREVIEW
                        ? '预览版仅支持浏览器能直连的 HTTPS 线路'
                        : '可在设置中检测线路'
                    )}
                  </p>
                )}
                <div className={`flex flex-wrap items-center justify-center gap-2 ${isMiniMode ? 'lg:mt-3' : 'mt-3'}`}>
                  <button
                    type="button"
                    onClick={retryActiveRoute}
                    className="primary-action gap-2 px-3 min-h-9 text-xs" title={t(locale, '重试')}
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    <span className={isMiniMode ? 'max-lg:sr-only' : ''}>{t(locale, '重试')}</span>
                  </button>
                  {channel.routes.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectRouteIndex((activeRouteIndex + 1) % channel.routes.length)
                      }
                      title={t(locale, '下一条线路')}
                      className="min-h-9 px-3 text-xs font-medium rounded-lg bg-surface border border-field-line hover:text-accent"
                    >
                      {isMiniMode && <SkipForward size={16} className="lg:hidden" aria-hidden="true" />}
                      <span className={isMiniMode ? 'max-lg:sr-only' : ''}>{t(locale, '下一条线路')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Left/Right Drag Gesture HUD */}
            {gestureHud && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <div className="rounded-lg bg-black/80 px-4 py-2 flex items-center gap-2 text-white text-sm font-mono tabular-nums">
                  {gestureHud.kind === 'brightness' ? (
                    <Sun className="w-4 h-4 text-white" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-mint" aria-hidden="true" />
                  )}
                  <span>
                    {gestureHud.kind === 'brightness' ? t(locale, '亮度') : t(locale, '音量')}{' '}
                    {gestureHud.percent}%
                  </span>
                </div>
              </div>
            )}

            {/* Brief Keyboard Shortcut Feedback HUD */}
            {!gestureHud && shortcutHud && (
              <div
                data-testid="shortcut-hud"
                className="pointer-events-none absolute top-4 inset-x-0 z-20 flex justify-center px-4"
              >
                <div className="rounded-lg bg-black/75 px-3 py-1.5 flex items-center gap-2 text-xs font-medium text-white/95 max-w-[80%]">
                  {shortcutHud.kind === 'play' && (
                    <Play className="w-4 h-4 text-mint shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'pause' && (
                    <Pause className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'mute' && (
                    <VolumeX className="w-4 h-4 text-white shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'unmute' && (
                    <Volume2 className="w-4 h-4 text-mint shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'channel' && (
                    <Tv className="w-4 h-4 text-mint shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{shortcutHud.label}</span>
                </div>
              </div>
            )}
          </div>

          {/* One-Tap Unmute Recovery Prompt when strict browser autoplay policy forces muted start */}
          {channel && playbackStatus !== 'error' && isAutoplayMuted && isMuted && (
            <div
              data-player-controls="true"
              className="absolute top-3 left-3 z-30"
            >
              <button
                type="button"
                data-testid="autoplay-unmute-button"
                onClick={handleUnmute}
                className="min-h-[36px] px-3 rounded-lg bg-black/75 hover:bg-black/90 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
              >
                <VolumeX className="w-4 h-4 text-white" aria-hidden="true" />
                <span>{t(locale, '开启声音')}</span>
              </button>
            </div>
          )}

          {/* Fullscreen Top-Right Exit Control (appears on hover/tap for easy touch exit) */}
          {isFullscreen && isMiniMode && channel && (
            <div
              data-player-controls="true"
              className={`absolute top-4 right-4 z-30 transition-opacity duration-200 ${
                isOverlayControlsVisible
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                aria-label={t(locale, '退出全屏')}
                className="min-h-10 px-3 rounded-lg bg-black/75 hover:bg-black/90 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
              >
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
                <span>{t(locale, '退出全屏')}</span>
              </button>
            </div>
          )}

          {/* Mini-Player Quick Expand / Close Overlay (follows hover/tap visibility) */}
          {isMiniMode && channel && !isFullscreen && (
            <div
              data-player-controls="true"
              className={`absolute top-2 right-2 z-20 hidden lg:flex items-center gap-1 transition-opacity duration-200 ${
                isOverlayControlsVisible || playbackStatus === 'error'
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleMiniMode(false)}
                aria-label={t(locale, '展开播放器')}
                className="min-h-[32px] min-w-[32px] rounded-lg bg-black/65 text-white hover:bg-black/90 flex items-center justify-center"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClosePlayer}
                aria-label={t(locale, '关闭播放器')}
                className="min-h-[32px] min-w-[32px] rounded-lg bg-black/65 text-white hover:bg-black/90 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* In-Player Bottom Overlay Control Bar */}
          {channel && (
            <PlayerControlBar
              locale={locale}
              channel={channel}
              isPlaying={isPlaying}
              isMuted={isMuted}
              volume={volume}
              currentTime={currentTime}
              duration={duration}
              canSeek={canSeek}
              isMiniMode={isMiniMode}
              isFullscreen={isFullscreen}
              isPipSupported={isPipSupported}
              visible={isOverlayControlsVisible}
              fullscreenHint={{
                text: isFullscreen
                  ? t(locale, '双击退出全屏')
                  : t(locale, '双击全屏'),
                visible: isFullscreenHintVisible,
              }}
              onControlsHoverChange={setIsControlsHovered}
              onUserInteraction={revealControlsTemporarily}
              onTogglePlayPause={togglePlayPause}
              onSeekToTime={seekToTime}
              onToggleMute={handleToggleMute}
              onChangeVolume={handleVolumeChange}
              onTogglePiP={() => void handleTogglePiP()}
              onToggleFullscreen={() => void handleToggleFullscreen()}
            />
          )}
        </div>
      </div>

      {isMiniMode && channel && !isFullscreen && (
        <div className="flex min-w-0 flex-1 items-center gap-1 lg:hidden">
          <button type="button" onClick={() => onToggleMiniMode(false)}
            className="min-w-0 flex-1 text-left" aria-label={t(locale, '展开播放器')}>
            <span className="block truncate text-sm font-medium">{channel.name}</span>
            <span className="mt-1 flex items-center gap-2 text-xs text-muted">
              <Maximize2 size={16} className="shrink-0" aria-hidden="true" />
              {t(locale, playbackStatus === 'error' ? '线路暂时不可用' : '展开播放器')}
            </span>
          </button>
          <button type="button" aria-label={t(locale, '关闭播放器')} onClick={onClosePlayer} className="tool-button">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {!channel && allChannels.length > 0 && (
        <div className="shortcut-legend">
          <Keyboard size={18} aria-hidden="true" />
          <span><kbd>↑</kbd><kbd>↓</kbd> {t(locale, '换台')}</span>
          <span><kbd>Space</kbd> {t(locale, '播放 / 暂停')}</span>
          <span><kbd>M</kbd> {t(locale, '静音')}</span>
        </div>
      )}
      {channel && !isMiniMode && !isFullscreen && (
        <PlayerChannelBar
          locale={locale}
          channel={channel}
          activeRouteIndex={activeRouteIndex}
          activeQuality={activeQuality}
          isFavorite={isFavorite}
          isChannelSidebarOpen={isDesktopSidebarOpen}
          onOpenRouteDrawer={onOpenRouteDrawer}
          onToggleFavorite={onToggleFavorite}
          onToggleChannelSidebar={onToggleDesktopSidebar}
          onMiniMode={() => onToggleMiniMode(true)}
        />
      )}
    </div>
  );
}
