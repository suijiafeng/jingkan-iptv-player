import { ArrowLeft, History, Moon, Plus, Settings, Star, Sun, TvMinimal } from 'lucide-react';
import type { ActiveTab, ResolvedLocale, ThemePreference } from '../types';
import { t } from '../i18n/core';
import mark from '../assets/mark.svg';

interface AppNavigationProps {
  locale: ResolvedLocale;
  activeTab: ActiveTab;
  hasSources: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onChangeTheme: (theme: ThemePreference) => void;
  onImport?: () => void;
}

export function AppNavigation({
  locale, activeTab, hasSources, onNavigate, onChangeTheme, onImport,
}: AppNavigationProps) {
  if (!hasSources) {
    return (
      <header className="app-header">
        <div className="app-toolbar">
          <button className="flex w-fit items-center gap-2 min-h-10 text-sm" type="button" onClick={() => onNavigate('channels')}>
            <ArrowLeft size={18} aria-hidden="true" />{t(locale, '返回')}
          </button>
        </div>
      </header>
    );
  }

  const tabs = [
    { id: 'channels', label: t(locale, '频道'), icon: TvMinimal },
    { id: 'favorites', label: t(locale, '收藏'), icon: Star },
    { id: 'recent', label: t(locale, '最近播放'), icon: History },
    { id: 'settings', label: t(locale, '设置'), icon: Settings },
  ] as const;

  const links = tabs.map(({ id, label, icon: Icon }) => (
    <button key={id} type="button" onClick={() => onNavigate(id)}
      aria-current={activeTab === id ? 'page' : undefined}>
      <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
      {label}
    </button>
  ));

  return (
    <>
      <header className="app-header">
        <div className="app-toolbar">
          <button type="button" onClick={() => onNavigate('channels')} className="brand">
            <img src={mark} alt="" width="36" height="36" />
            {t(locale, '静看 TV')}
          </button>

          <nav className="desktop-tabs" aria-label={t(locale, '主导航')}>
            {links.slice(0, 3)}
          </nav>

          <div className="flex items-center justify-self-end gap-1 sm:gap-2">
            {onImport && (
              <button type="button" className="toolbar-import" onClick={onImport} aria-label={t(locale, '添加节目单')}>
                <Plus size={18} aria-hidden="true" />
                <span className="hidden sm:inline">{t(locale, '添加节目单')}</span>
                <span className="sm:hidden">{t(locale, '添加')}</span>
              </button>
            )}
            <button type="button" onClick={() => onChangeTheme('light')}
              className="header-tool hidden dark:flex" title={t(locale, '切换到浅色模式')} aria-label={t(locale, '切换到浅色模式')}>
              <Sun size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => onChangeTheme('dark')}
              className="header-tool flex dark:hidden" title={t(locale, '切换到深色模式')} aria-label={t(locale, '切换到深色模式')}>
              <Moon size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <span className="hidden md:block h-4 w-px bg-current opacity-20" aria-hidden="true" />
            <button type="button" onClick={() => onNavigate('settings')} className="header-tool hidden md:flex"
              aria-label={t(locale, '设置')} title={t(locale, '设置')}
              aria-current={activeTab === 'settings' ? 'page' : undefined}>
              <Settings size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <nav className="mobile-tabs" aria-label={t(locale, '主导航')}>{links}</nav>
    </>
  );
}
