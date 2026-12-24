import { PanelRight, PictureInPicture, Radio, Star } from 'lucide-react';
import type { ChannelRecord, ResolvedLocale } from '../../types';
import { t, translateCategory } from '../../i18n/core';

interface PlayerChannelBarProps {
  locale: ResolvedLocale;
  channel: ChannelRecord;
  activeRouteIndex: number;
  activeQuality?: string;
  isFavorite: boolean;
  isChannelSidebarOpen: boolean;
  onOpenRouteDrawer: () => void;
  onToggleFavorite: (channelId: string) => void;
  onToggleChannelSidebar: () => void;
  onMiniMode: () => void;
}

export function PlayerChannelBar({
  locale,
  channel,
  activeRouteIndex,
  activeQuality,
  isFavorite,
  isChannelSidebarOpen,
  onOpenRouteDrawer,
  onToggleFavorite,
  onToggleChannelSidebar,
  onMiniMode,
}: PlayerChannelBarProps) {
  const favoriteLabel = t(locale, isFavorite ? '取消收藏' : '收藏频道');
  const sidebarLabel = t(locale, isChannelSidebarOpen ? '收起列表' : '展开列表');

  return (
    <div data-testid="player-channel-bar" className="flex items-center gap-1 sm:gap-2 bg-canvas pl-5 pr-3 sm:px-6 py-3 lg:h-20 border-b border-line lg:border-none">
      <div className="min-w-0 flex-1">
        <h1 title={channel.name} className="truncate text-base font-medium lg:text-lg">{channel.name}</h1>
        <p className="truncate text-muted text-xs lg:text-sm mt-0.5">
          {translateCategory(locale, channel.group)}{activeQuality && ` · ${activeQuality}`}
        </p>
      </div>
      <button className="tool-button bg-surface gap-2 px-3" type="button" onClick={onOpenRouteDrawer}>
        <Radio size={18} className="text-accent" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">{t(locale, '线路')}</span>
        <span className="tabular-nums">{activeRouteIndex + 1}/{channel.routes.length}</span>
      </button>
      <button className="tool-button favorite" type="button" onClick={() => onToggleFavorite(channel.id)}
        aria-pressed={isFavorite} title={favoriteLabel} aria-label={favoriteLabel}>
        <Star size={18} aria-hidden="true" />
      </button>
      <button className="tool-button" type="button" onClick={onMiniMode}
        title={t(locale, '浮窗播放')} aria-label={t(locale, '浮窗播放')}>
        <PictureInPicture size={18} aria-hidden="true" />
      </button>
      <button className="tool-button max-lg:hidden" type="button" onClick={onToggleChannelSidebar}
        aria-label={sidebarLabel} title={sidebarLabel} aria-expanded={isChannelSidebarOpen}>
        <PanelRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
