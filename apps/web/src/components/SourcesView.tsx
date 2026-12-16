import { MAX_URLS_PER_SOURCE_PROBE } from '../hooks/useSourceProber';
import { useId, useState } from 'react';
import {
  Activity,
  ChevronDown,
  FileText,
  Link2,
  ListVideo,
  Loader2,
  Pencil,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import type { PlaylistSource, ResolvedLocale } from '../types';
import { formatNumber, formatRelativeTime, t } from '../i18n/core';

interface SourcesViewProps {
  locale: ResolvedLocale;
  sources: PlaylistSource[];
  failedProbeSourceId: string | null;
  probingSourceId: string | null;
  onStopProbe: () => void;
  onAddSource: () => void;
  onEditSource: (source: PlaylistSource) => void;
  onToggleSourceEnabled: (sourceId: string) => void;
  onDeleteSource: (sourceId: string) => void;
  onProbeSource?: (sourceId: string) => void;
}

export function SourcesView({
  locale,
  sources,
  failedProbeSourceId,
  probingSourceId,
  onStopProbe,
  onAddSource,
  onEditSource,
  onToggleSourceEnabled,
  onDeleteSource,
  onProbeSource,
}: SourcesViewProps) {
  const listId = useId();
  const [expandedId, setExpandedId] = useState<string | null>(probingSourceId);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <section aria-labelledby="playlist-sources-heading" className="space-y-2">
      <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-3">
        <h2 id="playlist-sources-heading" className="text-sm font-semibold lg:text-lg lg:flex lg:items-center lg:gap-2 text-slate-900 dark:text-slate-100">
          <ListVideo className="hidden lg:block size-[18px] text-[#2E7D6B] dark:text-[#78BBAE]" strokeWidth={1.75} aria-hidden="true" />
          {t(locale, '节目来源管理')}
          <span className="hidden lg:inline text-sm font-normal tabular-nums text-slate-500 dark:text-slate-400">
            {formatNumber(locale, sources.length)}
          </span>
        </h2>

        <button
          type="button"
          onClick={onAddSource}
          className="min-h-10 px-4 py-2 lg:min-h-9 lg:px-3 rounded-lg text-sm font-medium text-white bg-[#2E7D6B] hover:bg-[#256657] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{t(locale, '导入节目单')}</span>
        </button>
      </div>

      {sources.length === 0 ? (
        <p className="border-t border-slate-200 dark:border-white/10 py-4 lg:pl-[26px] text-sm text-slate-500 dark:text-slate-400">
          {t(locale, '暂无节目来源')}
        </p>
      ) : (
        <div className="border-t border-slate-200 dark:border-white/10 divide-y divide-slate-200/70 dark:divide-white/6">
          {sources.map((src, index) => {
            const isProbing = probingSourceId === src.id;
            const isConfirmingDelete = confirmDeleteId === src.id;
            const isExpanded = expandedId === src.id;
            const detailsId = `${listId}-source-${index}`;
            const sourceIcon = src.kind === 'url' ? (
              <Link2 className="size-4 shrink-0 text-[#2E7D6B] dark:text-[#4DB6A0]" aria-hidden="true" />
            ) : (
              <FileText className="size-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            );
            const enabledStatus = (
              <span
                className={`text-xs lg:text-sm font-medium shrink-0 ${
                  src.enabled
                    ? 'text-[#2E7D6B] dark:text-[#4DB6A0]'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {src.enabled ? t(locale, '已启用') : t(locale, '已停用')}
              </span>
            );
            const counts = (
              <>
                <span>{t(locale, '共 {count} 个频道', { count: src.channelCount })}</span>
                <span aria-hidden="true">·</span>
                <span>{t(locale, '{count} 条线路', { count: src.routeCount })}</span>
              </>
            );

            return (
              <div key={src.id} className="py-4 space-y-4 lg:py-0 lg:space-y-0">
                <h3 className="hidden lg:block">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={detailsId}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setExpandedId(isExpanded ? null : src.id);
                    }}
                    className="flex w-full min-h-14 items-center gap-2.5 py-3 text-left hover:bg-slate-200/50 dark:hover:bg-white/[0.03] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2E7D6B] dark:focus-visible:outline-[#4DB6A0]"
                  >
                    {sourceIcon}
                    <span className="min-w-0 flex-1 truncate text-base font-medium text-slate-900 dark:text-slate-100" title={src.name}>
                      {src.name}
                    </span>
                    <span className="mr-5 flex items-center gap-2 text-sm tabular-nums text-slate-500 dark:text-slate-400">
                      {counts}
                      {isProbing && <span role="status">{t(locale, '检测中…')}</span>}
                    </span>
                    {enabledStatus}
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 shrink-0 text-slate-500 dark:text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                </h3>

                <div
                  id={detailsId}
                  className={`flex flex-wrap items-start justify-between gap-4 lg:pl-[26px] lg:pb-4 lg:items-center ${isExpanded ? '' : 'lg:hidden'}`}
                >
                  <div className="@container min-w-0 flex-1 basis-60 space-y-1">
                    <div className="flex items-center gap-2 lg:hidden">
                      {sourceIcon}
                      <h3 className="text-base font-medium text-slate-900 dark:text-slate-100 truncate" title={src.name}>
                        {src.name}
                      </h3>
                      {enabledStatus}
                    </div>

                    <div className="text-xs lg:text-sm font-mono text-slate-500 dark:text-slate-400 truncate">
                      {src.kind === 'url' ? src.url : src.fileName}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs lg:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="contents lg:hidden">
                        {counts}
                        <span aria-hidden="true">·</span>
                      </span>
                      <span className="font-mono">{src.encoding}</span>
                      <span className="hidden @sm:inline lg:inline" aria-hidden="true">·</span>
                      <span className="basis-full @sm:basis-auto lg:basis-auto">
                        {t(locale, '更新于')} {formatRelativeTime(locale, src.updatedAt)}
                      </span>
                    </div>

                    {src.healthSummary && (
                      <div className="text-xs lg:text-sm font-mono tabular-nums pt-1 text-slate-600 dark:text-slate-300">
                        {t(locale, '可用')}:{' '}
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          {formatNumber(locale, src.healthSummary.reachable)} /{' '}
                          {formatNumber(locale, src.healthSummary.checked)}
                        </span>
                        {src.healthSummary.avgLatencyMs !== undefined && (
                          <>
                            {' · '}
                            {t(locale, '平均延迟')} {src.healthSummary.avgLatencyMs}ms
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Controls */}
                  <div className="flex max-w-full items-center gap-1 @sm:gap-2">
                    {onProbeSource && (
                      <button
                        type="button"
                        onClick={() => isProbing ? onStopProbe() : onProbeSource(src.id)}
                        disabled={probingSourceId !== null && !isProbing}
                        className="min-h-10 px-2 @sm:px-3 py-2 rounded-lg text-xs lg:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/10 disabled:opacity-60 transition-colors flex items-center gap-2"
                      >
                        {isProbing ? (
                          <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                        ) : (
                          <Activity className="hidden @sm:block size-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {isProbing ? t(locale, '停止检测') : src.routeCount > MAX_URLS_PER_SOURCE_PROBE
                            ? t(locale, '抽检前 {count} 个地址', { count: MAX_URLS_PER_SOURCE_PROBE })
                            : t(locale, '检测可用性')}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleSourceEnabled(src.id)}
                      aria-label={`${src.enabled ? t(locale, '停用') : t(locale, '启用')} ${src.name}`}
                      className="min-h-10 px-2 @sm:px-3 py-2 rounded-lg text-xs lg:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors flex items-center gap-2 whitespace-nowrap"
                    >
                      <Power className="hidden @sm:block size-4" aria-hidden="true" />
                      <span>{src.enabled ? t(locale, '停用') : t(locale, '启用')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onEditSource(src)}
                      aria-label={`${t(locale, '编辑')} ${src.name}`}
                      className="size-10 shrink-0 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center justify-center transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExpandedId(src.id);
                        setConfirmDeleteId(src.id);
                      }}
                      aria-label={`${t(locale, '删除')} ${src.name}`}
                      className="size-10 shrink-0 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {failedProbeSourceId === src.id && (
                  <p role="alert" className="text-xs lg:text-sm text-rose-700 dark:text-rose-300 lg:pl-[26px] lg:pb-4">
                    {t(locale, '检测未完成，请重试。')}
                  </p>
                )}

                {isConfirmingDelete && (
                  <div className="border-l-2 border-rose-500/50 pl-4 py-2 flex flex-wrap items-center justify-between gap-3 lg:ml-[26px] lg:mb-4">
                    <span className="text-xs lg:text-sm text-rose-700 dark:text-rose-300 wrap-anywhere">
                      {t(
                        locale,
                        '确认删除来源「{name}」？将同时移除该来源下的频道与线路。',
                        { name: src.name }
                      )}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-3 rounded-lg text-xs lg:text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {t(locale, '取消')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSource(src.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[36px] px-3 rounded-lg text-xs lg:text-sm font-medium text-white bg-rose-600 hover:bg-rose-700"
                      >
                        {t(locale, '确认删除')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
