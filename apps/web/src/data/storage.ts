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
  activity: 'jingkan_tv_activity_v1',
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

type StoredAppData = AppStorageData & { version: 2; activityVersion?: string };
type StoredActivity = Pick<AppStorageData, 'favoriteIds' | 'recentEntries'> & {
  activityVersion: string | null;
};
let parsedLibrary: {
  serialized: string;
  data: StoredAppData | ChannelRecord[] | null;
} | undefined;

function readJson<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  return raw === null ? fallback : JSON.parse(raw) as T;
}

function readStoredLibrary() {
  const serialized = localStorage.getItem(KEYS.channels);
  if (serialized === null) return null;
  if (parsedLibrary?.serialized === serialized) return parsedLibrary.data;
  const data = JSON.parse(serialized);
  if (!Array.isArray(data) && !(data?.version === 2 &&
    Array.isArray(data.sources) && Array.isArray(data.channels) &&
    Array.isArray(data.favoriteIds) && Array.isArray(data.recentEntries))) {
    throw new Error('Invalid stored library');
  }
  parsedLibrary = { serialized, data };
  return data as StoredAppData | ChannelRecord[];
}

function readAppData() {
  const stored = readStoredLibrary();
  const snapshot = stored && typeof stored === 'object' && 'version' in stored &&
    stored.version === 2 ? stored : null;
  const activityVersion = snapshot?.activityVersion ?? null;
  const activity = snapshot ? readJson<StoredActivity | null>(KEYS.activity, null) : null;
  const currentActivity = activity?.activityVersion === activityVersion ? activity : null;
  const sources = snapshot ? snapshot.sources : readJson<PlaylistSource[]>(KEYS.sources, []);
  const channels = snapshot ? snapshot.channels : Array.isArray(stored) ? stored : [];
  const favorites = snapshot ? snapshot.favoriteIds : readJson<string[]>(KEYS.favorites, []);
  const recent = snapshot ? snapshot.recentEntries : readJson<RecentEntry[]>(KEYS.recent, []);
  const preferences = snapshot ? snapshot.preferences : readJson<Partial<PlaybackPreferences>>(KEYS.preferences, {});
  const permissions = snapshot ? snapshot.permissions : readJson<Partial<NetworkPermissions>>(KEYS.permissions, {});
  const language = snapshot ? snapshot.language : readJson<string>(KEYS.language, 'system');
  if (!Array.isArray(sources) || (channels !== null && !Array.isArray(channels)) ||
      !Array.isArray(favorites) || !Array.isArray(recent) ||
      (currentActivity && (!Array.isArray(currentActivity.favoriteIds) || !Array.isArray(currentActivity.recentEntries)))) {
    throw new Error('Invalid stored records');
  }
  const data: AppStorageData = {
    sources,
    channels: channels ?? [],
    favoriteIds: currentActivity?.favoriteIds ?? favorites,
    recentEntries: (currentActivity?.recentEntries ?? recent).slice(0, MAX_RECENT_CHANNELS),
    preferences: { ...DEFAULT_PLAYBACK_PREFERENCES, ...preferences },
    permissions: { ...DEFAULT_NETWORK_PERMISSIONS, ...permissions },
    language: language === 'zh-CN' || language === 'en' ? language : 'system',
  };
  return { data, migrated: snapshot !== null, activityVersion };
}

export function loadAppData(): AppStorageData {
  return readAppData().data;
}

export function updateAppData(
  update: (previous: AppStorageData) => Partial<AppStorageData> | null
): AppStorageData | null {
  let previous: ReturnType<typeof readAppData>;
  try {
    previous = readAppData();
  } catch {
    return null;
  }
  const { data, migrated, activityVersion } = previous;
  const patch = update(data);
  if (!patch) return null;
  const next = { ...data, ...patch };
  const activityOnly = migrated && Object.keys(patch).every(
    (key) => key === 'favoriteIds' || key === 'recentEntries'
  );
  try {
    if (activityOnly) {
      const activity: StoredActivity = {
        activityVersion, favoriteIds: next.favoriteIds, recentEntries: next.recentEntries,
      };
      localStorage.setItem(KEYS.activity, JSON.stringify(activity));
      return next;
    }
    // Full updates checkpoint the current activity. A stale sidecar cannot
    // overwrite the favorites and history installed by an import or restore.
    const snapshot: StoredAppData = {
      ...next,
      version: 2,
      activityVersion: globalThis.crypto.getRandomValues(new Uint32Array(4)).join('-'),
    };
    const serialized = JSON.stringify(snapshot);
    localStorage.setItem(KEYS.channels, serialized);
    parsedLibrary = { serialized, data: snapshot };
  } catch {
    return null;
  }

  if (!migrated) {
    for (const key of Object.values(KEYS)) {
      if (key === KEYS.channels || key === KEYS.activity) continue;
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

export function clearAllStoredData(): boolean {
  try {
    const { data, migrated } = readAppData();
    // Keep one complete snapshot until every legacy key and sidecar is gone.
    if (!migrated || localStorage.getItem(KEYS.activity) !== null) {
      if (!updateAppData(() => data)) return false;
    }
    for (const key of Object.values(KEYS)) {
      if (key !== KEYS.channels) localStorage.removeItem(key);
    }
    localStorage.removeItem(KEYS.channels);
    parsedLibrary = undefined;
    return true;
  } catch {
    return false;
  }
}
