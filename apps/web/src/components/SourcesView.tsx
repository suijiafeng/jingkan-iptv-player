import { MAX_URLS_PER_SOURCE_PROBE } from '../hooks/useSourceProber';
import { useState } from 'react';
import {
  Activity,
  FileText,
  Link2,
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
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <section aria-labelledby="playlist-sources-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="playlist-sources-heading" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t(locale, '节目来源管理')}
        </h2>

        <button
          type="button"
          onClick={onAddSource}
          className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-white bg-[#2E7D6B] hover:bg-[#256657] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{t(locale, '导入节目单')}</span>
        </button>
      </div>

      {sources.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 p-5">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t(locale, '暂无节目来源')}
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/8 divide-y divide-slate-100 dark:divide-white/8 overflow-hidden">
          {sources.map((src) => {
            const isProbing = probingSourceId === src.id;
            const isConfirmingDelete = confirmDeleteId === src.id;

            return (
              <div key={src.id} className="p-5 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2.5">
                      {src.kind === 'url' ? (
                        <Link2
                          className="w-4 h-4 text-[#2E7D6B] dark:text-[#4DB6A0] shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <FileText
                          className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {src.name}
                      </h3>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          src.enabled
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {src.enabled ? t(locale, '已启用') : t(locale, '已停用')}
                      </span>
                    </div>

                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                      {src.kind === 'url' ? src.url : src.fileName}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-0.5 tabular-nums">
                      <span>{t(locale, '共 {count} 个频道', { count: src.channelCount })}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t(locale, '{count} 条线路', { count: src.routeCount })}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{src.encoding}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t(locale, '更新于')} {formatRelativeTime(locale, src.updatedAt)}
                      </span>
                    </div>

                    {src.healthSummary && (
                      <div className="text-xs font-mono tabular-nums pt-1 text-slate-600 dark:text-slate-300">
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
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onProbeSource && (
                      <button
                        type="button"
                        onClick={() => isProbing ? onStopProbe() : onProbeSource(src.id)}
                        disabled={probingSourceId !== null && !isProbing}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/10 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                      >
                        {isProbing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Activity className="w-3.5 h-3.5" aria-hidden="true" />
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
                      className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/10 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Power className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{src.enabled ? t(locale, '停用') : t(locale, '启用')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onEditSource(src)}
                      aria-label={`${t(locale, '编辑')} ${src.name}`}
                      className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] flex items-center justify-center transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(src.id)}
                      aria-label={`${t(locale, '删除')} ${src.name}`}
                      className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {failedProbeSourceId === src.id && (
                  <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                    {t(locale, '检测未完成，请重试。')}
                  </p>
                )}

                {isConfirmingDelete && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-rose-700 dark:text-rose-300">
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
                        className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {t(locale, '取消')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSource(src.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-white bg-rose-600 hover:bg-rose-700"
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
