import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from './ModalSurface';
import { SelectField } from './SelectField';
import { useChannelWindow } from '../hooks/useChannelWindow';
import { MAX_RECENT_CHANNELS } from '../data/storage';
import { isHttpOnlyChannel } from '../domain/streamProxy';
import { CHANNEL_ROW_HEIGHT } from '../lib/channelWindow';
import { IS_STATIC_PREVIEW } from '../previewMode';
import {
  AudioLines,
  ChevronDown,
  Clock,
  Play,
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
  formatNumber,
  formatRelativeTime,
  t,
  translateCategory,
  translateCountry,
  translateLanguage,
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
  onSelectChannel: (channel: ChannelRecord) => void;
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
    <div className="w-8 h-8 rounded-lg bg-surface border border-line flex items-center justify-center overflow-hidden shrink-0">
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
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [sourceFilter, setSourceFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('');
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
    const q = deferredSearchQuery.trim().toLowerCase();
    return baseChannels.filter((ch) => {
      if (sourceFilter !== 'all' && !ch.routes.some((r) => r.sourceId === sourceFilter)) {
        return false;
      }
      if (groupFilter && ch.group !== groupFilter) {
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
    deferredSearchQuery,
    sourceFilter,
    groupFilter,
    countryFilter,
    languageFilter,
    locale,
  ]);
  const { ref: listRef, virtual, start, end } = useChannelWindow(filteredChannels.length);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const focusedIndex = virtual && focusedId
    ? filteredChannels.findIndex((channel) => channel.id === focusedId)
    : -1;
  const visibleIndices = Array.from({ length: end - start }, (_, index) => index + start);
  if (focusedIndex >= 0 && focusedIndex < start) visibleIndices.unshift(focusedIndex);
  if (focusedIndex >= end) visibleIndices.push(focusedIndex);

  const filters = useMemo(() => [
    {
      title: t(locale, '全部来源'), value: sourceFilter, setValue: setSourceFilter,
      options: facets.sources.length > 1 ? facets.sources.map((s) => ({ value: s.id, label: s.name })) : [],
    },
    {
      title: t(locale, '全部地区'), value: countryFilter, setValue: setCountryFilter,
      options: facets.countries.map((value) => ({ value, label: translateCountry(locale, value) })),
    },
    {
      title: t(locale, '全部语言'), value: languageFilter, setValue: setLanguageFilter,
      options: facets.languages.map((value) => ({ value, label: translateLanguage(locale, value) })),
    },
  ].filter((f) => f.options.length > 0), [facets, locale, sourceFilter, countryFilter, languageFilter]);
  const activeFacetCount = filters.filter((f) => f.value !== 'all').length;
  const hasActiveFilters = searchQuery.trim() !== '' || groupFilter !== '' || activeFacetCount > 0;
  const resetFilters = () => {
    setSearchQuery('');
    setSourceFilter('all');
    setGroupFilter('');
    setCountryFilter('all');
    setLanguageFilter('all');
  };

  const [confirmClear, setConfirmClear] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = groupRef.current;
    const active = row?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!row || !active) return;
    if (active.offsetLeft < row.scrollLeft) row.scrollLeft = active.offsetLeft;
    else if (active.offsetLeft + active.offsetWidth > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = active.offsetLeft + active.offsetWidth - row.clientWidth;
    }
  }, [groupFilter, locale]);

  const scrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [searchQuery, sourceFilter, groupFilter, countryFilter, languageFilter]);

  const title = t(locale, mode === 'recent' ? '最近播放' : mode === 'favorites' ? '收藏' : '频道列表');
  const previewHint = t(locale, '预览版仅支持浏览器能直连的 HTTPS 线路');
  const previewHintId = 'static-preview-https-hint';
  const allDisabled = sources.length > 0 && sources.every((source) => !source.enabled);
  const emptyTab = mode !== 'channels' && baseChannels.length === 0;
  const EmptyIcon = emptyTab ? (mode === 'favorites' ? Star : Clock) : Search;
  const groupOptions = useMemo(() => (
    facets.groups.length > 5 && mode === 'channels'
      ? facets.groups.map((group) => (
          <option key={group} value={group}>{translateCategory(locale, group)}</option>
        ))
      : null
  ), [facets.groups, locale, mode]);

  return (
    <section className="channel-browser" aria-label={title}>
      <div className="channel-tools">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2">
            {title}
            {filteredChannels.length > 0 && (
              <span title={mode === 'recent'
                ? t(locale, '最多保留最近播放的 {count} 个频道', { count: MAX_RECENT_CHANNELS })
                : t(locale, '共 {count} 个频道', { count: filteredChannels.length })}>
                {formatNumber(locale, filteredChannels.length)}
              </span>
            )}
          </h2>
          <div className="flex items-center">
            {mode === 'recent' && recentEntries.length > 0 && onClearRecent && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="flex items-center gap-1.5 min-h-9 px-2 text-xs text-muted hover:text-danger"
              >
                <Trash2 size={16} aria-hidden="true" /> {t(locale, '清空记录')}
              </button>
            )}
            {onCollapseDesktopSidebar && (
              <button type="button" onClick={onCollapseDesktopSidebar}
                aria-label={t(locale, '收起列表')} title={t(locale, '收起列表')}
                className="hidden lg:grid size-9 place-items-center rounded-lg text-muted hover:bg-surface hover:text-accent">
                <PanelRightClose size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {!emptyTab && !allDisabled && (
          <>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search size={16} className="text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(locale, '搜索频道或分组')} aria-label={t(locale, '搜索频道或分组')}
                  className="field" />
              </div>
              {mode === 'channels' && filters.length > 0 && (
                <button type="button" onClick={() => setIsFilterPanelOpen((previous) => !previous)}
                  aria-expanded={isFilterPanelOpen} aria-label={t(locale, '筛选')} title={t(locale, '筛选')}
                  data-filtered={activeFacetCount > 0} className="channel-filter tool-button relative">
                  <SlidersHorizontal size={16} aria-hidden="true" />
                  {activeFacetCount > 0 && (
                    <span>{activeFacetCount}</span>
                  )}
                </button>
              )}
            </div>

            {isFilterPanelOpen && (
              <div className="grid grid-cols-2 gap-2">
                {filters.map(({ title, value, setValue, options }) => (
                  <SelectField key={title} value={value} onChange={(e) => setValue(e.target.value)}
                    aria-label={title} className="text-[13px]">
                    <option value="all">{title}</option>
                    {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </SelectField>
                ))}
                {hasActiveFilters && filteredChannels.length > 0 && (
                  <button type="button" onClick={resetFilters}
                    className="min-h-9 text-accent text-xs font-medium">{t(locale, '重置筛选')}</button>
                )}
              </div>
            )}

            {mode === 'channels' && facets.groups.length > 1 && (
              <div className="channel-groups" role="group" aria-label={t(locale, '分组')}>
                <div ref={groupRef} className="quick-groups">
                  {['', ...facets.groups].map((group) => {
                    const label = group ? translateCategory(locale, group) : t(locale, '全部');
                    return (
                      <button key={group} type="button" title={label} aria-pressed={groupFilter === group}
                        onClick={() => setGroupFilter(group)}>
                        {label}
                      </button>
                    );
                  })}
                </div>
                {groupOptions && (
                  <label className="relative ml-auto grid place-items-center size-8 shrink-0 rounded-lg text-muted hover:bg-wash focus-within:outline-2 focus-within:outline-accent">
                    <ChevronDown size={16} aria-hidden="true" />
                    <select className="absolute inset-0 w-full cursor-pointer opacity-0"
                      aria-label={t(locale, '全部分组')} title={t(locale, '全部分组')}
                      value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
                      <option value="">{t(locale, '全部分组')}</option>
                      {groupOptions}
                    </select>
                  </label>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div ref={scrollRef} className="channel-scroll">
        {filteredChannels.length === 0 ? (
          <div className="channel-empty">
            <EmptyIcon size={24} aria-hidden="true" />
            <p className="text-sm text-secondary">
              {allDisabled ? t(locale, '在设置中启用节目来源')
                : emptyTab ? t(locale, mode === 'favorites' ? '点星标收藏频道' : '还没有播放记录')
                : t(locale, '没找到频道')}
            </p>
            {hasActiveFilters && (
              <button type="button" onClick={resetFilters} className="mt-3 min-h-10 px-4 rounded-xl text-sm font-medium text-accent hover:bg-accent/10">
                {t(locale, '重置筛选')}
              </button>
            )}
          </div>
        ) : (
          <div ref={listRef} role="list"
            onBlurCapture={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocusedId(null);
            }}
            className="relative"
            style={virtual ? { height: filteredChannels.length * CHANNEL_ROW_HEIGHT } : undefined}
            data-testid="channel-list"
          >
            {IS_STATIC_PREVIEW && (
              <span id={previewHintId} className="sr-only">{previewHint}</span>
            )}
            {visibleIndices.map((index) => {
              const ch = filteredChannels[index];
              const selected = ch.id === activeChannelId;
              const isFav = favoriteIdSet.has(ch.id);
              const recentItem = mode === 'recent' ? recentByChannelId.get(ch.id) : undefined;
              const meta = translateCategory(locale, ch.group);
              const detail = recentItem ? formatRelativeTime(locale, recentItem.playedAt) : null;
              const previewHttpOnly = IS_STATIC_PREVIEW && isHttpOnlyChannel(ch.routes);

              return (
                <div key={ch.id} role="listitem" aria-posinset={index + 1} aria-setsize={filteredChannels.length}
                  onFocusCapture={() => setFocusedId(ch.id)}
                  title={previewHttpOnly ? previewHint : undefined}
                  style={{
                    height: CHANNEL_ROW_HEIGHT,
                    ...(virtual ? { position: 'absolute', top: index * CHANNEL_ROW_HEIGHT, insetInline: 0 } : {}),
                  }}
                  className={`channel-row group ${selected ? 'selected' : ''} ${previewHttpOnly ? 'preview-unavailable' : ''}`}
                >
                  <button type="button"
                    onClick={() => {
                      if (!previewHttpOnly) onSelectChannel(ch);
                    }}
                    className="flex-1 h-full min-w-0 flex items-center gap-3 text-left"
                    aria-current={selected ? 'true' : undefined}
                    aria-disabled={previewHttpOnly ? 'true' : undefined}
                    aria-describedby={previewHttpOnly ? previewHintId : undefined}
                    title={previewHttpOnly ? previewHint : ch.name}>
                    <span className="channel-index" aria-hidden="true"
                      style={{ width: `${Math.max(2, String(filteredChannels.length).length)}ch` }}>
                      {selected ? <AudioLines size={18} /> : previewHttpOnly ? (
                        <span>{String(index + 1).padStart(2, '0')}</span>
                      ) : (
                        <>
                          <span className="group-hover:hidden">{String(index + 1).padStart(2, '0')}</span>
                          <Play className="hidden group-hover:block text-accent fill-current" size={16} />
                        </>
                      )}
                    </span>
                    {showChannelLogos && ch.logo && <ChannelLogoAvatar key={ch.logo} logo={ch.logo} name={ch.name} />}
                    <span className="min-w-0 flex-1">
                      <span className="channel-name block text-[15px] font-medium truncate">{ch.name}</span>
                      <span className="channel-meta block mt-0.5 text-xs text-muted truncate">{meta}</span>
                    </span>
                    {detail && <span className="channel-detail truncate" title={detail}>{detail}</span>}
                  </button>
                  <button type="button" onClick={() => onToggleFavorite(ch.id)}
                    aria-label={`${isFav ? t(locale, '取消收藏') : t(locale, '收藏频道')} ${ch.name}`}
                    title={isFav ? t(locale, '取消收藏') : t(locale, '收藏频道')}
                    aria-pressed={isFav} className="favorite tool-button ml-1">
                    <Star size={16} aria-hidden="true" />
                  </button>
                  {mode === 'recent' && onRemoveRecent && (
                    <button type="button" onClick={() => onRemoveRecent(ch.id)}
                      aria-label={`${t(locale, '移除')} ${ch.name}`}
                      title={t(locale, '移除')}
                      className="grid shrink-0 place-items-center size-9 text-muted hover:text-danger">
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {confirmClear && onClearRecent && (
        <ConfirmDialog
          locale={locale}
          title={t(locale, '清空最近播放？')}
          message={t(locale, '收藏的频道会保留')}
          action={t(locale, '清空')}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            onClearRecent();
            setConfirmClear(false);
          }}
        />
      )}
    </section>
  );
}
