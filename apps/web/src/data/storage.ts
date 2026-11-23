import type {
  ChannelRecord,
  LanguagePreference,
  NetworkPermissions,
  PlaybackPreferences,
  PlaylistSource,
  RecentEntry,
} from '../types';

export const MAX_RECENT_CHANNELS = 100;

export const DEFAULT_PLAYBACK_PREFERENCES: PlaybackPreferences = {
  audioOnlyDefault: false,
  backgroundPlayback: true,
  autoFailover: true,
  failoverTimeoutSec: 8,
  theme: 'dark',
};

export const DEFAULT_NETWORK_PERMISSIONS: NetworkPermissions = {
  allowPlaylistNetwork: false,
  showChannelLogos: false, // Default OFF per privacy spec
  allowLanguageLookup: false,
};

const KEYS = {
  sources: 'jingkan_tv_sources_v1',
  channels: 'jingkan_tv_channels_v1',
  favorites: 'jingkan_tv_favorites_v1',
  recent: 'jingkan_tv_recent_v1',
  preferences: 'jingkan_tv_prefs_v1',
  permissions: 'jingkan_tv_perms_v1',
  language: 'jingkan_tv_lang_v1',
} as const;

function readJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSources(): PlaylistSource[] {
  return readJson<PlaylistSource[]>(KEYS.sources, []);
}

export function saveSources(sources: PlaylistSource[]): boolean {
  return writeJson(KEYS.sources, sources);
}

export function loadChannels(): ChannelRecord[] {
  return readJson<ChannelRecord[]>(KEYS.channels, []);
}

export function saveChannels(channels: ChannelRecord[]): boolean {
  return writeJson(KEYS.channels, channels);
}

export function loadFavoriteIds(): string[] {
  return readJson<string[]>(KEYS.favorites, []);
}

export function saveFavoriteIds(ids: string[]): boolean {
  return writeJson(KEYS.favorites, ids);
}

export function loadRecentEntries(): RecentEntry[] {
  return readJson<RecentEntry[]>(KEYS.recent, []).slice(0, MAX_RECENT_CHANNELS);
}

export function saveRecentEntries(entries: RecentEntry[]): boolean {
  return writeJson(KEYS.recent, entries.slice(0, MAX_RECENT_CHANNELS));
}

export function pushRecentEntry(
  current: RecentEntry[],
  channelId: string,
  routeId?: string,
  nowMs: number = Date.now()
): RecentEntry[] {
  const filtered = current.filter((item) => item.channelId !== channelId);
  return [{ channelId, routeId, playedAt: nowMs }, ...filtered].slice(
    0,
    MAX_RECENT_CHANNELS
  );
}

export function loadPlaybackPreferences(): PlaybackPreferences {
  return {
    ...DEFAULT_PLAYBACK_PREFERENCES,
    ...readJson<Partial<PlaybackPreferences>>(KEYS.preferences, {}),
  };
}

export function savePlaybackPreferences(prefs: PlaybackPreferences): boolean {
  return writeJson(KEYS.preferences, prefs);
}

export function loadNetworkPermissions(): NetworkPermissions {
  return {
    ...DEFAULT_NETWORK_PERMISSIONS,
    ...readJson<Partial<NetworkPermissions>>(KEYS.permissions, {}),
  };
}

export function saveNetworkPermissions(perms: NetworkPermissions): boolean {
  return writeJson(KEYS.permissions, perms);
}

export function loadLanguagePreference(): LanguagePreference {
  const raw = readJson<string>(KEYS.language, 'system');
  if (raw === 'zh-CN' || raw === 'en' || raw === 'system') return raw;
  return 'system';
}

export function saveLanguagePreference(pref: LanguagePreference): boolean {
  return writeJson(KEYS.language, pref);
}

export function clearAllStoredData(): void {
  if (typeof localStorage === 'undefined') return;
  for (const key of Object.values(KEYS)) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
}
