import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { ResolvedLocale } from '../types';
import { t } from '../i18n/core';
import './dialogs.css';

export function ModalCloseButton({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={label}
      className="tool-button shrink-0"
    >
      <X className="size-4" aria-hidden="true" />
    </button>
  );
}

export function ModalSurface({ titleId, onDismiss, dismissOnBackdrop = true, children }: {
  titleId: string;
  onDismiss: () => void;
  dismissOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // Announce the title on open. Tab then reaches the close button first.
    document.getElementById(titleId)?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [titleId]);

  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="dialog-overlay"
      onKeyDown={(event) => {
        // Keep player shortcuts inactive while a dialog has focus.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onDismiss();
        }
      }}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      onClick={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) onDismiss();
      }}
    >
      {children}
    </dialog>
  );
}

export function ConfirmDialog({ locale, title, message, action, onCancel, onConfirm }: {
  locale: ResolvedLocale;
  title: string;
  message: string;
  action: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  return (
    <ModalSurface titleId={titleId} onDismiss={onCancel}>
      <div className="sheet auth-sheet">
        <div className="sheet-head">
          <h2 id={titleId} tabIndex={-1}>{title}</h2>
          <ModalCloseButton label={t(locale, '关闭')} onClose={onCancel} />
        </div>
        <p className="sheet-body text-sm leading-6 text-secondary wrap-anywhere">{message}</p>
        <div className="sheet-footer">
          <button type="button" className="quiet-button" onClick={onCancel}>{t(locale, '取消')}</button>
          <button type="button" className="quiet-button bg-rose-700 text-white hover:bg-rose-800 hover:text-white"
            onClick={onConfirm}>{action}</button>
        </div>
      </div>
    </ModalSurface>
  );
}
