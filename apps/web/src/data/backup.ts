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
  if (!channel || typeof channel.id !== 'string' || !channel.id.trim() || typeof channel.name !== 'string' || !channel.name.trim()) {
    return null;
  }
  const validRoutes = Array.isArray(channel.routes)
    ? channel.routes
        .filter((r) => r && typeof r.id === 'string' && r.id.trim() && typeof r.sourceId === 'string' && typeof r.url === 'string' && validateExternalHttpUrl(r.url, { allowPrivateNetwork: true }).valid)
        .map((r) => ({
          id: r.id,
          sourceId: r.sourceId,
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
  const { sources, channels, favoriteIds, preferences } = validateBackup({ ...input, schemaVersion: 1 });
  return { schemaVersion: 1, exportedAt: input.nowMs ?? Date.now(), sources, channels, favoriteIds, preferences };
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

  return validateBackup(parsed);
}

function validateBackup(parsed: unknown): RestoreBackupResult {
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
    if (!rawSrc || typeof rawSrc !== 'object') throw new Error('INVALID_SOURCE');
    const s = rawSrc as Record<string, unknown>;
    if (typeof s.id !== 'string' || !s.id.trim() || sourceIdSet.has(s.id) ||
        typeof s.name !== 'string' || !s.name.trim() || (s.kind !== 'url' && s.kind !== 'file') ||
        (s.kind === 'url' && (typeof s.url !== 'string' || !validateExternalHttpUrl(s.url, { allowPrivateNetwork: true }).valid))) {
      throw new Error('INVALID_SOURCE');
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
      channelCount: 0,
      routeCount: 0,
      createdAt: typeof s.createdAt === 'number' ? s.createdAt : Date.now(),
      updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
    });
  }

  const channels: ChannelRecord[] = [];
  const channelIds = new Set<string>();
  const routeIds = new Set<string>();
  const sourcesById = new Map(sources.map((source) => [source.id, source]));
  for (const rawCh of record.channels) {
    const cleaned = sanitizeChannelForBackup(rawCh as ChannelRecord);
    if (!cleaned || channelIds.has(cleaned.id) || cleaned.routes.length !== rawCh.routes.length) {
      throw new Error('INVALID_CHANNEL');
    }
    const owners = new Set<PlaylistSource>();
    for (const route of cleaned.routes) {
      const source = sourcesById.get(route.sourceId);
      if (!source || routeIds.has(route.id)) throw new Error('INVALID_ROUTE');
      owners.add(source);
      source.routeCount++;
      routeIds.add(route.id);
    }
    for (const source of owners) source.channelCount++;
    channelIds.add(cleaned.id);
    channels.push(cleaned);
  }

  const favoriteIds: string[] = [];
  if (record.favoriteIds !== undefined) {
    if (!Array.isArray(record.favoriteIds)) throw new Error('INVALID_FAVORITES');
    for (const id of new Set(record.favoriteIds)) {
      if (typeof id !== 'string' || !channelIds.has(id)) throw new Error('INVALID_FAVORITE');
      favoriteIds.push(id);
    }
  }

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
