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

function parseM3uLines(lines: string[]): FormatParseOutcome {
  const items: RawPlaylistItem[] = [];
  let pendingMeta: PendingExtinfMetadata | null = null;
  let activeExtGroup: string | undefined;
  let rawEntryCount = 0;
  let skippedInvalidUrls = 0;

  for (const rawLine of lines) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine || trimmedLine.startsWith('#EXTM3U')) continue;

    if (trimmedLine.startsWith('#EXTGRP:')) {
      activeExtGroup = trimmedLine.slice('#EXTGRP:'.length).trim();
      if (pendingMeta && activeExtGroup) {
        pendingMeta.group = normalizeCategoryGroup(activeExtGroup);
      }
      continue;
    }

    if (trimmedLine.startsWith('#EXTINF:')) {
      const { attributes, channelTitle } = parseExtinfHeader(
        trimmedLine.slice('#EXTINF:'.length)
      );
      pendingMeta = {
        tvgId: attributes['tvg-id'] || attributes['channel-id'] || undefined,
        name: channelTitle || attributes['tvg-name'] || '',
        group: normalizeCategoryGroup(attributes['group-title'] || activeExtGroup),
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

    rawEntryCount += 1;
    assertEntryCountWithinLimit(rawEntryCount);

    const validation = validateExternalHttpUrl(trimmedLine);
    if (!validation.valid || !validation.normalizedUrl) {
      skippedInvalidUrls += 1;
      pendingMeta = null;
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

    rawEntryCount += 1;
    assertEntryCountWithinLimit(rawEntryCount);

    const { url, label } = splitTxtUrlAndLabel(rightSide);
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

  return {
    items,
    rawEntryCount,
    skippedInvalidUrls,
    skippedMalformedLines,
  };
}

/**
 * Merges parsed items into channels strictly by reliable `tvg-id` or identical stream URL.
 * Never merges two distinct stream URLs solely because their channel names match.
 */
function mergeRawItemsIntoChannels(
  items: RawPlaylistItem[],
  autoCompleteLanguage: boolean
): ParsedChannelEntry[] {
  const mergedChannels: ParsedChannelEntry[] = [];
  const channelByTvgId = new Map<string, ParsedChannelEntry>();
  const channelByExactUrl = new Map<string, ParsedChannelEntry>();
  let uniqueEntrySequence = 0;

  for (const item of items) {
    const normalizedTvgId = item.tvgId?.trim().toLowerCase();
    const existingChannel =
      (normalizedTvgId ? channelByTvgId.get(normalizedTvgId) : undefined) ??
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
      channelByExactUrl.set(item.url, existingChannel);
      continue;
    }

    uniqueEntrySequence += 1;
    const identityKey = normalizedTvgId
      ? `tvg:${normalizedTvgId}`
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
    if (normalizedTvgId) {
      channelByTvgId.set(normalizedTvgId, createdChannel);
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

  const outcome = isM3uFormat ? parseM3uLines(lines) : parseTxtLines(lines);

  if (outcome.items.length === 0) {
    throw new PlaylistParseError(
      'NO_VALID_CHANNELS',
      '未解析到有效的 HTTP/HTTPS 频道条目。请检查格式与地址是否合法。'
    );
  }

  const mergedChannels = mergeRawItemsIntoChannels(outcome.items, autoCompleteLanguage);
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
    const channelId = entry.tvgId
      ? `ch_${sourceId}_${entry.tvgId.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}_${channelIndex}`
      : `ch_${sourceId}_${channelIndex}`;

    return {
      id: channelId,
      identityKey: entry.tvgId
        ? `tvg:${entry.tvgId.toLowerCase()}`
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

    const normalizedTvgId = channel.tvgId?.trim().toLowerCase();
    let existingChannel = normalizedTvgId
      ? channelByTvgId.get(normalizedTvgId)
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

    if (normalizedTvgId) {
      channelByTvgId.set(normalizedTvgId, clonedChannel);
    }
    for (const route of clonedChannel.routes) {
      channelByUrl.set(route.url, clonedChannel);
    }
  }

  return mergedChannels;
}
