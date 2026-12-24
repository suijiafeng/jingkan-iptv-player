import { ModalCloseButton, ModalSurface } from './ModalSurface';
import { Globe } from 'lucide-react';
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
    >
      <div className="sheet auth-sheet">
        <div className="sheet-head">
          <Globe size={18} className="text-accent shrink-0" aria-hidden="true" />
          <h2 id="network-auth-title" tabIndex={-1} className="flex-1">
            {t(locale, '允许节目单联网吗？')}
          </h2>
          <ModalCloseButton label={t(locale, '取消')} onClose={onCancel} />
        </div>
        <div className="sheet-body space-y-3 text-sm leading-6 text-secondary">
          {writeFailed && <p className="text-rose-700 dark:text-rose-300" role="alert">{t(locale, '保存失败，请检查浏览器存储空间和权限')}</p>}
          <p>{t(locale, '联网后可下载节目单、检测线路。台标需单独开启。')}</p>
          <p className="text-muted">{t(locale, '服务器可能收到你的 IP 和请求头。可在设置中关闭联网。')}</p>
        </div>
        <div className="sheet-footer">
          <button type="button" onClick={onCancel} className="quiet-button">{t(locale, '暂不允许')}</button>
          <button type="button" onClick={onAllow} className="primary-action">{t(locale, '允许')}</button>
        </div>
      </div>
    </ModalSurface>
  );
}
