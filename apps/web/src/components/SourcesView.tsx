import { MAX_URLS_PER_SOURCE_PROBE } from '../hooks/useSourceProber';
import { useState } from 'react';
import { SettingSwitch } from './SettingSwitch';
import { ConfirmDialog } from './ModalSurface';
import {
  Activity,
  FileText,
  Link2,
  Loader2,
  Pencil,
  Plus,
  ChevronDown,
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
    <section aria-labelledby="playlist-sources-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="playlist-sources-heading" className="section-title">
          {t(locale, '节目来源')}
        </h2>

        <button
          type="button"
          onClick={onAddSource}
          className="primary-action px-3 min-h-9"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{t(locale, '添加节目单')}</span>
        </button>
      </div>

      {sources.length === 0 ? (
        <div className="mt-2 border-t border-line py-4">
          <p className="text-sm text-muted">
            {t(locale, '暂无节目来源')}
          </p>
        </div>
      ) : (
        <div className="settings-rows mt-2">
          {sources.map((src) => {
            const isProbing = probingSourceId === src.id;
            const isConfirmingDelete = confirmDeleteId === src.id;

            return (
              <div key={src.id} className="py-3 space-y-2">
                <div className="source-row">
                  <div className="min-w-0">
                    <details className="source-details">
                      <summary>
                        {src.kind === 'url'
                          ? <Link2 size={16} className="shrink-0 text-muted" aria-hidden="true" />
                          : <FileText size={16} className="shrink-0 text-muted" aria-hidden="true" />}
                        <span className="truncate" title={src.name}>{src.name}</span>
                        <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden="true" />
                      </summary>
                      <div className="text-[13px] text-muted pl-6 py-2 space-y-1">
                        <p className="wrap-anywhere">{src.kind === 'url' ? src.url : src.fileName}</p>
                        <p>{src.encoding} · {t(locale, '更新于')} {formatRelativeTime(locale, src.updatedAt)}</p>
                      </div>
                    </details>
                    <p className="pl-6 text-[13px] text-muted tabular-nums">
                      {t(locale, '共 {count} 个频道', { count: src.channelCount })} · {t(locale, '{count} 条线路', { count: src.routeCount })}
                    </p>

                    {src.healthSummary && (
                      <div className="text-xs tabular-nums pt-1 pl-6 text-secondary">
                        {t(locale, '可用')}:{' '}
                        <span className="text-accent font-medium">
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
                  <div className="source-actions flex flex-wrap items-center gap-1">
                    {onProbeSource && (
                      <button
                        type="button"
                        onClick={() => isProbing ? onStopProbe() : onProbeSource(src.id)}
                        disabled={probingSourceId !== null && !isProbing}
                        className="quiet-button px-2 text-[13px] disabled:opacity-60"
                      >
                        {isProbing ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Activity className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>
                          {isProbing ? t(locale, '停止检测') : src.routeCount > MAX_URLS_PER_SOURCE_PROBE
                            ? t(locale, '抽检前 {count} 个地址', { count: MAX_URLS_PER_SOURCE_PROBE })
                            : t(locale, '检测线路')}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onEditSource(src)}
                      aria-label={`${t(locale, '编辑')} ${src.name}`}
                      title={t(locale, '编辑')} className="tool-button"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(src.id)}
                      aria-label={`${t(locale, '删除')} ${src.name}`}
                      title={t(locale, '删除')} className="tool-button hover:text-rose-600 dark:hover:text-rose-300"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <SettingSwitch
                    label={t(locale, '启用来源「{name}」', { name: src.name })}
                    checked={src.enabled}
                    onChange={() => onToggleSourceEnabled(src.id)}
                  />
                </div>

                {failedProbeSourceId === src.id && (
                  <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">
                    {t(locale, '检测未完成，请重试。')}
                  </p>
                )}

                {isConfirmingDelete && (
                  <ConfirmDialog
                    locale={locale}
                    title={t(locale, '删除节目来源')}
                    message={t(locale, '「{name}」下的频道和线路也会删除。', { name: src.name })}
                    action={t(locale, '删除')}
                    onCancel={() => setConfirmDeleteId(null)}
                    onConfirm={() => {
                      onDeleteSource(src.id);
                      setConfirmDeleteId(null);
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
