import { t } from "../i18n/core";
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
      (quality) => quality.label === tag || t(quality.label) === tag,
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

function txtGroupPart(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function txtChannelGroupKey(
  sourceId: string,
  channel: Pick<ParsedChannel, "name" | "groupName">,
): string {
  return `txt:${JSON.stringify([sourceId, txtGroupPart(channel.groupName), txtGroupPart(channel.name)])}`;
}

export function parsedChannelGroupKey(
  sourceId: string,
  channel: Pick<
    ParsedChannel,
    "fromTxt" | "identityKey" | "tvgId" | "name" | "groupName"
  >,
): string {
  return channel.fromTxt &&
    !channel.tvgId &&
    channel.identityKey.startsWith("url:")
    ? txtChannelGroupKey(sourceId, channel)
    : channelGroupKey(sourceId, channel.identityKey, channel.tvgId);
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

export function qualityName(
  channel: Pick<Channel | ParsedChannel, "qualityLabel">,
): string {
  return t(channel.qualityLabel ?? "未知清晰度");
}

/**
 * 每个流地址只保留一行。两个来源可能给出相同地址，播放任意一个
 * 都是同一条流，因此播放器只显示一次。保留原顺序；当 keepId 指定
 * 当前播放行时，同地址保留该行。
 */
export function uniqueStreams<T extends Pick<Channel, "id" | "streamUrl">>(
  sources: T[],
  keepId?: string,
): T[] {
  const kept = sources.find((source) => source.id === keepId);
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const source of sources) {
    if (seen.has(source.streamUrl)) continue;
    seen.add(source.streamUrl);
    unique.push(kept && kept.streamUrl === source.streamUrl ? kept : source);
  }
  return unique;
}
