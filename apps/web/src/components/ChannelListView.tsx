import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useChannelWindow } from '../hooks/useChannelWindow';
import { CHANNEL_ROW_HEIGHT } from '../lib/channelWindow';
import {
  Clock,
  PanelRightClose,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChannelRecord,
  PlaylistSource,
  RecentEntry,
  ResolvedLocale,
} from '../types';
import {
  formatRelativeTime,
  t,
  translateCategory,
  translateCountry,
  translateLanguage,
  translateQuality,
} from '../i18n/core';

interface ChannelListViewProps {
  mode: 'channels' | 'favorites' | 'recent';
  locale: ResolvedLocale;
  channels: ChannelRecord[];
  sources: PlaylistSource[];
  favoriteIdSet: Set<string>;
  recentEntries: RecentEntry[];
  activeChannelId: string | null;
  showChannelLogos: boolean;
  onSelectChannel: (channel: ChannelRecord, preferredRoute?: string) => void;
  onToggleFavorite: (channelId: string) => void;
  onRemoveRecent?: (channelId: string) => void;
  onClearRecent?: () => void;
  onCollapseDesktopSidebar?: () => void;
}

function ChannelLogoAvatar({
  logo,
  name,
}: {
  logo: string;
  name: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) return null;

  return (
    <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-white/[0.05] border border-ui-line/80 dark:border-white/6 flex items-center justify-center overflow-hidden shrink-0">
      <img
        src={logo}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain p-0.5"
      />
    </div>
  );
}

export function ChannelListView({
  mode,
  locale,
  channels,
  sources,
  favoriteIdSet,
  recentEntries,
  activeChannelId,
  showChannelLogos,
  onSelectChannel,
  onToggleFavorite,
  onRemoveRecent,
  onClearRecent,
  onCollapseDesktopSidebar,
}: ChannelListViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [countryFilter, setCountryFilter] = useState('all');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);

  const recentByChannelId = useMemo(() => {
    const map = new Map<string, RecentEntry>();
    for (const entry of recentEntries) map.set(entry.channelId, entry);
    return map;
  }, [recentEntries]);

  // Base list depending on tab mode
  const baseChannels = useMemo(() => {
    if (mode === 'favorites') {
      return channels.filter((ch) => favoriteIdSet.has(ch.id));
    }
    if (mode === 'recent') {
      const chMap = new Map(channels.map((c) => [c.id, c]));
      const ordered: ChannelRecord[] = [];
      for (const entry of recentEntries) {
        const ch = chMap.get(entry.channelId);
        if (ch) ordered.push(ch);
      }
      return ordered;
    }
    return channels;
  }, [mode, channels, favoriteIdSet, recentEntries]);

  // Extract distinct filter facets from base channels
  const facets = useMemo(() => {
    const groupSet = new Set<string>();
    const countrySet = new Set<string>();
    const langSet = new Set<string>();
    const enabledSources = sources.filter((s) => s.enabled);

    for (const ch of baseChannels) {
      groupSet.add(ch.group);
      if (ch.country) countrySet.add(ch.country);
      if (ch.language) langSet.add(ch.language);
    }

    const collator = new Intl.Collator(locale);
    return {
      sources: enabledSources,
      groups: Array.from(groupSet).sort((a, b) =>
        collator.compare(translateCategory(locale, a), translateCategory(locale, b))
      ),
      countries: Array.from(countrySet).sort((a, b) =>
        collator.compare(
          translateCountry(locale, a) ?? a,
          translateCountry(locale, b) ?? b
        )
      ),
      languages: Array.from(langSet).sort((a, b) =>
        collator.compare(
          translateLanguage(locale, a) ?? a,
          translateLanguage(locale, b) ?? b
        )
      ),
    };
  }, [baseChannels, sources, locale]);

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseChannels.filter((ch) => {
      if (sourceFilter !== 'all' && !ch.routes.some((r) => r.sourceId === sourceFilter)) {
        return false;
      }
      if (groupFilter !== 'all' && ch.group !== groupFilter) {
        return false;
      }
      if (countryFilter !== 'all' && ch.country !== countryFilter) {
        return false;
      }
      if (languageFilter !== 'all' && ch.language !== languageFilter) {
        return false;
      }
      if (q) {
        const translatedGroup = translateCategory(locale, ch.group).toLowerCase();
        const hitName = ch.name.toLowerCase().includes(q);
        const hitGroup =
          ch.group.toLowerCase().includes(q) || translatedGroup.includes(q);
        const hitTvg = ch.tvgId?.toLowerCase().includes(q) ?? false;
        if (!hitName && !hitGroup && !hitTvg) return false;
      }
      return true;
    });
  }, [
    baseChannels,
    searchQuery,
    sourceFilter,
    groupFilter,
    countryFilter,
    languageFilter,
    locale,
  ]);
  const { ref: listRef, virtual, start, end } = useChannelWindow(filteredChannels.length);
  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [searchQuery, sourceFilter, groupFilter, countryFilter, languageFilter]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const focusedIndex = virtual && focusedId
    ? filteredChannels.findIndex((channel) => channel.id === focusedId)
    : -1;
  const visibleIndices = Array.from({ length: end - start }, (_, index) => index + start);
  if (focusedIndex >= 0 && focusedIndex < start) visibleIndices.unshift(focusedIndex);
  if (focusedIndex >= end) visibleIndices.push(focusedIndex);

  const activeFacetCount =
    (sourceFilter !== 'all' ? 1 : 0) +
    (groupFilter !== 'all' ? 1 : 0) +
    (countryFilter !== 'all' ? 1 : 0) +
    (languageFilter !== 'all' ? 1 : 0);

  const hasActiveFilters = searchQuery.trim() !== '' || activeFacetCount > 0;
  const hasFilterFacets =
    mode === 'channels' &&
    (facets.sources.length > 1 ||
      facets.countries.length > 0 ||
      facets.languages.length > 0 ||
      facets.groups.length > 1);

  const resetFilters = () => {
    setSearchQuery('');
    setSourceFilter('all');
    setGroupFilter('all');
    setCountryFilter('all');
    setLanguageFilter('all');
  };

  return (
    <section className="space-y-3 lg:flex lg:max-h-[max(24rem,100dvh_-_6.5rem)] lg:flex-col lg:space-y-0 lg:rounded-2xl lg:border lg:border-ui-line lg:dark:border-white/6 lg:bg-white lg:dark:bg-[#141923]">
      <div className="flex items-center justify-between gap-2 lg:min-h-[54px] lg:shrink-0 lg:px-4 lg:pt-3 lg:pb-2">
        <div className="flex lg:flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-sm font-medium text-slate-700 dark:text-slate-300 lg:text-lg lg:font-semibold lg:text-slate-900 dark:lg:text-slate-100">
            {mode === 'favorites'
              ? t(locale, '收藏')
              : mode === 'recent'
                ? t(locale, '最近')
                : t(locale, '频道')}
          </h2>
          {filteredChannels.length > 0 && (
            <span className="text-xs lg:text-sm font-mono lg:font-sans tabular-nums text-slate-600 dark:text-slate-400">
              {t(locale, '共 {count} 个频道', { count: filteredChannels.length })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {mode === 'recent' && recentEntries.length > 0 && onClearRecent && (
            <button
              type="button"
              onClick={() => { if (window.confirm(t(locale, '清空所有最近播放记录？'))) onClearRecent(); }}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors flex items-center gap-1 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t(locale, '清空记录')}</span>
            </button>
          )}

          {onCollapseDesktopSidebar && (
            <button
              type="button"
              onClick={onCollapseDesktopSidebar}
              aria-label={t(locale, '收起列表')}
              title={t(locale, '收起列表')}
              className="hidden lg:flex min-h-[34px] min-w-[34px] rounded-lg items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] transition-colors"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Compact Search + Collapsible Filter Toggle */}
      {(mode === 'channels' || baseChannels.length > 0) && (
        <div className="space-y-2.5 lg:shrink-0 lg:px-4 lg:pb-4">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(locale, '搜索频道名称或分组…')}
                aria-label={t(locale, '搜索频道名称或分组…')}
                className="w-full h-10 pl-9 pr-3 rounded-xl lg:rounded-lg bg-white/80 dark:bg-white/[0.03] lg:bg-slate-50 dark:lg:bg-[#0D1119] border border-ui-line/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]/55"
              />
            </div>

            {hasFilterFacets && (
              <button
                type="button"
                onClick={() => setIsFilterPanelOpen((previous) => !previous)}
                aria-expanded={isFilterPanelOpen}
                className={`h-10 px-3 rounded-xl lg:rounded-lg text-xs lg:text-sm font-medium border flex items-center gap-1.5 transition-colors shrink-0 ${
                  isFilterPanelOpen || activeFacetCount > 0
                    ? 'bg-[#2E7D6B]/12 border-[#2E7D6B]/30 text-[#2E7D6B] dark:text-[#4DB6A0]'
                    : 'bg-white/80 dark:bg-white/[0.03] border-ui-line/80 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t(locale, '筛选')}</span>
                {activeFacetCount > 0 && (
                  <span className="font-mono tabular-nums text-[11px]">
                    {activeFacetCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {/* On-Demand Filter Panel (hidden by default to minimize visual noise) */}
          {hasFilterFacets && isFilterPanelOpen && (
            <div className="p-3 rounded-xl bg-white/70 dark:bg-white/[0.025] border border-ui-line/80 dark:border-white/[0.07] space-y-2.5 lg:max-h-[min(35dvh,18rem)] lg:overflow-y-auto">
              {(facets.sources.length > 1 ||
                facets.countries.length > 0 ||
                facets.languages.length > 0) && (
                <div className="grid grid-cols-2 gap-2">
                  {facets.sources.length > 1 && (
                    <select
                      value={sourceFilter}
                      onChange={(e) => setSourceFilter(e.target.value)}
                      aria-label={t(locale, '全部来源')}
                      className="w-full min-w-0 h-9 px-2.5 rounded-lg bg-white dark:bg-[#141923] border border-ui-line dark:border-white/7 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]/55"
                    >
                      <option value="all">{t(locale, '全部来源')}</option>
                      {facets.sources.map((src) => (
                        <option key={src.id} value={src.id}>
                          {src.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {facets.countries.length > 0 && (
                    <select
                      value={countryFilter}
                      onChange={(e) => setCountryFilter(e.target.value)}
                      aria-label={t(locale, '全部地区')}
                      className="w-full min-w-0 h-9 px-2.5 rounded-lg bg-white dark:bg-[#141923] border border-ui-line dark:border-white/7 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]/55"
                    >
                      <option value="all">{t(locale, '全部地区')}</option>
                      {facets.countries.map((cc) => (
                        <option key={cc} value={cc}>
                          {translateCountry(locale, cc)}
                        </option>
                      ))}
                    </select>
                  )}

                  {facets.languages.length > 0 && (
                    <select
                      value={languageFilter}
                      onChange={(e) => setLanguageFilter(e.target.value)}
                      aria-label={t(locale, '全部语言')}
                      className="w-full min-w-0 h-9 px-2.5 rounded-lg bg-white dark:bg-[#141923] border border-ui-line dark:border-white/7 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2E7D6B]/55"
                    >
                      <option value="all">{t(locale, '全部语言')}</option>
                      {facets.languages.map((lang) => (
                        <option key={lang} value={lang}>
                          {translateLanguage(locale, lang)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {facets.groups.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGroupFilter('all')}
                    className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      groupFilter === 'all'
                        ? 'bg-[#2E7D6B] text-white'
                        : 'bg-slate-200/70 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'
                    }`}
                  >
                    {t(locale, '全部分组')}
                  </button>
                  {facets.groups.map((grp) => {
                    const active = groupFilter === grp;
                    return (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setGroupFilter(grp)}
                        className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 lg:whitespace-normal lg:max-w-full lg:wrap-anywhere ${
                          active
                            ? 'bg-[#2E7D6B] text-white'
                            : 'bg-slate-200/70 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'
                        }`}
                      >
                        {translateCategory(locale, grp)}
                      </button>
                    );
                  })}

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="min-h-[30px] px-2 py-1 rounded-lg text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                    >
                      {t(locale, '重置筛选')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Keep the full list height for virtual rows. Only the surrounding viewport scrolls. */}
      <div ref={scrollRef} className="lg:overflow-y-auto lg:rounded-b-2xl lg:border-t lg:border-ui-line dark:lg:border-white/6">
        {filteredChannels.length === 0 ? (
          <div className="rounded-xl bg-white/70 dark:bg-white/[0.02] border border-ui-line/80 dark:border-white/[0.06] px-6 py-10 text-center space-y-2 lg:border-0 lg:bg-transparent dark:lg:bg-transparent">
            <div className="mx-auto w-9 h-9 rounded-lg bg-slate-100 dark:bg-white/[0.04] flex items-center justify-center text-slate-400">
              {mode === 'favorites' ? (
                <Star className="w-4 h-4" aria-hidden="true" />
              ) : mode === 'recent' ? (
                <Clock className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Search className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <p className="text-sm lg:text-base font-medium text-slate-800 dark:text-slate-200">
              {sources.length > 0 && sources.every((source) => !source.enabled)
                ? t(locale, '请在设置中启用节目源')
                : mode === 'favorites' && baseChannels.length === 0
                ? t(locale, '点击星标收藏频道')
                : mode === 'recent' && baseChannels.length === 0
                  ? t(locale, '暂无最近播放记录')
                  : t(locale, '未找到匹配的频道')}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-2 min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#2E7D6B] dark:text-[#4DB6A0] hover:bg-[#2E7D6B]/10 transition-colors"
              >
                {t(locale, '重置筛选')}
              </button>
            )}
          </div>
        ) : (
          <div
            ref={listRef}
            role="list"
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocusedId(null);
            }}
            className="relative rounded-xl bg-white/70 dark:bg-white/[0.02] border border-ui-line/80 dark:border-white/[0.06] overflow-hidden lg:rounded-none lg:border-0 lg:bg-transparent dark:lg:bg-transparent"
            style={virtual ? { boxSizing: 'content-box', height: filteredChannels.length * CHANNEL_ROW_HEIGHT } : undefined}
            data-testid="channel-list"
          >
            {visibleIndices.map((index) => {
              const ch = filteredChannels[index];
              const isPlayingThis = ch.id === activeChannelId;
              const isFav = favoriteIdSet.has(ch.id);
              const firstQuality = translateQuality(
                locale,
                ch.routes.find((r) => r.quality)?.quality
              );
              const recentItem = mode === 'recent' ? recentByChannelId.get(ch.id) : undefined;

              // Quiet 2-part inline metadata to eliminate peripheral visual clutter
              const metaParts: string[] = [translateCategory(locale, ch.group)];
              if (ch.routes.length > 1) {
                metaParts.push(t(locale, '{count} 条线路', { count: ch.routes.length }));
              } else if (firstQuality) {
                metaParts.push(firstQuality);
              }
              if (recentItem) {
                metaParts.push(formatRelativeTime(locale, recentItem.playedAt));
              }

              return (
                <div
                  key={ch.id}
                  role="listitem"
                  aria-posinset={index + 1}
                  aria-setsize={filteredChannels.length}
                  onFocusCapture={() => setFocusedId(ch.id)}
                  style={virtual ? {
                    position: 'absolute', top: index * CHANNEL_ROW_HEIGHT,
                    insetInline: 0, height: CHANNEL_ROW_HEIGHT,
                  } : undefined}
                  className={`group flex items-center justify-between gap-2 px-3 lg:pl-4 lg:h-[60px] transition-colors ${
                    index < filteredChannels.length - 1
                      ? 'border-b border-ui-line/60 dark:border-white/[0.05]'
                      : ''
                  } ${
                    isPlayingThis
                      ? 'bg-[#2E7D6B]/10 dark:bg-[#2E7D6B]/15'
                      : 'hover:bg-slate-100/70 dark:hover:bg-white/[0.03]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectChannel(ch, recentItem?.routeId)}
                    className="flex-1 min-w-0 py-2.5 lg:py-1.5 min-h-[52px] flex items-center gap-2.5 text-left"
                  >
                    {showChannelLogos && ch.logo && (
                      <ChannelLogoAvatar logo={ch.logo} name={ch.name} />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {isPlayingThis && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[#2E7D6B] dark:bg-[#4DB6A0] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className={`text-sm lg:text-base font-medium truncate ${
                            isPlayingThis
                              ? 'text-[#2E7D6B] dark:text-[#4DB6A0]'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {ch.name}
                        </span>
                      </div>

                      <div className="mt-0.5 text-xs lg:text-sm text-slate-600 dark:text-slate-400 truncate">
                        {metaParts.join(' · ')}
                      </div>
                    </div>
                  </button>

                  {/* Subtle row actions */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(ch.id)}
                      aria-label={`${isFav ? t(locale, '取消收藏') : t(locale, '收藏频道')} ${ch.name}`}
                      aria-pressed={isFav}
                      className={`size-10 rounded-lg flex items-center justify-center transition-colors ${
                        isFav
                          ? 'text-amber-500 dark:text-amber-400 opacity-100'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 lg:size-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>

                    {mode === 'recent' && onRemoveRecent && (
                      <button
                        type="button"
                        onClick={() => onRemoveRecent(ch.id)}
                        aria-label={`${t(locale, '移除')} ${ch.name}`}
                        className="size-10 rounded-lg flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <X className="w-3.5 h-3.5 lg:size-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
