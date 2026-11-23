import { Check, Radio, X } from 'lucide-react';
import type { ChannelRecord, PlaylistSource, ResolvedLocale } from '../types';
import { extractUrlHost } from '../domain/urlValidation';
import { t, translateQuality } from '../i18n/core';

interface RouteDrawerProps {
  open: boolean;
  locale: ResolvedLocale;
  channel: ChannelRecord | null;
  activeRouteIndex: number;
  sourcesById: Map<string, PlaylistSource>;
  onSelectRoute: (index: number) => void;
  onClose: () => void;
}

export function RouteDrawer({
  open,
  locale,
  channel,
  activeRouteIndex,
  sourcesById,
  onSelectRoute,
  onClose,
}: RouteDrawerProps) {
  if (!open || !channel) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="route-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden max-h-[82vh] flex flex-col">
        <div className="sm:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/8">
          <div className="min-w-0">
            <h2
              id="route-drawer-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              {t(locale, '选择播放线路')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {channel.name} · {t(locale, '{count} 条线路', { count: channel.routes.length })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, '取消')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-white/6">
          {channel.routes.map((route, idx) => {
            const isSelected = idx === activeRouteIndex;
            const sourceName = sourcesById.get(route.sourceId)?.name;
            const quality = translateQuality(locale, route.quality);
            const host = extractUrlHost(route.url);
            const routePrefix = locale === 'en' ? 'Route' : '线路';
            const routeTitle =
              route.label ||
              (quality ? `${routePrefix} ${idx + 1} · ${quality}` : `${routePrefix} ${idx + 1}`);

            return (
              <button
                key={route.id}
                type="button"
                onClick={() => {
                  onSelectRoute(idx);
                  onClose();
                }}
                aria-current={isSelected ? 'true' : undefined}
                className={`w-full text-left px-6 py-3.5 min-h-[60px] flex items-center justify-between gap-4 transition-colors ${
                  isSelected
                    ? 'bg-[#2E7D6B]/10 dark:bg-[#2E7D6B]/15'
                    : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Radio
                      className={`w-4 h-4 shrink-0 ${
                        isSelected
                          ? 'text-[#2E7D6B] dark:text-[#4DB6A0]'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span
                      className={`text-sm font-medium truncate ${
                        isSelected
                          ? 'text-[#2E7D6B] dark:text-[#4DB6A0]'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {routeTitle}
                    </span>
                  </div>

                  <div className="mt-1 pl-6 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {quality && <span className="font-mono tabular-nums">{quality}</span>}
                    {quality && <span aria-hidden="true">·</span>}
                    {sourceName && <span className="truncate max-w-[160px]">{sourceName}</span>}
                    {sourceName && <span aria-hidden="true">·</span>}
                    <span className="font-mono truncate max-w-[200px]">{host}</span>
                    {route.lastProbe && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono tabular-nums ${
                            route.lastProbe.ok
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {route.lastProbe.ok
                            ? `${t(locale, '可用')} ${route.lastProbe.latencyMs ?? 0}ms`
                            : t(locale, '不可达')}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {isSelected && (
                  <Check
                    className="w-4 h-4 shrink-0 text-[#2E7D6B] dark:text-[#4DB6A0]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
