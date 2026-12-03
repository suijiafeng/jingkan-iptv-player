import type {
  ChannelRecord,
  ParsedChannelEntry,
  ParsedPlaylistPreview,
  PlaylistSource,
} from '../types';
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
  let insideQuotes = false;
  let lastUnquotedCommaIndex = -1;

  for (let index = 0; index < headerContent.length; index += 1) {
    const char = headerContent[index];
    if (char === '"') {
      insideQuotes = !insideQuotes;
    } else if (char === ',' && !insideQuotes) {
      lastUnquotedCommaIndex = index;
    }
  }

  const attributeSection =
    lastUnquotedCommaIndex >= 0
      ? headerContent.slice(0, lastUnquotedCommaIndex)
      : headerContent;
  const channelTitle =
    lastUnquotedCommaIndex >= 0
      ? headerContent.slice(lastUnquotedCommaIndex + 1).trim()
      : '';

  const attributes: Record<string, string> = {};
  const attributePattern = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;

  while ((match = attributePattern.exec(attributeSection)) !== null) {
    attributes[match[1].toLowerCase()] = match[2].trim();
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
  item: RawPlaylistItem,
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

function parseM3uLines(lines: string[], baseUrl?: string): FormatParseOutcome {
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

      let validation = validateExternalHttpUrl(candidateUrl);
      if (baseUrl && validation.reason === 'invalid_syntax' && !/^[a-z][a-z0-9+.-]*:/i.test(candidateUrl)) {
        try {
          validation = validateExternalHttpUrl(new URL(candidateUrl, baseUrl).href);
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

function parseTxtLines(lines: string[]): FormatParseOutcome {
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
      const validation = validateExternalHttpUrl(url);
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
  const mergedChannels: ParsedChannelEntry[] = [];
  const channelByIptvId = new Map<string, ParsedChannelEntry>();
  const channelByStationKey = new Map<string, ParsedChannelEntry>();
  const channelByExactUrl = new Map<string, ParsedChannelEntry>();
  let uniqueEntrySequence = 0;

  for (const item of items) {
    const canonicalIptvId = canonicalIptvOrgTvgId(item.tvgId);
    const stationKey = canonicalIptvId ? undefined : localStationGroupKey(item, format);
    const existingChannel =
      (canonicalIptvId ? channelByIptvId.get(canonicalIptvId) : undefined) ??
      (stationKey ? channelByStationKey.get(stationKey) : undefined) ??
      channelByExactUrl.get(item.url);

    const inferredMetadata = autoCompleteLanguage
      ? inferLanguageAndCountryFromTvgId(item.tvgId, item.name)
      : {};
    const resolvedCountry = item.country || inferredMetadata.country;
    const resolvedLanguage = item.language || inferredMetadata.language;

    if (existingChannel) {
      const matchingRoute = existingChannel.routes.find((route) => route.url === item.url);
      if (!matchingRoute) {
        existingChannel.routes.push({
          url: item.url,
          label: item.routeLabel,
          quality: item.quality,
          logo: item.logo ?? null,
        });
      } else {
        if (!matchingRoute.quality && item.quality) matchingRoute.quality = item.quality;
        if (!matchingRoute.label && item.routeLabel) matchingRoute.label = item.routeLabel;
      }

      if (!existingChannel.logo && item.logo) existingChannel.logo = item.logo;
      if (!existingChannel.country && resolvedCountry) existingChannel.country = resolvedCountry;
      if (!existingChannel.language && resolvedLanguage) {
        existingChannel.language = resolvedLanguage;
      }
      if (existingChannel.group === '未分组' && item.group !== '未分组') {
        existingChannel.group = item.group;
      }
      if (stationKey && !channelByStationKey.has(stationKey)) {
        channelByStationKey.set(stationKey, existingChannel);
      }
      channelByExactUrl.set(item.url, existingChannel);
      continue;
    }

    uniqueEntrySequence += 1;
    const identityKey = canonicalIptvId
      ? `tvg:${canonicalIptvId}`
      : `entry:${uniqueEntrySequence}:${item.url}`;

    const createdChannel: ParsedChannelEntry = {
      identityKey,
      tvgId: item.tvgId?.trim() || undefined,
      name: item.name,
      group: item.group,
      country: resolvedCountry,
      language: resolvedLanguage,
      logo: item.logo ?? null,
      routes: [
        {
          url: item.url,
          label: item.routeLabel,
          quality: item.quality,
          logo: item.logo ?? null,
        },
      ],
    };

    mergedChannels.push(createdChannel);
    if (canonicalIptvId) {
      channelByIptvId.set(canonicalIptvId, createdChannel);
    }
    if (stationKey) {
      channelByStationKey.set(stationKey, createdChannel);
    }
    channelByExactUrl.set(item.url, createdChannel);
  }

  return mergedChannels;
}

export function parsePlaylistText(
  rawText: string,
  options?: {
    encoding?: 'UTF-8' | 'GBK';
    byteLength?: number;
    autoCompleteLanguage?: boolean;
    baseUrl?: string;
  }
): ParsedPlaylistPreview {
  const encoding = options?.encoding ?? 'UTF-8';
  const byteLength = options?.byteLength ?? new TextEncoder().encode(rawText).byteLength;
  const autoCompleteLanguage = options?.autoCompleteLanguage ?? false;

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
      '检测到单个频道的 HLS 播放清单，不能直接作为频道列表导入。'
    );
  }

  const lines = trimmedPayload.split(/\r?\n/);
  const isM3uFormat = lines.some((line) => {
    const trimmed = line.trim();
    return trimmed.startsWith('#EXTM3U') || trimmed.startsWith('#EXTINF');
  });

  const baseUrl = options?.baseUrl && validateExternalHttpUrl(options.baseUrl).normalizedUrl;
  const outcome = isM3uFormat ? parseM3uLines(lines, baseUrl) : parseTxtLines(lines);

  if (outcome.items.length === 0) {
    throw new PlaylistParseError(
      'NO_VALID_CHANNELS',
      '未解析到有效的 HTTP/HTTPS 频道条目。请检查格式与地址是否合法。'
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
    warnings.push(`已跳过 ${outcome.skippedInvalidUrls} 条不合法或受限的本机/局域网地址`);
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

/**
 * Converts preview channel entries into persisted ChannelRecord objects bound to a sourceId.
 */
export function buildChannelsForSource(
  sourceId: string,
  preview: ParsedPlaylistPreview
): ChannelRecord[] {
  return preview.channels.map((entry, channelIndex) => {
    const canonicalIptvId = canonicalIptvOrgTvgId(entry.tvgId);
    const channelId = canonicalIptvId
      ? `ch_${sourceId}_${canonicalIptvId.replace(/[^a-z0-9._-]/g, '_')}_${channelIndex}`
      : `ch_${sourceId}_${channelIndex}`;

    return {
      id: channelId,
      identityKey: canonicalIptvId
        ? `tvg:${canonicalIptvId}`
        : `src:${sourceId}:${channelIndex}:${entry.routes[0]?.url ?? ''}`,
      tvgId: entry.tvgId,
      name: entry.name,
      group: entry.group,
      country: entry.country,
      language: entry.language,
      logo: sanitizeOptionalLogoUrl(entry.logo),
      routes: entry.routes.map((route, routeIndex) => ({
        id: `rt_${sourceId}_${channelIndex}_${routeIndex}`,
        sourceId,
        url: route.url,
        label: route.label,
        quality: route.quality,
        logo: sanitizeOptionalLogoUrl(route.logo),
      })),
    };
  });
}

/**
 * Merges channels across all currently enabled sources using reliable `tvgId` or identical URLs.
 */
export function mergeEnabledChannels(
  sources: PlaylistSource[],
  allChannels: ChannelRecord[]
): ChannelRecord[] {
  const enabledSourceIds = new Set(
    sources.filter((source) => source.enabled).map((source) => source.id)
  );
  const mergedChannels: ChannelRecord[] = [];
  const channelByTvgId = new Map<string, ChannelRecord>();
  const channelByUrl = new Map<string, ChannelRecord>();

  for (const channel of allChannels) {
    const enabledRoutes = channel.routes.filter((route) =>
      enabledSourceIds.has(route.sourceId)
    );
    if (enabledRoutes.length === 0) continue;

    const canonicalIptvId = canonicalIptvOrgTvgId(channel.tvgId);
    let existingChannel = canonicalIptvId
      ? channelByTvgId.get(canonicalIptvId)
      : undefined;

    if (!existingChannel) {
      for (const route of enabledRoutes) {
        const matchedChannel = channelByUrl.get(route.url);
        if (matchedChannel) {
          existingChannel = matchedChannel;
          break;
        }
      }
    }

    if (existingChannel) {
      for (const route of enabledRoutes) {
        if (!existingChannel.routes.some((existing) => existing.url === route.url)) {
          existingChannel.routes.push({ ...route });
        }
        channelByUrl.set(route.url, existingChannel);
      }
      if (!existingChannel.logo && channel.logo) existingChannel.logo = channel.logo;
      if (!existingChannel.country && channel.country) {
        existingChannel.country = channel.country;
      }
      if (!existingChannel.language && channel.language) {
        existingChannel.language = channel.language;
      }
      if (existingChannel.group === '未分组' && channel.group !== '未分组') {
        existingChannel.group = channel.group;
      }
      continue;
    }

    const clonedChannel: ChannelRecord = {
      ...channel,
      routes: enabledRoutes.map((route) => ({ ...route })),
    };
    mergedChannels.push(clonedChannel);

    if (canonicalIptvId) {
      channelByTvgId.set(canonicalIptvId, clonedChannel);
    }
    for (const route of clonedChannel.routes) {
      channelByUrl.set(route.url, clonedChannel);
    }
  }

  return mergedChannels;
}
