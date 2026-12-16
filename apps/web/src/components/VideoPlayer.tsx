import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Headphones,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RefreshCw,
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
import { useFloatingPlayer } from '../hooks/useFloatingPlayer';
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
import { PlayerChannelBar } from './player/PlayerChannelBar';
import { PlayerControlBar } from './player/PlayerControlBar';

interface VideoPlayerProps {
  locale: ResolvedLocale;
  channel: ChannelRecord | null;
  allChannels: ChannelRecord[];
  activeRouteIndex: number;
  isFavorite: boolean;
  isMiniMode: boolean;
  isDesktopSidebarOpen: boolean;
  disableShortcuts?: boolean;
  preferences: PlaybackPreferences;
  onSelectChannel: (channel: ChannelRecord) => void;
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

const STANDBY_BACKDROP_SRC =
  `${import.meta.env.BASE_URL}src/assets/images/player_standby_backdrop_1795420173934.jpg`;
const AUDIO_AMBIENT_BACKDROP_SRC =
  `${import.meta.env.BASE_URL}src/assets/images/audio_mode_ambient_1795420174427.jpg`;
const CONTROLS_AUTO_HIDE_MS = 4000;
const FULLSCREEN_HINT_DURATION_MS = 3500;
const SHORTCUT_HUD_DURATION_MS = 1200;
const RECENT_MOUSE_ENTER_GUARD_MS = 350;
const RESIZE_CORNERS = [
  ['nw', '-top-2 -left-2 cursor-nwse-resize', 'border-t-2 border-l-2 rounded-tl-lg'],
  ['ne', '-top-2 -right-2 cursor-nesw-resize', 'border-t-2 border-r-2 rounded-tr-lg'],
  ['sw', '-bottom-2 -left-2 cursor-nesw-resize', 'border-b-2 border-l-2 rounded-bl-lg'],
  ['se', '-bottom-2 -right-2 cursor-nwse-resize', 'border-b-2 border-r-2 rounded-br-lg'],
] as const;

export function VideoPlayer({
  locale,
  channel,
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

  const isFloating = isMiniMode && !isFullscreen;
  const floating = useFloatingPlayer(playerContainerRef, isFloating && Boolean(channel), handleStageTap);
  const { brightness, gestureHud, gestureHandlers } = usePlayerGestures({
    enabled: Boolean(channel) && !isFloating,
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
      willUnmute ? t(locale, '已开启声音') : t(locale, '已静音')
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

  const hasPlaybackError = playbackStatus === 'error';
  const isOverlayControlsVisible =
    Boolean(channel) &&
    !hasPlaybackError &&
    (isMouseInside ||
      isTapOverlayOpen ||
      isControlsHovered ||
      hasControlsFocus ||
      (!isPlaying && playbackStatus === 'paused'));
  const showWindowActions = hasPlaybackError || isOverlayControlsVisible;

  const isChannelLoading = playbackStatus === 'loading' || isBuffering || Boolean(failoverTarget);

  const isFullscreenHintVisible =
    Boolean(channel) &&
    !isMiniMode &&
    !isAudioOnly &&
    !gestureHud &&
    !isChannelLoading &&
    !hasPlaybackError &&
    (isMouseInside || isTapOverlayOpen || (isFullscreen && showFullscreenEntryHint));

  const stageWrapperClassName = isPseudoFullscreen
    ? 'fixed inset-0 z-50 w-screen h-screen bg-black rounded-none border-0'
    : isMiniMode
      ? 'pointer-events-auto absolute bottom-0 right-0 w-68 md:w-72 max-w-full rounded-2xl bg-black ring-1 ring-white/15 shadow-xl shadow-black/30'
      : 'relative w-full bg-black rounded-none border-b border-ui-line dark:border-white/7 shadow-md shadow-black/25 lg:shadow-none lg:rounded-2xl lg:border';

  const stageClipRoundedClass = isFullscreen
    ? 'rounded-none'
    : isMiniMode ? 'rounded-2xl' : 'lg:rounded-[15px]';

  const loadingStatus = channel && !hasPlaybackError && isChannelLoading && (
    <span
      data-testid="player-loading-overlay"
      role="status"
      className="inline-flex items-center justify-center gap-2 text-xs text-slate-200 tabular-nums"
    >
      <Loader2 className="size-4 shrink-0 text-[#4DB6A0] motion-safe:animate-spin" aria-hidden="true" />
      {failoverTarget
        ? t(locale, '正在尝试线路 {next}/{total}…', {
            next: failoverTarget.nextRouteNumber,
            total: failoverTarget.totalRoutes,
          })
        : t(locale, '加载中…')}
    </span>
  );

  return (
    <div className={isFloating
      ? 'pointer-events-none fixed inset-x-4 top-16 bottom-20 md:top-[72px] md:bottom-4 z-40'
      : 'w-full'}>
      <div
        ref={playerContainerRef}
        style={floating.style}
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
        className={`${stageWrapperClassName} [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-2 [&_button:focus-visible]:outline-white`}
      >
        {/* Reserve space for channel selection below the single-column player.
            object-contain preserves the video aspect ratio when height is limited. */}
        <div
          className={`relative w-full select-none touch-none ${
            isFullscreen ? 'h-full' : isFloating
              ? 'aspect-video cursor-grab active:cursor-grabbing rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white [&_button]:cursor-pointer'
              : 'aspect-video max-lg:max-h-[max(13rem,100svh_-_18rem)]'
          }`}
          {...(isFloating ? {
            ...floating.handlers,
            tabIndex: 0,
            role: 'group',
            'aria-label': t(locale, '浮窗播放'),
            'aria-description': t(locale, '方向键移动浮窗，按住 Shift 并使用方向键调整大小'),
          } : gestureHandlers)}
        >
          {/* Clipped visual media & backdrop layer so More menu popover is never clipped */}
          <div className={`absolute inset-0 overflow-hidden bg-black ${stageClipRoundedClass}`}>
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
              <div className="absolute inset-0">
                <img
                  src={STANDBY_BACKDROP_SRC}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover opacity-80"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/20 flex flex-col items-center justify-center p-6 text-center">
                  <Tv className="w-8 h-8 lg:size-10 text-slate-300 mb-3" aria-hidden="true" />
                  <p className="text-base lg:text-xl font-medium text-white">
                    {t(locale, '选择频道开始播放')}
                  </p>
                </div>
              </div>
            )}

            {/* Audio-Only Ambient Surface */}
            {channel && isAudioOnly && (
              <img
                src={AUDIO_AMBIENT_BACKDROP_SRC}
                alt=""
                draggable={false}
                referrerPolicy="no-referrer"
                className="absolute inset-0 size-full object-cover opacity-75"
              />
            )}
            {channel && isAudioOnly && !hasPlaybackError && (
              <div className={`absolute inset-0 bg-gradient-to-t from-black/85 via-black/55 to-black/25 flex flex-col items-center justify-center gap-2 px-4 text-center ${
                isMiniMode ? '' : 'pb-8 sm:pb-0'
              }`}>
                {!isMiniMode && <Headphones className="hidden sm:block size-7 text-[#4DB6A0]" aria-hidden="true" />}
                <p className={`max-w-full truncate font-medium text-white ${isMiniMode ? 'text-sm' : 'text-base sm:text-lg'}`}>
                  {channel.name}
                </p>
                {loadingStatus || <p className="text-xs text-slate-300">{t(locale, '纯音频模式运行中')}</p>}
                {!isMiniMode && (
                  <button
                    type="button"
                    onClick={() => setIsAudioOnly(false)}
                    className="sm:mt-2 min-h-10 px-4 py-2 rounded-lg text-sm font-medium text-white bg-white/15 hover:bg-white/25 transition-colors"
                  >
                    {t(locale, '恢复画面')}
                  </button>
                )}
              </div>
            )}

            {/* Audio mode already shows this status under the station name. */}
            {!isAudioOnly && loadingStatus && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/35">
                <div className="flex rounded-lg bg-black/75 px-4 py-2">{loadingStatus}</div>
              </div>
            )}

            {/* Stream Error Fallback Overlay */}
            {channel && hasPlaybackError && (
              <div
                data-player-controls="true"
                className={`absolute inset-0 z-10 flex flex-col items-center justify-center text-center ${
                  isAudioOnly ? 'bg-[#0B0E14]/65' : 'bg-[#0B0E14]'
                } ${
                  isMiniMode ? 'px-4 pt-10 pb-2' : 'px-4 py-2 sm:p-6'
                }`}
              >
                <div role="alert" className="max-w-full">
                  <div className="flex items-center justify-center gap-2 text-xs text-slate-200">
                    <Radio className="size-4 shrink-0 text-[#4DB6A0]" aria-hidden="true" />
                    <span className="truncate">{channel.name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0 tabular-nums">
                      {t(locale, '线路 {current}/{total}', {
                        current: activeRouteIndex + 1,
                        total: channel.routes.length,
                      })}
                    </span>
                  </div>
                  <p className={`font-medium text-white ${isMiniMode ? 'mt-1 text-base' : 'mt-2 text-lg sm:text-2xl'}`}>
                    {t(locale, '暂时无法播放')}
                  </p>
                </div>
                {!isMiniMode && (
                  <p className="mt-1 sm:mt-2 max-w-md text-balance text-xs sm:text-sm leading-5 text-slate-300">
                    {t(
                      locale,
                      IS_STATIC_PREVIEW
                        ? '静态预览仅播放浏览器可直连的 HTTPS 线路。'
                        : '可在「设置」中检测线路是否可用'
                    )}
                  </p>
                )}
                <div className={`flex items-center justify-center gap-2 ${isMiniMode ? 'mt-3' : 'mt-4 sm:mt-6'}`}>
                  <button
                    type="button"
                    onClick={retryActiveRoute}
                    className="flex min-h-10 items-center gap-2 rounded-lg bg-[#2E7D6B] px-4 py-2 text-sm font-medium text-white hover:bg-[#256657] transition-colors"
                  >
                    <RefreshCw className="size-4" aria-hidden="true" />
                    <span>{t(locale, '重试')}</span>
                  </button>
                  {channel.routes.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectRouteIndex((activeRouteIndex + 1) % channel.routes.length)
                      }
                      className="min-h-10 rounded-lg bg-white/10 px-4 py-2 text-sm font-medium text-white hover:bg-white/20 transition-colors"
                    >
                      {t(locale, '下一条线路')}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Left/Right Drag Gesture HUD */}
            {gestureHud && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <div className="rounded-xl bg-black/80 border border-white/15 px-4 py-2.5 flex items-center gap-2.5 text-white text-sm font-mono tabular-nums backdrop-blur-md">
                  {gestureHud.kind === 'brightness' ? (
                    <Sun className="w-4 h-4 text-amber-300" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[#4DB6A0]" aria-hidden="true" />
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
                className="pointer-events-none absolute top-3.5 inset-x-0 z-20 flex justify-center px-4"
              >
                <div className="rounded-lg bg-black/75 border border-white/15 px-3.5 py-1.5 flex items-center gap-2 text-xs font-medium text-white/95 backdrop-blur-md max-w-[80%]">
                  {shortcutHud.kind === 'play' && (
                    <Play className="w-3.5 h-3.5 text-[#4DB6A0] shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'pause' && (
                    <Pause className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'mute' && (
                    <VolumeX className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'unmute' && (
                    <Volume2 className="w-3.5 h-3.5 text-[#4DB6A0] shrink-0" aria-hidden="true" />
                  )}
                  {shortcutHud.kind === 'channel' && (
                    <Tv className="w-3.5 h-3.5 text-[#4DB6A0] shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{shortcutHud.label}</span>
                </div>
              </div>
            )}
          </div>

          {/* One-Tap Unmute Recovery Prompt when strict browser autoplay policy forces muted start */}
          {channel && !hasPlaybackError && isAutoplayMuted && isMuted && (
            <div
              data-player-controls="true"
              className="absolute top-3 left-3 z-30"
            >
              <button
                type="button"
                data-testid="autoplay-unmute-button"
                onClick={handleUnmute}
                className="min-h-[36px] px-3 rounded-lg bg-black/75 hover:bg-black/90 border border-white/15 backdrop-blur-md text-xs font-medium text-white flex items-center gap-1.5 transition-colors shadow-lg"
              >
                <VolumeX className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span>{t(locale, '点击开启声音')}</span>
              </button>
            </div>
          )}

          {/* Keep exit accessible when the bottom controls are hidden by an error. */}
          {isFullscreen && channel && (isMiniMode || hasPlaybackError) && (
            <div
              data-player-controls="true"
              className={`absolute top-4 right-4 z-30 transition-opacity duration-200 ${
                showWindowActions
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                aria-label={t(locale, '退出全屏')}
                className="min-h-10 px-3 rounded-lg bg-black/65 hover:bg-black/85 border border-white/10 text-xs font-medium text-white flex items-center gap-2 transition-colors"
              >
                <Minimize2 className="size-4" aria-hidden="true" />
                <span>{t(locale, '退出全屏')}</span>
              </button>
            </div>
          )}

          {/* Mini-Player Quick Expand / Close Overlay (follows hover/tap visibility) */}
          {isMiniMode && channel && !isFullscreen && (
            <div
              data-player-controls="true"
              className={`absolute top-2 right-2 z-20 flex items-center gap-1 transition-opacity duration-200 ${
                showWindowActions
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleMiniMode(false)}
                aria-label={t(locale, '展开播放器')}
                className="size-9 rounded-lg bg-black/50 text-white hover:bg-black/80 flex items-center justify-center transition-colors"
              >
                <Maximize2 className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClosePlayer}
                aria-label={t(locale, '关闭播放器')}
                className="size-9 rounded-lg bg-black/50 text-white hover:bg-black/80 flex items-center justify-center transition-colors"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* In-Player Bottom Overlay Control Bar */}
          {channel && !hasPlaybackError && (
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
          {isFloating && RESIZE_CORNERS.map(([corner, placement, marker]) => (
            <span
              key={corner}
              data-resize-corner={corner}
              aria-hidden="true"
              className={`absolute z-30 grid size-6 place-items-center touch-none ${placement}`}
            >
              <span className={`pointer-events-none size-3 border-white/80 transition-opacity ${marker} ${
                showWindowActions ? 'opacity-100' : 'opacity-0'
              }`} />
            </span>
          ))}
        </div>
      </div>

      {/* Below-Player Channel Info & Quick Actions (hidden completely in fullscreen and mini modes) */}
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
        />
      )}
    </div>
  );
}
