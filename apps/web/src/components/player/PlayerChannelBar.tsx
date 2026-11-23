import { ListVideo, Radio, Star } from 'lucide-react';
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
}: PlayerChannelBarProps) {
  const categoryLabel = translateCategory(locale, channel.group);

  return (
    <div
      data-testid="player-channel-bar"
      className="px-3.5 sm:px-6 lg:px-0.5 py-2.5 lg:py-3 bg-[#F6F7F9]/95 dark:bg-[#0B0E14]/95 lg:bg-transparent lg:dark:bg-transparent border-b border-slate-200/80 dark:border-white/[0.06] lg:border-b-0 flex items-center justify-between gap-2.5"
    >
      {/* Channel Title + Subtle Metadata */}
      <div className="min-w-0 flex-1">
        <h1 className="text-sm sm:text-base font-medium text-slate-900 dark:text-slate-100 truncate">
          {channel.name}
        </h1>
        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
          <span>{categoryLabel}</span>
          {activeQuality && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{activeQuality}</span>
            </>
          )}
        </div>
      </div>

      {/* Quick Actions: Route Selector, Favorite Channel, Right-Sidebar Toggle (Desktop) */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenRouteDrawer}
          className="min-h-[36px] px-2.5 sm:px-3 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-white/80 dark:bg-white/[0.05] hover:bg-slate-200/70 dark:hover:bg-white/[0.1] border border-slate-200/80 dark:border-white/[0.08] flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <Radio className="w-3.5 h-3.5 text-[#2E7D6B] dark:text-[#4DB6A0]" aria-hidden="true" />
          <span>{t(locale, '线路')}</span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {activeRouteIndex + 1}/{channel.routes.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onToggleFavorite(channel.id)}
          aria-label={isFavorite ? t(locale, '取消收藏') : t(locale, '收藏频道')}
          aria-pressed={isFavorite}
          className={`min-h-[36px] px-2.5 sm:px-3 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors whitespace-nowrap ${
            isFavorite
              ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/25'
              : 'text-slate-700 dark:text-slate-200 bg-white/80 dark:bg-white/[0.05] hover:bg-slate-200/70 dark:hover:bg-white/[0.1] border-slate-200/80 dark:border-white/[0.08]'
          }`}
        >
          <Star
            className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">
            {isFavorite ? t(locale, '已收藏') : t(locale, '收藏频道')}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleChannelSidebar}
          aria-label={t(locale, '频道列表')}
          aria-pressed={isChannelSidebarOpen}
          className={`hidden lg:flex min-h-[36px] px-3 rounded-lg text-xs font-medium border items-center gap-1.5 transition-colors whitespace-nowrap ${
            isChannelSidebarOpen
              ? 'text-[#2E7D6B] dark:text-[#4DB6A0] bg-[#2E7D6B]/10 border-[#2E7D6B]/25'
              : 'text-slate-700 dark:text-slate-200 bg-white/80 dark:bg-white/[0.05] hover:bg-slate-200/70 dark:hover:bg-white/[0.1] border-slate-200/80 dark:border-white/[0.08]'
          }`}
        >
          <ListVideo className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t(locale, '频道列表')}</span>
        </button>
      </div>
    </div>
  );
}
