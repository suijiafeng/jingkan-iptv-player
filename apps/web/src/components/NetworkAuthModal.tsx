import { ModalSurface } from './ModalSurface';
import { Globe, ShieldAlert, X } from 'lucide-react';
import type { ResolvedLocale } from '../types';
import { t } from '../i18n/core';

interface NetworkAuthModalProps {
  open: boolean;
  locale: ResolvedLocale;
  writeFailed: boolean;
  onAllow: () => void;
  onCancel: () => void;
}

export function NetworkAuthModal({
  open,
  locale,
  writeFailed,
  onAllow,
  onCancel,
}: NetworkAuthModalProps) {
  if (!open) return null;

  return (
    <ModalSurface
      titleId="network-auth-title"
      onDismiss={onCancel}
      dismissOnBackdrop={false}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141923] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/8">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-[#2E7D6B] dark:text-[#4DB6A0]" aria-hidden="true" />
            <h2
              id="network-auth-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {t(locale, '需要应用内联网授权')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t(locale, '取消')}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-3.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {writeFailed && <p role="alert">{t(locale, '浏览器存储空间不足或无法写入，请释放空间后重试。')}</p>}
          <p>
            {t(
              locale,
              '静看 TV 默认不主动发起外部网络请求。执行远程拉取、地址检测或外部台标加载前，需要你的明确授权。'
            )}
          </p>
          <div className="flex items-start gap-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.04] p-3.5 text-xs text-slate-600 dark:text-slate-400">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <p>
              {t(
                locale,
                '目标服务器可能会收到你的 IP 地址及常规请求头信息。你可随时在「设置」中撤回授权。'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 dark:border-white/8">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0"
          >
            {t(locale, '暂不授权')}
          </button>
          <button
            type="button"
            onClick={onAllow}
            className="min-h-[42px] px-4 py-2 rounded-lg text-sm font-medium text-white bg-[#2E7D6B] hover:bg-[#256657] transition-colors whitespace-nowrap shrink-0"
          >
            {t(locale, '同意并继续')}
          </button>
        </div>
      </div>
    </ModalSurface>
  );
}
