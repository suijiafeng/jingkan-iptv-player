import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  LanguagePreference,
  NetworkPermissions,
  PlaybackPreferences,
  ResolvedLocale,
} from '../types';
import {
  DEFAULT_NETWORK_PERMISSIONS,
  DEFAULT_PLAYBACK_PREFERENCES,
  loadAppData,
  saveLanguagePreference,
  saveNetworkPermissions,
  savePlaybackPreferences,
} from '../data/storage';
import { resolveLocale } from '../i18n/core';

export interface AppSettingsController {
  preferences: PlaybackPreferences;
  permissions: NetworkPermissions;
  languagePreference: LanguagePreference;
  systemLanguage: string;
  locale: ResolvedLocale;
  updatePreferences: (next: PlaybackPreferences) => void;
  updatePermissions: (next: NetworkPermissions) => void;
  grantPlaylistNetworkAccess: () => void;
  updateLanguagePreference: (next: LanguagePreference) => void;
  applyRestoredSettings: (
    nextPreferences: PlaybackPreferences,
    nextPermissions: NetworkPermissions,
    nextLanguage: LanguagePreference
  ) => void;
  resetSettings: () => void;
}

export function useAppSettings(): AppSettingsController {
  const [{ preferences, permissions, languagePreference }, setSettings] = useState(() => {
    const data = loadAppData();
    return {
      preferences: data.preferences,
      permissions: data.permissions,
      languagePreference: data.language,
    };
  });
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
    };

    applyThemeClass();
    mediaQuery.addEventListener('change', applyThemeClass);
    return () => mediaQuery.removeEventListener('change', applyThemeClass);
  }, [preferences.theme]);

  const updatePreferences = useCallback((next: PlaybackPreferences) => {
    if (savePlaybackPreferences(next)) {
      setSettings((previous) => ({ ...previous, preferences: next }));
    }
  }, []);

  const updatePermissions = useCallback((next: NetworkPermissions) => {
    if (saveNetworkPermissions(next)) {
      setSettings((previous) => ({ ...previous, permissions: next }));
    }
  }, []);

  const grantPlaylistNetworkAccess = useCallback(() => {
    const updated = { ...permissions, allowPlaylistNetwork: true };
    saveNetworkPermissions(updated);
    setSettings((previous) => ({ ...previous, permissions: updated }));
  }, [permissions]);

  const updateLanguagePreference = useCallback((next: LanguagePreference) => {
    const persisted = saveLanguagePreference(next);
    if (persisted) {
      setSettings((previous) => ({ ...previous, languagePreference: next }));
    }
  }, []);

  const applyRestoredSettings = useCallback(
    (
      nextPreferences: PlaybackPreferences,
      nextPermissions: NetworkPermissions,
      nextLanguage: LanguagePreference
    ) => {
      // The backup restore has already committed the settings with the library.
      setSettings({
        preferences: nextPreferences,
        permissions: nextPermissions,
        languagePreference: nextLanguage,
      });
    },
    []
  );

  const resetSettings = useCallback(() => {
    setSettings({
      preferences: DEFAULT_PLAYBACK_PREFERENCES,
      permissions: DEFAULT_NETWORK_PERMISSIONS,
      languagePreference: 'system',
    });
  }, []);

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
    applyRestoredSettings,
    resetSettings,
  };
}
