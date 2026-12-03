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

export interface AppStorageData {
  sources: PlaylistSource[];
  channels: ChannelRecord[];
  favoriteIds: string[];
  recentEntries: RecentEntry[];
  preferences: PlaybackPreferences;
  permissions: NetworkPermissions;
  language: LanguagePreference;
}

type StoredAppData = AppStorageData & { version: 2 };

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

function readAppData() {
  // Reuse the legacy channels key so migration does not need to store a
  // second copy of the largest part of the library.
  const stored = readJson<StoredAppData | ChannelRecord[] | null>(KEYS.channels, null);
  const snapshot = stored && typeof stored === 'object' && 'version' in stored &&
    stored.version === 2 ? stored : null;
  const sources = snapshot ? snapshot.sources : readJson<PlaylistSource[]>(KEYS.sources, []);
  const channels = snapshot ? snapshot.channels : stored;
  const favorites = snapshot ? snapshot.favoriteIds : readJson<string[]>(KEYS.favorites, []);
  const recent = snapshot ? snapshot.recentEntries : readJson<RecentEntry[]>(KEYS.recent, []);
  const preferences = snapshot ? snapshot.preferences : readJson<Partial<PlaybackPreferences>>(KEYS.preferences, {});
  const permissions = snapshot ? snapshot.permissions : readJson<Partial<NetworkPermissions>>(KEYS.permissions, {});
  const language = snapshot ? snapshot.language : readJson<string>(KEYS.language, 'system');
  const data: AppStorageData = {
    sources: Array.isArray(sources) ? sources : [],
    channels: Array.isArray(channels) ? channels : [],
    favoriteIds: Array.isArray(favorites) ? favorites : [],
    recentEntries: Array.isArray(recent) ? recent.slice(0, MAX_RECENT_CHANNELS) : [],
    preferences: { ...DEFAULT_PLAYBACK_PREFERENCES, ...preferences },
    permissions: { ...DEFAULT_NETWORK_PERMISSIONS, ...permissions },
    language: language === 'zh-CN' || language === 'en' ? language : 'system',
  };
  return { data, migrated: snapshot !== null };
}

export function loadAppData(): AppStorageData {
  return readAppData().data;
}

export function updateAppData(
  update: (previous: AppStorageData) => Partial<AppStorageData> | null
): AppStorageData | null {
  const { data, migrated } = readAppData();
  const patch = update(data);
  if (!patch) return null;
  const next = { ...data, ...patch };
  try {
    localStorage.setItem(KEYS.channels, JSON.stringify({ ...next, version: 2 }));
  } catch {
    return null;
  }

  if (!migrated) {
    for (const key of Object.values(KEYS)) {
      if (key === KEYS.channels) continue;
      try {
        localStorage.removeItem(key);
      } catch {
        // The new snapshot is already authoritative.
      }
    }
  }

  return next;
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

export function savePlaybackPreferences(prefs: PlaybackPreferences): boolean {
  return updateAppData(() => ({ preferences: prefs })) !== null;
}

export function saveNetworkPermissions(perms: NetworkPermissions): boolean {
  return updateAppData(() => ({ permissions: perms })) !== null;
}

export function saveLanguagePreference(pref: LanguagePreference): boolean {
  return updateAppData(() => ({ language: pref })) !== null;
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
