import { AudioLines, Maximize2, Pause, Play, RefreshCw, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { t } from '../../i18n/core';
import type { ResolvedLocale } from '../../types';

interface MiniPlayerControlsProps {
  locale: ResolvedLocale;
  name: string;
  detail: string;
  playing: boolean;
  loading: boolean;
  muted: boolean;
  onTogglePlayPause: () => void;
  onToggleMute: () => void;
  onExpand: () => void;
  onClose: () => void;
  onRetry?: () => void;
  onNextRoute?: () => void;
}

export function MiniPlayerControls({
  locale, name, detail, playing, loading, muted, onTogglePlayPause, onToggleMute,
  onExpand, onClose, onRetry, onNextRoute,
}: MiniPlayerControlsProps) {
  const pending = loading && !playing && !onRetry;
  const playLabel = t(locale, onRetry ? '重试' : playing ? '暂停' : pending ? '加载中…' : '播放');
  const soundLabel = t(locale, muted ? '取消静音' : '静音');
  const expandLabel = t(locale, '展开播放器');
  const closeLabel = t(locale, '关闭播放器');
  const PlayIcon = onRetry ? RefreshCw : playing ? Pause : Play;

  return (
    <div className="mini-controls" role="group" aria-label={name}>
      <div className="mini-info">
        <span className="block truncate" title={name}>{name}</span>
        <div className="flex items-center gap-1.5 text-xs text-muted">
          {playing && !loading && !onRetry && <AudioLines size={14} className="shrink-0 text-accent" aria-hidden="true" />}
          <span className="truncate" title={detail} role={onRetry ? 'alert' : undefined}>{detail}</span>
        </div>
      </div>
      {onNextRoute ? (
        <button type="button" onClick={onNextRoute} aria-label={t(locale, '下一条线路')} title={t(locale, '下一条线路')}>
          <SkipForward size={18} aria-hidden="true" />
        </button>
      ) : !onRetry && (
        <button type="button" onClick={onToggleMute} aria-label={soundLabel} title={soundLabel}>
          {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
        </button>
      )}
      <button type="button" className="mini-play disabled:opacity-50" disabled={pending} onClick={onRetry ?? onTogglePlayPause}
        aria-label={playLabel} title={playLabel}>
        <PlayIcon size={16} fill={onRetry ? 'none' : 'currentColor'} aria-hidden="true" />
      </button>
      <button type="button" className="mini-expand" onClick={onExpand} aria-label={expandLabel} title={expandLabel}>
        <Maximize2 size={18} aria-hidden="true" />
      </button>
      <button type="button" className="mini-close" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
