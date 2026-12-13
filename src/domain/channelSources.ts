import type { MessageKey } from "../i18n/zhHans";
import { t } from "../i18n/core";
import { normalizeRemoteUrl } from "./url";
import { splitPlaylistRoutes } from "./txtPlaylist";
import type { Channel, ParsedChannel } from "./types";

export interface DeclaredQuality {
  label: string;
  /** 近似垂直像素数，仅用于稳定地按清晰度从低到高排序。 */
  rank: number;
}

const QUALITY: Record<string, DeclaredQuality> = {
  LOW: { label: "低清", rank: 360 },
  SD: { label: "标清", rank: 576 },
  HD: { label: "高清", rank: 720 },
  FHD: { label: "1080p", rank: 1080 },
  UHD: { label: "超高清", rank: 2160 },
  "4K": { label: "4K", rank: 2160 },
  "8K": { label: "8K", rank: 4320 },
};

/** 表示清晰度的展示标签，例如“720p”“高清”，并非警告。 */
export function isQualityTag(tag: string): boolean {
  return (
    parseDeclaredQuality(tag) !== null ||
    Object.values(QUALITY).some(
      (quality) => quality.label === tag || qualityLabel(quality.label) === tag,
    )
  );
}

/** 只接受显式元数据，刻意忽略频道名称。 */
export function parseDeclaredQuality(
  value: string | null | undefined,
): DeclaredQuality | null {
  const normalized = (value ?? "").trim().toUpperCase();
  if (!normalized) return null;
  if (QUALITY[normalized]) return QUALITY[normalized];
  const height = /^(\d{3,4})P$/.exec(normalized)?.[1];
  if (!height) return null;
  const rank = Number(height);
  if (rank < 144 || rank > 4320) return null;
  return { label: `${rank}p`, rank };
}

const IPTV_ORG_ID =
  /^([A-Za-z0-9][A-Za-z0-9-]*\.[a-z]{2})(?:@([A-Za-z0-9-]+))?$/;

export function isIptvOrgId(tvgId: string | null | undefined): boolean {
  return !!tvgId && IPTV_ORG_ID.test(tvgId);
}

export function qualityFromIptvOrgId(
  tvgId: string | null | undefined,
): DeclaredQuality | null {
  const match = tvgId ? IPTV_ORG_ID.exec(tvgId) : null;
  return match?.[2] ? parseDeclaredQuality(match[2]) : null;
}

/**
 * 只有身份可靠时，分组键才可跨来源共享：完全相同的 URL 或严格符合
 * iptv-org 格式的 ID。其它 tvg-id 命名空间仍限定在各自来源内。
 */
export function channelGroupKey(
  sourceId: string,
  identityKey: string,
  tvgId: string | null | undefined,
): string {
  const iptv = tvgId ? IPTV_ORG_ID.exec(tvgId) : null;
  if (iptv) {
    const quality = iptv[2] ? parseDeclaredQuality(iptv[2]) : null;
    const stableId = quality ? iptv[1] : tvgId!;
    return `iptv:${stableId.toLowerCase()}`;
  }
  if (identityKey.startsWith("url:")) return identityKey;
  if (tvgId) return `source:${sourceId}:tvg:${tvgId}`;
  return `source:${sourceId}:${identityKey}`;
}

function normalizedGroupPart(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function txtChannelGroupKey(
  sourceId: string,
  channel: Pick<ParsedChannel, "name" | "groupName">,
): string {
  return `txt:${JSON.stringify([sourceId, normalizedGroupPart(channel.groupName), normalizedGroupPart(channel.name)])}`;
}

type NameGroupFields = Pick<
  ParsedChannel,
  "name" | "groupName" | "countries" | "languages"
>;

type ChannelIdentityFields = NameGroupFields &
  Pick<ParsedChannel, "fromTxt" | "identityKey" | "tvgId"> & {
    streamUrl?: string;
  };

function sortedGroupParts(values: readonly string[] = []): string[] {
  return [...new Set(values.map(normalizedGroupPart).filter(Boolean))].sort();
}

/** 输入使用节目单声明的国家/语言。分组和标签集合的顺序不影响频道身份。 */
export function m3uNameGroupKey(
  sourceId: string,
  channel: NameGroupFields,
): string {
  return `m3u:${JSON.stringify([
    sourceId,
    sortedGroupParts(channel.groupName.split(/[;；]/u)).join(";"),
    normalizedGroupPart(channel.name),
    sortedGroupParts(channel.countries),
    sortedGroupParts(channel.languages),
  ])}`;
}

const UNNAMED_CHANNELS = new Set([
  "",
  "未命名频道",
  "未命名",
  "unnamed channel",
  "untitled",
  "unknown",
]);

function canUseM3uNameGroup(row: ChannelIdentityFields): boolean {
  if (
    row.fromTxt ||
    isIptvOrgId(row.tvgId) ||
    UNNAMED_CHANNELS.has(normalizedGroupPart(row.name))
  )
    return false;
  if (row.tvgId?.includes("@")) {
    const suffix = row.tvgId.slice(row.tvgId.lastIndexOf("@") + 1);
    if (suffix && !parseDeclaredQuality(suffix)) return false;
  }
  return (
    row.identityKey.startsWith("url:") ||
    (!!row.tvgId && row.identityKey === `id:${row.tvgId}`)
  );
}

/** 同一来源有不同地址，或此前已合并且此次仍有有效线路，才使用名称键。 */
export function m3uNameGroupKeys(
  sourceId: string,
  rows: readonly ChannelIdentityFields[],
  knownKeys?: ReadonlySet<string>,
): Set<string> {
  const selected = new Set<string>();
  const firstIdentity = new Map<string, string>();
  for (const row of rows) {
    if (!canUseM3uNameGroup(row)) continue;
    const key = m3uNameGroupKey(sourceId, row);
    const routeIdentity = row.streamUrl
      ? `url:${streamAddressKey(row.streamUrl)}`
      : row.identityKey;
    const previous = firstIdentity.get(key);
    if (
      knownKeys?.has(key) ||
      (previous !== undefined && previous !== routeIdentity)
    )
      selected.add(key);
    else if (previous === undefined) firstIdentity.set(key, routeIdentity);
  }
  return selected;
}

export function parsedChannelGroupKey(
  sourceId: string,
  channel: ChannelIdentityFields,
  m3uKeys?: ReadonlySet<string>,
): string {
  if (
    channel.fromTxt &&
    !channel.tvgId &&
    channel.identityKey.startsWith("url:")
  )
    return txtChannelGroupKey(sourceId, channel);
  if (m3uKeys?.size && canUseM3uNameGroup(channel)) {
    const key = m3uNameGroupKey(sourceId, channel);
    if (m3uKeys.has(key)) return key;
  }
  return channelGroupKey(sourceId, channel.identityKey, channel.tvgId);
}

export function compareChannelSources(
  left: Pick<
    Channel | ParsedChannel,
    "qualityRank" | "sortIndex" | "streamUrl"
  >,
  right: Pick<
    Channel | ParsedChannel,
    "qualityRank" | "sortIndex" | "streamUrl"
  >,
): number {
  const leftRank = left.qualityRank ?? Number.POSITIVE_INFINITY;
  const rightRank = right.qualityRank ?? Number.POSITIVE_INFINITY;
  return (
    leftRank - rightRank ||
    left.sortIndex - right.sortIndex ||
    left.streamUrl.localeCompare(right.streamUrl)
  );
}

const qualityKeys = new Map<string, MessageKey>([
  ["低清", "quality.low"],
  ["标清", "quality.sd"],
  ["高清", "quality.hd"],
  ["超高清", "quality.uhd"],
  ["未知清晰度", "quality.unknown"],
]);

export function qualityLabel(label: string | null | undefined): string {
  if (label == null) return t("quality.unknown");
  const key = qualityKeys.get(label);
  return key ? t(key) : label;
}

export function qualityName(
  channel: Pick<Channel | ParsedChannel, "qualityLabel">,
): string {
  return qualityLabel(channel.qualityLabel);
}

/** 文件明确写出的像素尺寸，保留宽高，不推断扫描方式或改变排序权重。 */
export function declaredDimensions(value?: string): string | undefined {
  const match = value?.trim().match(/^(\d{3,5})\s*[x×]\s*(\d{3,5})$/i);
  if (!match || !Number(match[1]) || !Number(match[2])) return undefined;
  return `${match[1]}×${match[2]}`;
}

/** 名称里明确标出的分辨率仅用于线路展示，不改变频道身份、排序或选线。 */
export function routeQuality(
  channel: Pick<ParsedChannel, "qualityLabel" | "name">,
): string | undefined {
  const label = channel.qualityLabel?.trim();
  if (label && label !== "未知清晰度") return qualityLabel(label);
  const token = channel.name.match(
    /(?:^|[\s（(【[])(\d{3,5}\s*[x×]\s*\d{3,5}|\d{3,4}p|[48]k)(?=$|[\s）)】\]])/i,
  )?.[1];
  return declaredDimensions(token) ?? parseDeclaredQuality(token)?.label;
}

/** 旧资料可能留下空片段或把备用地址附加在 "#https://" 后。
 * 比较地址时保留签名参数、非空媒体片段、路径大小写和传输协议。 */
export function streamAddressKey(address: string): string {
  const primary = address.includes("#")
    ? splitPlaylistRoutes(address)[0]
    : address;
  try {
    return normalizeRemoteUrl(primary);
  } catch {
    return primary;
  }
}

/** 在一个频道的线路内去重，沿用原排列；相同地址优先保留当前播放行。 */
export function uniqueStreams<
  T extends Pick<Channel, "streamUrl"> & { id?: string },
>(sources: readonly T[], keepId?: string): T[] {
  const unique = new Map<string, T>();
  for (const source of sources) {
    const key = streamAddressKey(source.streamUrl);
    if (!unique.has(key) || (keepId !== undefined && source.id === keepId))
      unique.set(key, source);
  }
  return [...unique.values()];
}
