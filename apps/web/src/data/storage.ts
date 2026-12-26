import type {
  ChannelRecord,
  LanguagePreference,
  NetworkPermissions,
  PlaybackHistoryEvent,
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
  allowPrivateNetworks: false,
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

export function updateRecentPlayback(
  current: readonly RecentEntry[],
  memberIds: readonly string[],
  { phase, channelId, routeId, playedAt }: PlaybackHistoryEvent
): RecentEntry[] | null {
  if (phase === 'stable') {
    // A delayed confirmation must not restore deleted history or replace a newer play.
    const entry = current.find((item) => item.channelId === channelId);
    if (!entry || entry.playedAt !== playedAt || entry.routeId === routeId) return null;
    return current.map((item) => item === entry ? { ...item, routeId } : item);
  }

  const members = new Set(memberIds);
  const previous = current.find((item) => members.has(item.channelId));
  const remaining = current.filter((item) => !members.has(item.channelId));
  return [{ channelId, routeId: previous?.routeId, playedAt }, ...remaining].slice(0, MAX_RECENT_CHANNELS);
}

export function clearAllStoredData(): boolean {
  const removed = new Map<string, string>();
  try {
    // Validate before deleting anything. A full store must not need space for a new snapshot.
    readAppData();
    const keys = Object.values(KEYS).filter((key) => key !== KEYS.channels);
    // Keep the authoritative library until all old keys and activity are gone.
    for (const key of [...keys, KEYS.channels]) {
      const value = localStorage.getItem(key);
      if (value === null) continue;
      localStorage.removeItem(key);
      removed.set(key, value);
    }
    parsedLibrary = undefined;
    return true;
  } catch {
    // Restore exact values on a partial failure without replacing newer writes from another tab.
    for (const [key, value] of removed) {
      try {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
      } catch {
        // The browser may have revoked access. Still try the remaining keys.
      }
    }
    return false;
  }
}
