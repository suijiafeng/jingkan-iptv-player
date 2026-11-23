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
  loadLanguagePreference,
  loadNetworkPermissions,
  loadPlaybackPreferences,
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
  const [preferences, setPreferences] = useState<PlaybackPreferences>(() =>
    loadPlaybackPreferences()
  );
  const [permissions, setPermissions] = useState<NetworkPermissions>(() =>
    loadNetworkPermissions()
  );
  const [languagePreference, setLanguagePreference] = useState<LanguagePreference>(() =>
    loadLanguagePreference()
  );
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
    setPreferences(next);
    savePlaybackPreferences(next);
  }, []);

  const updatePermissions = useCallback((next: NetworkPermissions) => {
    setPermissions(next);
    saveNetworkPermissions(next);
  }, []);

  const grantPlaylistNetworkAccess = useCallback(() => {
    setPermissions((previous) => {
      const updated: NetworkPermissions = {
        ...previous,
        allowPlaylistNetwork: true,
      };
      saveNetworkPermissions(updated);
      return updated;
    });
  }, []);

  const updateLanguagePreference = useCallback((next: LanguagePreference) => {
    const persisted = saveLanguagePreference(next);
    if (persisted) {
      setLanguagePreference(next);
    }
  }, []);

  const applyRestoredSettings = useCallback(
    (
      nextPreferences: PlaybackPreferences,
      nextPermissions: NetworkPermissions,
      nextLanguage: LanguagePreference
    ) => {
      setPreferences(nextPreferences);
      setPermissions(nextPermissions);
      setLanguagePreference(nextLanguage);
      savePlaybackPreferences(nextPreferences);
      saveNetworkPermissions(nextPermissions);
      saveLanguagePreference(nextLanguage);
    },
    []
  );

  const resetSettings = useCallback(() => {
    setPreferences(DEFAULT_PLAYBACK_PREFERENCES);
    setPermissions(DEFAULT_NETWORK_PERMISSIONS);
    setLanguagePreference('system');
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
