import type {
  BackupPayload,
  ChannelRecord,
  LanguagePreference,
  NetworkPermissions,
  PlaybackPreferences,
  PlaylistSource,
} from '../types';
import { sanitizeOptionalLogoUrl, validateExternalHttpUrl } from '../domain/urlValidation';
import {
  DEFAULT_NETWORK_PERMISSIONS,
  DEFAULT_PLAYBACK_PREFERENCES,
} from './storage';

function sanitizeChannelForBackup(channel: ChannelRecord): ChannelRecord | null {
  if (!channel || typeof channel.id !== 'string' || typeof channel.name !== 'string') {
    return null;
  }
  const validRoutes = Array.isArray(channel.routes)
    ? channel.routes
        .filter((r) => r && typeof r.url === 'string' && validateExternalHttpUrl(r.url).valid)
        .map((r) => ({
          id: String(r.id),
          sourceId: String(r.sourceId),
          url: r.url.trim(),
          label: typeof r.label === 'string' ? r.label : undefined,
          quality: typeof r.quality === 'string' ? r.quality : undefined,
          // Sanitize optional logo URL to null if invalid, keeping channel & route intact
          logo: sanitizeOptionalLogoUrl(r.logo),
        }))
    : [];

  if (validRoutes.length === 0) return null;

  return {
    id: channel.id,
    identityKey: typeof channel.identityKey === 'string' ? channel.identityKey : channel.id,
    tvgId: typeof channel.tvgId === 'string' && channel.tvgId.trim() ? channel.tvgId.trim() : undefined,
    name: channel.name,
    group: typeof channel.group === 'string' && channel.group.trim() ? channel.group : '未分组',
    country: typeof channel.country === 'string' ? channel.country : undefined,
    language: typeof channel.language === 'string' ? channel.language : undefined,
    logo: sanitizeOptionalLogoUrl(channel.logo),
    routes: validRoutes,
  };
}

/**
 * Exports a JSON backup containing sources, channels, favorites, and playback preferences.
 * Explicitly EXCLUDES recent history, network/logo permissions, and UI language preference.
 * Invalid optional logo URLs are sanitized to null while keeping channels and favorites.
 */
export function createBackupPayload(input: {
  sources: PlaylistSource[];
  channels: ChannelRecord[];
  favoriteIds: string[];
  preferences: PlaybackPreferences;
  nowMs?: number;
}): BackupPayload {
  const sanitizedChannels = input.channels
    .map(sanitizeChannelForBackup)
    .filter((c): c is ChannelRecord => c !== null);

  const validChannelIdSet = new Set(sanitizedChannels.map((c) => c.id));
  const sanitizedFavorites = input.favoriteIds.filter((id) => validChannelIdSet.has(id));

  const sanitizedSources: PlaylistSource[] = input.sources.map((src) => ({
    ...src,
    healthSummary: undefined,
    lastCheckedAt: undefined,
  }));

  return {
    schemaVersion: 1,
    exportedAt: input.nowMs ?? Date.now(),
    sources: sanitizedSources,
    channels: sanitizedChannels,
    favoriteIds: sanitizedFavorites,
    preferences: {
      ...DEFAULT_PLAYBACK_PREFERENCES,
      ...input.preferences,
    },
  };
}

export interface RestoreBackupResult {
  sources: PlaylistSource[];
  channels: ChannelRecord[];
  favoriteIds: string[];
  preferences: PlaybackPreferences;
  /** Reset to defaults on restore per privacy specification */
  permissions: NetworkPermissions;
  /** Reset to follow system on restore per i18n specification */
  language: LanguagePreference;
}

export function parseAndValidateBackupJson(jsonText: string): RestoreBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('INVALID_JSON');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('INVALID_SCHEMA');
  }

  const record = parsed as Record<string, unknown>;
  if (record.schemaVersion !== 1) {
    throw new Error('UNSUPPORTED_VERSION');
  }

  if (!Array.isArray(record.sources) || !Array.isArray(record.channels)) {
    throw new Error('INVALID_SCHEMA');
  }

  const sources: PlaylistSource[] = [];
  const sourceIdSet = new Set<string>();
  for (const rawSrc of record.sources) {
    if (!rawSrc || typeof rawSrc !== 'object') continue;
    const s = rawSrc as Record<string, unknown>;
    if (typeof s.id !== 'string' || typeof s.name !== 'string') continue;
    if (s.kind !== 'url' && s.kind !== 'file') continue;
    if (s.kind === 'url' && typeof s.url === 'string' && !validateExternalHttpUrl(s.url).valid) {
      continue;
    }

    sourceIdSet.add(s.id);
    sources.push({
      id: s.id,
      name: s.name,
      kind: s.kind,
      url: typeof s.url === 'string' ? s.url : undefined,
      fileName: typeof s.fileName === 'string' ? s.fileName : undefined,
      enabled: Boolean(s.enabled ?? true),
      encoding: s.encoding === 'GBK' ? 'GBK' : 'UTF-8',
      channelCount: typeof s.channelCount === 'number' ? s.channelCount : 0,
      routeCount: typeof s.routeCount === 'number' ? s.routeCount : 0,
      createdAt: typeof s.createdAt === 'number' ? s.createdAt : Date.now(),
      updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
    });
  }

  const channels: ChannelRecord[] = [];
  for (const rawCh of record.channels) {
    const cleaned = sanitizeChannelForBackup(rawCh as ChannelRecord);
    if (!cleaned) continue;
    const boundRoutes = cleaned.routes.filter((r) => sourceIdSet.has(r.sourceId));
    if (boundRoutes.length === 0) continue;
    channels.push({
      ...cleaned,
      routes: boundRoutes,
    });
  }

  const channelIds = new Set(channels.map((c) => c.id));
  const favoriteIds = Array.isArray(record.favoriteIds)
    ? record.favoriteIds.filter((id): id is string => typeof id === 'string' && channelIds.has(id))
    : [];

  const rawPrefs =
    record.preferences && typeof record.preferences === 'object'
      ? (record.preferences as Partial<PlaybackPreferences>)
      : {};

  const preferences: PlaybackPreferences = {
    audioOnlyDefault: Boolean(rawPrefs.audioOnlyDefault ?? DEFAULT_PLAYBACK_PREFERENCES.audioOnlyDefault),
    backgroundPlayback: Boolean(
      rawPrefs.backgroundPlayback ?? DEFAULT_PLAYBACK_PREFERENCES.backgroundPlayback
    ),
    autoFailover: Boolean(rawPrefs.autoFailover ?? DEFAULT_PLAYBACK_PREFERENCES.autoFailover),
    failoverTimeoutSec:
      typeof rawPrefs.failoverTimeoutSec === 'number' &&
      rawPrefs.failoverTimeoutSec >= 3 &&
      rawPrefs.failoverTimeoutSec <= 30
        ? rawPrefs.failoverTimeoutSec
        : DEFAULT_PLAYBACK_PREFERENCES.failoverTimeoutSec,
    theme:
      rawPrefs.theme === 'dark' || rawPrefs.theme === 'light' || rawPrefs.theme === 'system'
        ? rawPrefs.theme
        : DEFAULT_PLAYBACK_PREFERENCES.theme,
  };

  return {
    sources,
    channels,
    favoriteIds,
    preferences,
    permissions: { ...DEFAULT_NETWORK_PERMISSIONS },
    language: 'system',
  };
}
