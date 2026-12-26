import type {
  ChannelRecord,
  ChannelRoute,
  ParsedChannelEntry,
  ParsedPlaylistPreview,
  PlaylistSource,
} from '../types';
import { groupBySharedKeys } from './channelGroups';
import { sanitizeOptionalLogoUrl, validateExternalHttpUrl } from './urlValidation';
import {
  inferLanguageAndCountryFromTvgId,
  inferQualityFromText,
  normalizeCategoryGroup,
} from './channelMetadata';

export { inferLanguageAndCountryFromTvgId, normalizeCategoryGroup } from './channelMetadata';

export const MAX_PLAYLIST_BYTES = 8 * 1024 * 1024; // 8 MiB
export const MAX_PLAYLIST_ENTRIES = 20_000;

export type PlaylistParseErrorCode =
  | 'EMPTY_CONTENT'
  | 'TOO_LARGE'
  | 'TOO_MANY_ENTRIES'
  | 'HLS_MEDIA_PLAYLIST'
  | 'NO_VALID_CHANNELS';

export class PlaylistParseError extends Error {
  readonly code: PlaylistParseErrorCode;

  constructor(code: PlaylistParseErrorCode, message: string) {
    super(message);
    this.name = 'PlaylistParseError';
    this.code = code;
  }
}

interface RawPlaylistItem {
  tvgId?: string;
  name: string;
  group: string;
  country?: string;
  language?: string;
  quality?: string;
  logo?: string | null;
  routeLabel?: string;
  url: string;
}

interface PendingExtinfMetadata {
  tvgId?: string;
  name: string;
  group: string;
  country?: string;
  language?: string;
  quality?: string;
  logo?: string | null;
  routeLabel?: string;
}

interface FormatParseOutcome {
  items: RawPlaylistItem[];
  rawEntryCount: number;
  skippedInvalidUrls: number;
  skippedMalformedLines: number;
}

/**
 * Decodes raw playlist bytes supporting UTF-8 (with optional BOM) and GBK fallback.
 */
export function decodePlaylistBytes(bytes: Uint8Array): {
  text: string;
  encoding: 'UTF-8' | 'GBK';
} {
  if (bytes.byteLength > MAX_PLAYLIST_BYTES) {
    throw new PlaylistParseError('TOO_LARGE', '单份节目单不能超过 8 MiB。');
  }

  const hasUtf8Bom =
    bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const payloadBytes = hasUtf8Bom ? bytes.subarray(3) : bytes;

  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(payloadBytes);
    return { text: utf8Text, encoding: 'UTF-8' };
  } catch {
    try {
      const gbkText = new TextDecoder('gbk').decode(payloadBytes);
      return { text: gbkText, encoding: 'GBK' };
    } catch {
      const fallbackText = new TextDecoder('utf-8', { fatal: false }).decode(payloadBytes);
      return { text: fallbackText, encoding: 'UTF-8' };
    }
  }
}

/**
 * Detects whether a playlist payload is a single-channel HLS media or variant manifest
 * rather than an IPTV channel list.
 */
export function isSingleChannelHlsManifest(playlistText: string): boolean {
  const nonEmptyLines = playlistText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (nonEmptyLines.length === 0) return false;

  const hasHlsDirective = nonEmptyLines.some(
    (line) =>
      line.startsWith('#EXT-X-TARGETDURATION') ||
      line.startsWith('#EXT-X-MEDIA-SEQUENCE') ||
      line.startsWith('#EXT-X-STREAM-INF') ||
      line.startsWith('#EXT-X-PLAYLIST-TYPE') ||
      line.startsWith('#EXT-X-ENDLIST') ||
      line.startsWith('#EXT-X-INDEPENDENT-SEGMENTS')
  );

  if (!hasHlsDirective) return false;

  const hasIptvChannelDirective = nonEmptyLines.some((line) =>
    /^#EXTINF:\s*(?:-1|0)\b/i.test(line)
  );
  return !hasIptvChannelDirective;
}

function parseExtinfHeader(headerContent: string): {
  attributes: Record<string, string>;
  channelTitle: string;
} {
  let quote = '';
  let separator = -1;

  for (let index = 0; index < headerContent.length; index += 1) {
    const char = headerContent[index];
    if (quote && char === '\\') {
      index++;
    } else if (char === '"' || char === "'") {
      if (!quote) quote = char;
      else if (quote === char) quote = '';
    } else if (char === ',' && !quote) {
      separator = index;
      break;
    }
  }

  const attributeSection =
    separator >= 0
      ? headerContent.slice(0, separator)
      : headerContent;
  const channelTitle =
    separator >= 0
      ? headerContent.slice(separator + 1).trim()
      : '';

  const attributes: Record<string, string> = {};
  const attributePattern =
    /([\w-]+)\s*=\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s]+))/g;
  let match: RegExpExecArray | null;

  while ((match = attributePattern.exec(attributeSection)) !== null) {
    attributes[match[1].toLowerCase()] = (match[2] ?? match[3] ?? match[4] ?? '')
      .replace(/\\(["'\\])/g, '$1')
      .trim();
  }

  return { attributes, channelTitle };
}

const IPTV_ORG_ID_PATTERN =
  /^([A-Za-z0-9][A-Za-z0-9-]*\.[a-z]{2})(?:@([A-Za-z0-9-]+))?$/;
const ALTERNATIVE_ROUTE_SEPARATOR = /#,?(?=[a-z][a-z0-9+.-]*:\/\/)/i;
const UPDATE_TIMESTAMP_PATTERN =
  /^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{8})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?(?:\s*[（(]北京时间[）)])?$/u;
const PLACEHOLDER_CHANNEL_NAME =
  /^(?:未命名频道(?:\s+\d+)?|未命名|unnamed channel|untitled|unknown)?$/iu;

function isDeclaredQualityToken(rawToken?: string): boolean {
  const normalized = (rawToken ?? '').trim().toUpperCase();
  if (!normalized) return false;
  if (
    normalized === 'LOW' ||
    normalized === 'SD' ||
    normalized === 'HD' ||
    normalized === 'FHD' ||
    normalized === 'UHD' ||
    normalized === '4K' ||
    normalized === '8K'
  ) {
    return true;
  }
  const heightMatch = /^(\d{3,4})P$/.exec(normalized);
  if (!heightMatch) return false;
  const height = Number(heightMatch[1]);
  return height >= 144 && height <= 4320;
}

/**
 * Returns a canonical lowercase iptv-org identifier (stripping declared `@quality` suffixes
 * while keeping regional/feed `@` suffixes), or undefined for custom/unverified tvg-ids.
 */
export function canonicalIptvOrgTvgId(tvgId?: string): string | undefined {
  const trimmed = tvgId?.trim();
  if (!trimmed) return undefined;
  const match = IPTV_ORG_ID_PATTERN.exec(trimmed);
  if (!match) return undefined;
  const baseId = match[2] && isDeclaredQualityToken(match[2]) ? match[1] : trimmed;
  return baseId.toLowerCase();
}

function splitPlaylistRoutes(rawValue: string): string[] {
  return rawValue.split(ALTERNATIVE_ROUTE_SEPARATOR).map((route) => {
    const trimmed = route.trim().replace(/^,\s*(?=[a-z][a-z0-9+.-]*:\/\/)/i, '');
    return trimmed.endsWith('#') && trimmed.indexOf('#') === trimmed.length - 1
      ? trimmed.slice(0, -1)
      : trimmed;
  });
}

function isPlaylistUpdateTimestamp(group: string, name: string): boolean {
  return group === '更新时间' && UPDATE_TIMESTAMP_PATTERN.test(name.trim());
}

function normalizeIdentityPart(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

function sortedIdentityTokens(raw?: string): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(/[;；]/u)
        .map(normalizeIdentityPart)
        .filter(Boolean)
    )
  ).sort();
}

function localStationGroupKey(
  item: Pick<RawPlaylistItem, 'name' | 'group' | 'tvgId' | 'country' | 'language'>,
  format: 'm3u' | 'txt'
): string | undefined {
  const normalizedName = normalizeIdentityPart(item.name);
  if (PLACEHOLDER_CHANNEL_NAME.test(normalizedName)) return undefined;

  if (format === 'txt') {
    return `txt:${JSON.stringify([normalizeIdentityPart(item.group), normalizedName])}`;
  }

  if (canonicalIptvOrgTvgId(item.tvgId)) return undefined;
  if (item.tvgId?.includes('@')) {
    const suffix = item.tvgId.slice(item.tvgId.lastIndexOf('@') + 1);
    if (suffix && !isDeclaredQualityToken(suffix)) return undefined;
  }

  return `m3u:${JSON.stringify([
    sortedIdentityTokens(item.group).join(';'),
    normalizedName,
    sortedIdentityTokens(item.country),
    sortedIdentityTokens(item.language),
  ])}`;
}

/**
 * Splits a TXT stream entry into URL and optional `$线路名` label.
 * Addresses containing `?` or `#` are preserved completely so authentication tokens are never truncated.
 */
export function splitTxtUrlAndLabel(rawUrlField: string): {
  url: string;
  label?: string;
} {
  const trimmedField = rawUrlField.trim();
  if (!trimmedField) return { url: '' };

  if (trimmedField.includes('?') || trimmedField.includes('#')) {
    return { url: trimmedField };
  }

  const labelSeparatorIndex = trimmedField.indexOf('$');
  if (labelSeparatorIndex > 0) {
    const streamUrl = trimmedField.slice(0, labelSeparatorIndex).trim();
    const routeLabel = trimmedField.slice(labelSeparatorIndex + 1).trim();
    return {
      url: streamUrl,
      label: routeLabel || undefined,
    };
  }

  return { url: trimmedField };
}

function assertEntryCountWithinLimit(entryCount: number): void {
  if (entryCount > MAX_PLAYLIST_ENTRIES) {
    throw new PlaylistParseError(
      'TOO_MANY_ENTRIES',
      `单份节目单条目数超过上限（最多 ${MAX_PLAYLIST_ENTRIES.toLocaleString()} 条）。`
    );
  }
}

function parseM3uLines(
  lines: string[],
  baseUrl?: string,
  allowPrivateNetwork = false
): FormatParseOutcome {
  const items: RawPlaylistItem[] = [];
  let pendingMeta: PendingExtinfMetadata | 'timestamp' | null = null;
  let activeExtGroup: string | undefined;
  let rawEntryCount = 0;
  let skippedInvalidUrls = 0;

  for (const rawLine of lines) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine || trimmedLine.startsWith('#EXTM3U')) continue;

    if (trimmedLine.startsWith('#EXTGRP:')) {
      activeExtGroup = trimmedLine.slice('#EXTGRP:'.length).trim();
      if (pendingMeta && pendingMeta !== 'timestamp' && activeExtGroup) {
        pendingMeta.group = normalizeCategoryGroup(activeExtGroup);
      }
      continue;
    }

    if (trimmedLine.startsWith('#EXTINF:')) {
      const { attributes, channelTitle } = parseExtinfHeader(
        trimmedLine.slice('#EXTINF:'.length)
      );
      const resolvedName = channelTitle || attributes['tvg-name'] || '';
      const resolvedGroup = normalizeCategoryGroup(
        attributes['group-title'] || activeExtGroup
      );
      if (isPlaylistUpdateTimestamp(resolvedGroup, resolvedName)) {
        pendingMeta = 'timestamp';
        continue;
      }
      pendingMeta = {
        tvgId: attributes['tvg-id'] || attributes['channel-id'] || undefined,
        name: resolvedName,
        group: resolvedGroup,
        country: attributes['tvg-country']?.toUpperCase() || undefined,
        language: attributes['tvg-language']?.toLowerCase() || undefined,
        quality:
          attributes['tvg-quality'] ||
          attributes['quality'] ||
          inferQualityFromText(channelTitle),
        logo: sanitizeOptionalLogoUrl(attributes['tvg-logo']),
        routeLabel: attributes['tvg-route'] || undefined,
      };
      continue;
    }

    if (trimmedLine.startsWith('#')) continue;

    if (pendingMeta === 'timestamp') {
      pendingMeta = null;
      continue;
    }

    for (const candidateUrl of splitPlaylistRoutes(trimmedLine)) {
      rawEntryCount += 1;
      assertEntryCountWithinLimit(rawEntryCount);

      let validation = validateExternalHttpUrl(candidateUrl, { allowPrivateNetwork });
      if (baseUrl && validation.reason === 'invalid_syntax' && !/^[a-z][a-z0-9+.-]*:/i.test(candidateUrl)) {
        try {
          validation = validateExternalHttpUrl(new URL(candidateUrl, baseUrl).href, {
            allowPrivateNetwork,
          });
        } catch {
          skippedInvalidUrls += 1;
          continue;
        }
      }
      if (!validation.valid || !validation.normalizedUrl) {
        skippedInvalidUrls += 1;
        continue;
      }

      items.push({
        tvgId: pendingMeta?.tvgId,
        name: pendingMeta?.name?.trim() || `未命名频道 ${items.length + 1}`,
        group: pendingMeta?.group ?? normalizeCategoryGroup(activeExtGroup),
        country: pendingMeta?.country,
        language: pendingMeta?.language,
        quality: pendingMeta?.quality,
        logo: pendingMeta?.logo ?? null,
        routeLabel: pendingMeta?.routeLabel,
        url: validation.normalizedUrl,
      });
    }
    pendingMeta = null;
  }

  return {
    items,
    rawEntryCount,
    skippedInvalidUrls,
    skippedMalformedLines: 0,
  };
}

function parseTxtLines(
  lines: string[],
  allowPrivateNetwork = false
): FormatParseOutcome {
  const items: RawPlaylistItem[] = [];
  let activeGroup = '未分组';
  let rawEntryCount = 0;
  let skippedInvalidUrls = 0;
  let skippedMalformedLines = 0;

  for (const rawLine of lines) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine || trimmedLine.startsWith('#') || trimmedLine.startsWith('//')) {
      continue;
    }

    if (
      /^更新时间\s*[:：]/u.test(trimmedLine) &&
      UPDATE_TIMESTAMP_PATTERN.test(trimmedLine.replace(/^更新时间\s*[:：]\s*/u, ''))
    ) {
      continue;
    }

    const commaIndex = trimmedLine.indexOf(',');
    if (commaIndex <= 0) {
      skippedMalformedLines += 1;
      continue;
    }

    const channelTitle = trimmedLine.slice(0, commaIndex).trim();
    const rightSide = trimmedLine.slice(commaIndex + 1).trim();

    if (rightSide.toLowerCase() === '#genre#') {
      activeGroup = normalizeCategoryGroup(channelTitle);
      continue;
    }

    if (!channelTitle || !rightSide) {
      skippedMalformedLines += 1;
      continue;
    }

    if (isPlaylistUpdateTimestamp(activeGroup, channelTitle)) {
      continue;
    }

    for (const routePart of splitPlaylistRoutes(rightSide)) {
      rawEntryCount += 1;
      assertEntryCountWithinLimit(rawEntryCount);

      const { url, label } = splitTxtUrlAndLabel(routePart);
      const validation = validateExternalHttpUrl(url, { allowPrivateNetwork });
      if (!validation.valid || !validation.normalizedUrl) {
        skippedInvalidUrls += 1;
        continue;
      }

      items.push({
        name: channelTitle,
        group: activeGroup,
        quality: inferQualityFromText(`${channelTitle} ${label ?? ''}`),
        routeLabel: label,
        url: validation.normalizedUrl,
      });
    }
  }

  return {
    items,
    rawEntryCount,
    skippedInvalidUrls,
    skippedMalformedLines,
  };
}

/**
 * Merges parsed items into channels by verified iptv-org `tvg-id`, same-source station identity
 * (matching group, name, and declared facets), or identical stream URL.
 */
function mergeRawItemsIntoChannels(
  items: RawPlaylistItem[],
  format: 'm3u' | 'txt',
  autoCompleteLanguage: boolean
): ParsedChannelEntry[] {
  const groups = groupBySharedKeys(items, (item) => {
    const canonicalId = canonicalIptvOrgTvgId(item.tvgId);
    const stationKey = canonicalId ? `tvg:${canonicalId}` : localStationGroupKey(item, format);
    return stationKey ? [stationKey, `url:${item.url}`] : [`url:${item.url}`];
  });

  return groups.map((group) => {
    const first = group[0];
    const station = group.find((item) => canonicalIptvOrgTvgId(item.tvgId));
    const canonicalId = canonicalIptvOrgTvgId(station?.tvgId);
    const channel: ParsedChannelEntry = {
      identityKey: canonicalId
        ? `tvg:${canonicalId}`
        : localStationGroupKey(first, format) ?? `url:${first.url}`,
      tvgId: (station?.tvgId ?? first.tvgId)?.trim() || undefined,
      name: first.name,
      group: first.group,
      logo: null,
      routes: [],
    };
    const routes = new Map<string, ParsedChannelEntry['routes'][number]>();

    for (const item of group) {
      const inferred = autoCompleteLanguage
        ? inferLanguageAndCountryFromTvgId(item.tvgId, item.name)
        : {};
      channel.country ||= item.country || inferred.country;
      channel.language ||= item.language || inferred.language;
      channel.logo ||= item.logo ?? null;
      if (channel.group === '未分组') channel.group = item.group;

      const route = routes.get(item.url);
      if (route) {
        route.label ||= item.routeLabel;
        route.quality ||= item.quality;
      } else {
        routes.set(item.url, {
          url: item.url,
          label: item.routeLabel,
          quality: item.quality,
          logo: item.logo ?? null,
        });
      }
    }

    channel.routes = Array.from(routes.values());
    return channel;
  });
}

export function parsePlaylistText(
  rawText: string,
  options?: {
    encoding?: 'UTF-8' | 'GBK';
    byteLength?: number;
    autoCompleteLanguage?: boolean;
    baseUrl?: string;
    allowPrivateNetwork?: boolean;
  }
): ParsedPlaylistPreview {
  const encoding = options?.encoding ?? 'UTF-8';
  const byteLength = options?.byteLength ?? new TextEncoder().encode(rawText).byteLength;
  const autoCompleteLanguage = options?.autoCompleteLanguage ?? false;
  const allowPrivateNetwork = options?.allowPrivateNetwork ?? false;

  if (byteLength > MAX_PLAYLIST_BYTES) {
    throw new PlaylistParseError('TOO_LARGE', '单份节目单不能超过 8 MiB。');
  }

  const trimmedPayload = rawText.trim();
  if (!trimmedPayload) {
    throw new PlaylistParseError('EMPTY_CONTENT', '节目单内容为空。');
  }

  if (isSingleChannelHlsManifest(trimmedPayload)) {
    throw new PlaylistParseError(
      'HLS_MEDIA_PLAYLIST',
      '这是单个频道的播放地址，请改用节目单'
    );
  }

  const lines = trimmedPayload.split(/\r?\n/);
  const isM3uFormat = lines.some((line) => {
    const trimmed = line.trim();
    return trimmed.startsWith('#EXTM3U') || trimmed.startsWith('#EXTINF');
  });

  const baseUrl = options?.baseUrl &&
    validateExternalHttpUrl(options.baseUrl, { allowPrivateNetwork }).normalizedUrl;
  const outcome = isM3uFormat
    ? parseM3uLines(lines, baseUrl, allowPrivateNetwork)
    : parseTxtLines(lines, allowPrivateNetwork);

  if (outcome.items.length === 0) {
    throw new PlaylistParseError(
      'NO_VALID_CHANNELS',
      '没找到有效的 HTTP/HTTPS 频道，请检查格式和地址'
    );
  }

  const format: 'm3u' | 'txt' = isM3uFormat ? 'm3u' : 'txt';
  const mergedChannels = mergeRawItemsIntoChannels(
    outcome.items,
    format,
    autoCompleteLanguage
  );
  const distinctGroups = new Set<string>();
  let totalRoutes = 0;

  for (const channel of mergedChannels) {
    distinctGroups.add(channel.group);
    totalRoutes += channel.routes.length;
  }

  const warnings: string[] = [];
  if (outcome.skippedInvalidUrls > 0) {
    warnings.push(`已跳过 ${outcome.skippedInvalidUrls} 个无效或受限地址`);
  }
  if (outcome.skippedMalformedLines > 0) {
    warnings.push(`已忽略 ${outcome.skippedMalformedLines} 行无法识别的内容`);
  }

  return {
    format: isM3uFormat ? 'm3u' : 'txt',
    encoding,
    byteLength,
    rawEntryCount: outcome.rawEntryCount,
    channels: mergedChannels,
    totalRoutes,
    groups: Array.from(distinctGroups),
    skippedInvalidUrls: outcome.skippedInvalidUrls,
    skippedMalformedLines: outcome.skippedMalformedLines,
    warnings,
  };
}

function newRecordId(kind: 'channel' | 'route'): string {
  const random = crypto.getRandomValues(new Uint32Array(4));
  return `${kind}:${Array.from(random, (word) => word.toString(16).padStart(8, '0')).join('')}`;
}

function indexPreviousChannels(
  previous: readonly ChannelRecord[],
  format: ParsedPlaylistPreview['format']
) {
  const index = new Map<string, ChannelRecord[]>();
  for (const channel of previous) {
    const canonicalId = canonicalIptvOrgTvgId(channel.tvgId);
    const station = canonicalId ? `tvg:${canonicalId}` : localStationGroupKey(channel, format);
    const keys = new Set([channel.identityKey, ...channel.routes.map((route) => `url:${route.url}`)]);
    if (station) keys.add(station);
    for (const key of keys) {
      const candidates = index.get(key);
      if (candidates) candidates.push(channel);
      else index.set(key, [channel]);
    }
  }
  return index;
}

/** Reuse stored IDs on refresh, including IDs made by older versions. */
export function buildChannelsForSource(
  sourceId: string,
  preview: ParsedPlaylistPreview,
  previous: readonly ChannelRecord[] = []
): ChannelRecord[] {
  const index = indexPreviousChannels(previous, preview.format);
  const matches = new Map<ParsedChannelEntry, ChannelRecord>();
  const claimed = new Set<string>();

  function matchEntries(keysFor: (entry: ParsedChannelEntry) => string[]) {
    const proposals = new Map<ChannelRecord, ParsedChannelEntry[]>();
    for (const entry of preview.channels) {
      if (matches.has(entry)) continue;
      const currentId = canonicalIptvOrgTvgId(entry.tvgId);
      const candidates = new Set<ChannelRecord>();
      for (const key of keysFor(entry)) {
        for (const old of index.get(key) ?? []) {
          if (claimed.has(old.id)) continue;
          const previousId = canonicalIptvOrgTvgId(old.tvgId);
          if (!currentId || !previousId || currentId === previousId) candidates.add(old);
        }
      }
      if (candidates.size !== 1) continue;
      const [match] = candidates;
      const entries = proposals.get(match);
      if (entries) entries.push(entry);
      else proposals.set(match, [entry]);
    }
    for (const [old, entries] of proposals) {
      if (entries.length !== 1) continue;
      matches.set(entries[0], old);
      claimed.add(old.id);
    }
  }

  matchEntries((entry) => entry.identityKey.startsWith('tvg:') ? [entry.identityKey] : []);
  matchEntries((entry) => entry.routes.map((route) => `url:${route.url}`));
  matchEntries((entry) => [entry.identityKey]);

  return preview.channels.map((entry) => {
    const old = matches.get(entry);
    const oldRoutes = new Map(old?.routes
      .filter((route) => route.sourceId === sourceId)
      .map((route) => [route.url, route]));

    return {
      id: old?.id ?? newRecordId('channel'),
      identityKey: entry.identityKey,
      tvgId: entry.tvgId,
      name: entry.name,
      group: entry.group,
      country: entry.country,
      language: entry.language,
      logo: sanitizeOptionalLogoUrl(entry.logo),
      routes: entry.routes.map((route) => ({
        id: oldRoutes.get(route.url)?.id ?? newRecordId('route'),
        sourceId,
        url: route.url,
        label: route.label,
        quality: route.quality,
        logo: sanitizeOptionalLogoUrl(route.logo),
      })),
    };
  });
}

export interface CatalogChannel extends ChannelRecord {
  memberIds: string[];
}

/** Group every known route so disabling a source cannot change a channel's identity. */
export function indexChannels(
  sources: readonly PlaylistSource[],
  allChannels: readonly ChannelRecord[]
) {
  const sourceById = new Map(sources.map((source, order) => [source.id, { enabled: source.enabled, order }]));
  const rows = allChannels.filter((channel) => channel.routes.some((route) => sourceById.has(route.sourceId)));
  const groups = groupBySharedKeys(rows, function* (row) {
    const canonicalId = canonicalIptvOrgTvgId(row.tvgId);
    if (canonicalId) yield `tvg:${canonicalId}`;
    for (const route of row.routes) {
      if (sourceById.has(route.sourceId)) yield `url:${route.url}`;
    }
  });

  const channels: CatalogChannel[] = [];
  const groupIds = new Map<string, string>();
  const membersByGroup = new Map<string, string[]>();
  const visibleByMember = new Map<string, CatalogChannel>();

  for (const group of groups) {
    let representative = group[0];
    let bestSourceOrder = Infinity;
    const routes = new Map<string, ChannelRoute>();
    let visible: ChannelRecord | undefined;
    for (const member of group) {
      for (const route of member.routes) {
        const source = sourceById.get(route.sourceId);
        if (!source) continue;
        if (
          source.order < bestSourceOrder ||
          (source.order === bestSourceOrder && member.id < representative.id)
        ) {
          representative = member;
          bestSourceOrder = source.order;
        }
        if (!source.enabled) continue;
        visible ??= { ...member };
        visible.logo ||= member.logo;
        visible.country ||= member.country;
        visible.language ||= member.language;
        if (visible.group === '未分组') visible.group = member.group;
        if (!routes.has(route.url)) routes.set(route.url, route);
      }
    }
    const memberIds = [
      representative.id,
      ...group.filter((member) => member.id !== representative.id).map((member) => member.id),
    ];
    for (const id of memberIds) groupIds.set(id, representative.id);
    membersByGroup.set(representative.id, memberIds);
    if (!visible) continue;

    const channel = {
      ...visible,
      id: representative.id,
      identityKey: representative.identityKey,
      routes: Array.from(routes.values()),
      memberIds,
    };
    for (const id of memberIds) visibleByMember.set(id, channel);
    channels.push(channel);
  }

  return { channels, groupIds, membersByGroup, visibleByMember };
}

export function mergeEnabledChannels(
  sources: PlaylistSource[],
  allChannels: ChannelRecord[]
): ChannelRecord[] {
  return indexChannels(sources, allChannels).channels;
}
