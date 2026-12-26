import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  LanguagePreference,
  NetworkPermissions,
  PlaybackPreferences,
} from '../types';
import type { AppStorageData } from '../data/storage';
import type { CommitData } from './useAppLibrary';
import { resolveLocale } from '../i18n/core';

export function useAppSettings(data: AppStorageData, commit: CommitData) {
  const { preferences, permissions, language: languagePreference } = data;
  const [systemLanguage, setSystemLanguage] = useState<string>(() =>
    typeof navigator !== 'undefined' ? navigator.language : 'zh-CN'
  );

  const locale = useMemo(
    () => resolveLocale(languagePreference, systemLanguage),
    [languagePreference, systemLanguage]
  );

  // Re-read system language when returning to foreground
  useEffect(() => {
    const syncSystemLanguage = () => {
      if (typeof navigator !== 'undefined' && navigator.language) {
        setSystemLanguage(navigator.language);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncSystemLanguage();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', syncSystemLanguage);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', syncSystemLanguage);
    };
  }, []);

  // Keep <html lang="..."> synced with active locale
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Keep Tailwind v4 .dark class synced with theme preference
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const applyThemeClass = () => {
      const shouldUseDark =
        preferences.theme === 'dark' ||
        (preferences.theme === 'system' && mediaQuery.matches);
      document.documentElement.classList.toggle('dark', shouldUseDark);
      const colorSchemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
      if (colorSchemeMeta) {
        colorSchemeMeta.content =
          preferences.theme === 'light'
            ? 'light'
            : preferences.theme === 'dark'
              ? 'dark'
              : 'light dark';
      }
    };

    applyThemeClass();
    mediaQuery.addEventListener('change', applyThemeClass);
    return () => mediaQuery.removeEventListener('change', applyThemeClass);
  }, [preferences.theme]);

  const updatePreferences = (patch: Partial<PlaybackPreferences>) =>
    commit((previous) => ({ preferences: { ...previous.preferences, ...patch } }));
  const updatePermissions = (patch: Partial<NetworkPermissions>) =>
    commit((previous) => ({ permissions: { ...previous.permissions, ...patch } }));
  const updateLanguagePreference = (language: LanguagePreference) =>
    commit(() => ({ language }));
  const grantPlaylistNetworkAccess = useCallback(() =>
    commit((previous) => ({ permissions: { ...previous.permissions, allowPlaylistNetwork: true } })),
  [commit]);

  return {
    preferences,
    permissions,
    languagePreference,
    systemLanguage,
    locale,
    updatePreferences,
    updatePermissions,
    grantPlaylistNetworkAccess,
    updateLanguagePreference,
  };
}
