export type SourceKind = 'url' | 'file';

export type LanguagePreference = 'system' | 'zh-CN' | 'en';
export type ResolvedLocale = 'zh-CN' | 'en';
export type ThemePreference = 'dark' | 'light' | 'system';

export type ActiveTab = 'channels' | 'favorites' | 'recent' | 'settings';

export interface PlaylistSource {
  id: string;
  name: string;
  kind: SourceKind;
  url?: string;
  fileName?: string;
  enabled: boolean;
  encoding: 'UTF-8' | 'GBK';
  channelCount: number;
  routeCount: number;
  createdAt: number;
  updatedAt: number;
  lastCheckedAt?: number;
  healthSummary?: {
    checked: number;
    reachable: number;
    avgLatencyMs?: number;
  };
}

export interface ChannelRoute {
  id: string;
  sourceId: string;
  url: string;
  label?: string;
  quality?: string;
  logo?: string | null;
  lastProbe?: ProbeResult;
}

export interface ChannelRecord {
  id: string;
  /** Canonical identity key used for merging (tvg-id or exact URL or unique per-entry key). */
  identityKey: string;
  tvgId?: string;
  name: string;
  /** Canonical group name (keeps original text or canonical Chinese category). */
  group: string;
  country?: string;
  language?: string;
  logo?: string | null;
  routes: ChannelRoute[];
}

export interface RecentEntry {
  channelId: string;
  /** Last stable route, which can differ from the most recent attempt. */
  routeId?: string;
  playedAt: number;
}

export interface PlaybackHistoryEvent {
  phase: 'started' | 'stable';
  channelId: string;
  routeId: string;
  playedAt: number;
}

export interface PlaybackPreferences {
  audioOnlyDefault: boolean;
  backgroundPlayback: boolean;
  autoFailover: boolean;
  failoverTimeoutSec: number;
  theme: ThemePreference;
}

export interface NetworkPermissions {
  allowPlaylistNetwork: boolean;
  allowPrivateNetworks: boolean;
  showChannelLogos: boolean;
  allowLanguageLookup: boolean;
}

export interface ProbeResult {
  url: string;
  ok: boolean;
  status?: number;
  latencyMs?: number;
  error?: string;
  checkedAt: number;
}

export interface ParsedRouteInput {
  url: string;
  label?: string;
  quality?: string;
  logo?: string | null;
}

export interface ParsedChannelEntry {
  identityKey: string;
  tvgId?: string;
  name: string;
  group: string;
  country?: string;
  language?: string;
  logo?: string | null;
  routes: ParsedRouteInput[];
}

export interface ParsedPlaylistPreview {
  format: 'm3u' | 'txt';
  encoding: 'UTF-8' | 'GBK';
  byteLength: number;
  rawEntryCount: number;
  channels: ParsedChannelEntry[];
  totalRoutes: number;
  groups: string[];
  skippedInvalidUrls: number;
  skippedMalformedLines: number;
  warnings: string[];
}

export interface BackupPayload {
  schemaVersion: 1;
  exportedAt: number;
  sources: PlaylistSource[];
  channels: ChannelRecord[];
  favoriteIds: string[];
  preferences: PlaybackPreferences;
}
