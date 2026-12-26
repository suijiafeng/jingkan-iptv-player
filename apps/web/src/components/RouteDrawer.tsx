import { ModalCloseButton, ModalSurface } from './ModalSurface';
import { Check } from 'lucide-react';
import type { ChannelRecord, PlaylistSource, ResolvedLocale } from '../types';
import { isHttpOnlyStreamUrl } from '../domain/streamProxy';
import { extractUrlHost } from '../domain/urlValidation';
import { t, translateQuality } from '../i18n/core';
import { IS_STATIC_PREVIEW } from '../previewMode';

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
    <ModalSurface titleId="route-drawer-title" onDismiss={onClose}>
      <div className="sheet route-sheet">
        <div className="sheet-head">
          <div className="min-w-0">
            <h2 id="route-drawer-title" tabIndex={-1}>{t(locale, '选择线路')}</h2>
            <p className="text-[13px] text-muted truncate mt-1">
              {channel.name} · {t(locale, '{count} 条线路', { count: channel.routes.length })}
            </p>
          </div>
          <ModalCloseButton label={t(locale, '取消')} onClose={onClose} />
        </div>
        <div className="route-list">
          {IS_STATIC_PREVIEW && (
            <span id="route-preview-https-hint" className="sr-only">
              {t(locale, '预览版仅支持浏览器能直连的 HTTPS 线路')}
            </span>
          )}
          {channel.routes.map((route, idx) => {
            const isSelected = idx === activeRouteIndex;
            const sourceName = sourcesById.get(route.sourceId)?.name;
            const quality = translateQuality(locale, route.quality);
            const host = extractUrlHost(route.url);
            const routeName = route.label || t(locale, '线路 {number}', { number: idx + 1 });
            const detail = [sourceName, host].filter(Boolean).join(' · ');
            const previewHttpOnly = IS_STATIC_PREVIEW && isHttpOnlyStreamUrl(route.url);
            const previewHint = t(locale, '预览版仅支持浏览器能直连的 HTTPS 线路');

            return (
              <button
                key={route.id}
                type="button"
                onClick={() => {
                  if (previewHttpOnly) return;
                  onSelectRoute(idx);
                  onClose();
                }}
                aria-current={isSelected ? 'true' : undefined}
                aria-disabled={previewHttpOnly ? 'true' : undefined}
                aria-describedby={previewHttpOnly ? 'route-preview-https-hint' : undefined}
                title={previewHttpOnly ? previewHint : undefined}
                className={`route-option ${previewHttpOnly ? 'preview-unavailable' : ''}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium" title={previewHttpOnly ? previewHint : routeName}>{routeName}</span>
                  <span className="block text-muted text-xs mt-1 truncate" title={previewHttpOnly ? previewHint : detail}>{detail}</span>
                  {route.lastProbe && (
                    <span className={`block text-xs mt-1 tabular-nums ${route.lastProbe.ok ? 'text-accent' : 'text-danger'}`}>
                      {route.lastProbe.ok ? t(locale, '可用') : t(locale, '无法连接')}
                      {route.lastProbe.ok && route.lastProbe.latencyMs !== undefined && ` · ${route.lastProbe.latencyMs} ms`}
                    </span>
                  )}
                </span>
                {quality && <span className="text-[13px] font-mono max-w-[32%] truncate">{quality}</span>}
                <span className="size-5 shrink-0">{isSelected && <Check size={20} className="stroke-2" aria-hidden="true" />}</span>
              </button>
            );
          })}
        </div>
      </div>
    </ModalSurface>
  );
}
