import { Plus } from 'lucide-react';
import type { ResolvedLocale } from '../types';
import { t } from '../i18n/core';
import { StandbySurface } from './StandbySurface';

interface OnboardingViewProps {
  locale: ResolvedLocale;
  onStartImport: () => void;
}

export function OnboardingView({ locale, onStartImport }: OnboardingViewProps) {
  return (
    <StandbySurface title={t(locale, '静看 TV')}>
      <button type="button" onClick={onStartImport}>
        <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
        {t(locale, '添加节目单')}
      </button>
    </StandbySurface>
  );
}
