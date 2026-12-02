import { Plus } from 'lucide-react';
import type { ResolvedLocale } from '../types';
import type { ImportMode } from './ImportModal';
import { t } from '../i18n/core';
import { IS_STATIC_PREVIEW } from '../previewMode';

interface OnboardingViewProps {
  locale: ResolvedLocale;
  onStartImport: (mode: ImportMode) => void;
}

const HERO_BACKDROP =
  `${import.meta.env.BASE_URL}src/assets/images/player_standby_backdrop_1795420173934.jpg`;

export function OnboardingView({ locale, onStartImport }: OnboardingViewProps) {
  return (
    <section className="relative isolate mx-auto flex min-h-[min(680px,calc(100svh-136px))] max-w-5xl items-end overflow-hidden bg-[#101918] text-white md:rounded-3xl lg:grid lg:grid-rows-[minmax(min-content,clamp(0px,calc(50svh-128px),680px))_1fr]">
      <img src={HERO_BACKDROP} alt="" className="absolute inset-0 -z-20 h-[76%] w-full object-cover object-[48%_center] md:h-full" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,transparent_15%,rgba(16,25,24,0.12)_36%,#101918_76%)] md:bg-[linear-gradient(40deg,#101918_5%,rgba(16,25,24,0.8)_30%,transparent_70%)]" />
      <div className="mx-auto w-full text-center px-7 pb-24 pt-16 sm:px-12 sm:pt-12 sm:pb-28 md:max-w-xl lg:py-0">
        <h1 className="text-[clamp(23px,7.6vw,36px)] font-semibold leading-tight tracking-tight sm:text-5xl">
          {t(locale, '你的频道，你来做主')}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#c3d2ce]">
          {t(locale, IS_STATIC_PREVIEW ? '导入文件或粘贴节目单内容。' : '使用节目单链接、文件或粘贴内容。')}
        </p>
        <button type="button" onClick={() => onStartImport(IS_STATIC_PREVIEW ? 'file' : 'url')}
          className="mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#b7e6d5] px-6 text-sm font-semibold text-[#113d32] hover:bg-[#d0f1e5] focus-visible:outline-2 focus-visible:outline-offset-4 sm:w-auto">
          <Plus size={17} aria-hidden="true" />{t(locale, '导入节目单')}
        </button>
      </div>
    </section>
  );
}
