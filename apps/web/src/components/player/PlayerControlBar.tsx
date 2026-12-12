import {
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ChannelRecord, ResolvedLocale } from '../../types';
import { formatMediaClock } from '../../lib/formatters';
import { t } from '../../i18n/core';

interface PlayerControlBarProps {
  locale: ResolvedLocale;
  channel: ChannelRecord;
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;
  currentTime: number;
  duration: number;
  canSeek: boolean;
  isMiniMode: boolean;
  isFullscreen: boolean;
  isPipSupported: boolean;
  visible: boolean;
  fullscreenHint?: {
    text: string;
    visible: boolean;
  };
  onControlsHoverChange?: (hovered: boolean) => void;
  onUserInteraction?: () => void;
  onTogglePlayPause: () => void;
  onSeekToTime: (seconds: number) => void;
  onToggleMute: () => void;
  onChangeVolume: (nextVolume: number) => void;
  onTogglePiP: () => void;
  onToggleFullscreen: () => void;
}

export function PlayerControlBar({
  locale,
  channel,
  isPlaying,
  isMuted,
  volume,
  currentTime,
  duration,
  canSeek,
  isMiniMode,
  isFullscreen,
  isPipSupported,
  visible,
  fullscreenHint,
  onControlsHoverChange,
  onUserInteraction,
  onTogglePlayPause,
  onSeekToTime,
  onToggleMute,
  onChangeVolume,
  onTogglePiP,
  onToggleFullscreen,
}: PlayerControlBarProps) {
  const iconButtonClass =
    'min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center transition-colors';

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col">
      {/* Subtle horizontally centered hint floating just above the control bar */}
      {!isMiniMode && fullscreenHint && (
        <div
          data-testid="fullscreen-hover-hint"
          data-visible={fullscreenHint.visible ? 'true' : 'false'}
          className={`pointer-events-none flex justify-center px-4 pb-2 transition-opacity duration-200 ${
            fullscreenHint.visible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="rounded-lg bg-black/55 border border-white/10 px-3 py-1 text-[11px] text-white/85 backdrop-blur-sm">
            {fullscreenHint.text}
          </div>
        </div>
      )}

      <div
        className={`pointer-events-none text-white transition-opacity duration-200 ${
          isMiniMode
            ? 'px-2.5 pt-7 pb-2 bg-gradient-to-t from-black/85 via-black/45 to-transparent rounded-b-2xl'
            : isFullscreen
              ? 'px-4 sm:px-6 pt-10 pb-3.5 bg-gradient-to-t from-black/88 via-black/45 to-transparent'
              : 'px-3 sm:px-4 pt-8 pb-2.5 bg-gradient-to-t from-black/88 via-black/45 to-transparent lg:rounded-b-2xl'
        } ${visible ? 'opacity-100' : 'opacity-0'}`}
      >
        <div
          data-player-controls="true"
          onMouseEnter={() => onControlsHoverChange?.(true)}
          onMouseLeave={() => onControlsHoverChange?.(false)}
          className={visible ? 'pointer-events-auto' : 'pointer-events-none'}
        >
        {/* Ultra-slim seek bar (only when stream duration is finite and not in mini mode) */}
        {!isMiniMode && canSeek && (
          <div className="flex items-center gap-2.5 pb-1.5 text-[11px] font-mono tabular-nums text-white/75 drop-shadow">
            <span>{formatMediaClock(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration}
              step={1}
              value={Math.min(currentTime, duration)}
              onChange={(event) => {
                onSeekToTime(Number(event.target.value));
                onUserInteraction?.();
              }}
              aria-label={t(locale, '播放进度')}
              className="flex-1 h-1 accent-[#4DB6A0] cursor-pointer"
            />
            <span>{formatMediaClock(duration)}</span>
          </div>
        )}

        {/* Core playback transport bar */}
        <div className="flex items-center justify-between gap-2">
          {/* Left: Play/Pause + Volume */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                onTogglePlayPause();
                onUserInteraction?.();
              }}
              aria-label={isPlaying ? t(locale, '暂停') : t(locale, '播放')}
              className="min-h-[36px] min-w-[36px] rounded-lg bg-black/35 hover:bg-white/20 backdrop-blur-sm text-white flex items-center justify-center shrink-0 transition-colors"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleMute();
                onUserInteraction?.();
              }}
              aria-label={isMuted ? t(locale, '取消静音') : t(locale, '静音')}
              className={`${iconButtonClass} text-white/85 hover:text-white hover:bg-white/15 shrink-0`}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            {!isMiniMode && (
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                onChange={(event) => {
                  onChangeVolume(Number(event.target.value));
                  onUserInteraction?.();
                }}
                aria-label={t(locale, '音量')}
                className="hidden sm:block w-20 h-1 accent-[#4DB6A0] cursor-pointer opacity-85 hover:opacity-100 transition-opacity shrink-0"
              />
            )}

            {isMiniMode && (
              <span className="text-xs font-medium text-white truncate pl-1 drop-shadow">
                {channel.name}
              </span>
            )}
          </div>

          {/* Right: Picture-in-Picture icon (docked) + Fullscreen toggle */}
          <div className="flex items-center gap-1 shrink-0">
            {!isMiniMode && !isFullscreen && isPipSupported && (
              <button
                type="button"
                data-testid="pip-button"
                onClick={() => {
                  onTogglePiP();
                  onUserInteraction?.();
                }}
                aria-label={t(locale, '画中画')}
                title={t(locale, '画中画')}
                className={`${iconButtonClass} text-white/85 hover:text-white hover:bg-white/15`}
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}

            {!isMiniMode && (
              <button
                type="button"
                onClick={() => {
                  onToggleFullscreen();
                  onUserInteraction?.();
                }}
                aria-label={isFullscreen ? t(locale, '退出全屏') : t(locale, '全屏')}
                title={isFullscreen ? t(locale, '退出全屏') : t(locale, '全屏')}
                className={`${iconButtonClass} text-white/90 hover:text-white hover:bg-white/15`}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
