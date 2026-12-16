import { t } from "../../i18n/core";
import {
  freshResponseMs,
  isConfirmedUnavailable,
  AVAILABILITY_FAILURE_TTL_MS,
} from "../../domain/channelAvailability";
import type { Channel } from "../../domain/types";
import {
  compareChannelSources,
  streamAddressKey,
} from "../../domain/channelSources";

/** “unknown”表示无法归因于流本身的问题，只允许手动重试。 */
export type AttemptFailure = "timeout" | "network" | "media" | "unknown";

/** 换用同一频道的其他地址可能避免的故障。 */
export const isSwitchableFailure = (failure: AttemptFailure) =>
  failure !== "unknown";

/** 起播后的卡顿可触发换线，但保留该线路上次验证成功的优先级。 */
export const shouldPenalizeRoute = (failure: AttemptFailure, played = false) =>
  isSwitchableFailure(failure) && !(failure === "timeout" && played);

/**
 * 保守解析 expo-video 唯一的 `PlayerError.message` 字符串；
 * Android 会在其中包装 ExoPlayer 的错误消息和原因。只识别明确的
 * 传输和媒体容器错误，不保留消息中的任何内容。
 */
export function classifyPlayerError(
  message: string | null | undefined,
): Exclude<AttemptFailure, "timeout"> {
  const text = message ?? "";
  if (
    /Response code: \d{3}|InvalidResponseCode|Unable to connect|HttpDataSource|UnknownHost|SocketTimeout|ConnectException|SSLHandshake|SSLException|Cleartext HTTP traffic|ERROR_CODE_IO_/i.test(
      text,
    )
  )
    return "network";
  if (
    /UnrecognizedInputFormat|ParserException|BehindLiveWindow|ERROR_CODE_PARSING_|Input does not start with the #EXTM3U header|None of the available extractors|Source error/i.test(
      text,
    )
  )
    return "media";
  return "unknown";
}

/** 展示顺序仅取决于节目单，不随测速或播放结果改变。 */
export function displayRoutes(sources: readonly Channel[]): Channel[] {
  return [...sources].sort((left, right) =>
    Number(left.qualityRank != null) - Number(right.qualityRank != null) ||
    compareChannelSources(left, right) ||
    left.id.localeCompare(right.id),
  );
}

/** 直接使用最近验证成功的地址。没有可用记忆时才比较响应速度。 */
export function preferredRoute(
  sources: readonly Channel[],
  now = Date.now(),
): Channel | undefined {
  const failed = (source: Channel) => {
    const at = source.lastPlaybackFailureAt;
    return (
      (isConfirmedUnavailable(source, now) &&
        (source.lastPlayableAt ?? -1) < (source.checkedAt ?? 0)) ||
      (at != null && now >= at && now - at < AVAILABILITY_FAILURE_TTL_MS)
    );
  };
  let remembered: Channel | undefined;
  for (const row of sources) {
    if (row.lastPlayableAt != null &&
        row.lastPlayableAt > (remembered?.lastPlayableAt ?? -1) &&
        !failed(row)) remembered = row;
  }
  if (remembered) return remembered;

  let best: Channel | undefined;
  let bestFailed = true;
  let bestSpeed = Infinity;
  for (const row of sources) {
    const unavailable = failed(row);
    const speed = freshResponseMs(row, now) ?? Infinity;
    if (best && (unavailable !== bestFailed ? unavailable : speed >= bestSpeed))
      continue;
    best = row;
    bestFailed = unavailable;
    bestSpeed = speed;
  }
  return best;
}

/**
 * 当前地址在给定 `sources` 中的位置，从 1 开始；该顺序就是来源列表
 * 的显示顺序，按钮和切换提示也使用它。
 */
export function sourcePosition(
  sources: readonly Channel[],
  current: Pick<Channel, "id">,
): { index: number; total: number } | null {
  const index = sources.findIndex((source) => source.id === current.id);
  return index < 0 ? null : { index: index + 1, total: sources.length };
}

/** 从排名最高的未尝试地址开始，包括排在手动选择之前的线路。 */
export function nextUntriedSource(
  sources: readonly Channel[],
  current: Pick<Channel, "id" | "streamUrl">,
  triedUrls: readonly string[],
): Channel | null {
  const currentKey = streamAddressKey(current.streamUrl);
  if (!sources.some((row) => row.id === current.id || streamAddressKey(row.streamUrl) === currentKey))
    return null;
  const remaining = sources.filter((candidate) => {
    const key = streamAddressKey(candidate.streamUrl);
    return candidate.id !== current.id && key !== currentKey && !triedUrls.includes(key);
  });
  return preferredRoute(remaining) ?? null;
}

/** 对某个频道的地址执行一轮尝试；每轮中每个来源只尝试一次。 */
export interface FailoverRound {
  groupKey: string;
  /** 同一轮里，多个节目来源指向同一地址时只需要尝试一次。 */
  triedUrls: string[];
  /** 如果当前地址是本轮自动切换到的地址，则在此记录。 */
  autoSelected: string | null;
}

export const sourceGroupKey = (channel: Pick<Channel, "id" | "groupKey">) =>
  channel.groupKey ?? channel.id;

export const freshRound = (channel: Channel): FailoverRound => ({
  groupKey: sourceGroupKey(channel),
  triedUrls: [],
  autoSelected: null,
});

export function hasUntriedFallback(
  sources: readonly Channel[],
  current: Pick<Channel, "id" | "groupKey" | "streamUrl">,
  round: FailoverRound | null,
): boolean {
  const triedUrls =
    round && round.groupKey === sourceGroupKey(current)
      ? round.triedUrls
      : [];
  return nextUntriedSource(sources, current, triedUrls) !== null;
}

/** 把 current 的一次失败应用到本轮尝试，返回后续保留的轮次状态及要切换的来源；来源为 null 时保持当前线路，由用户手动重试。 */
export function advanceRound(
  round: FailoverRound | null,
  current: Channel,
  sources: readonly Channel[],
  failure: AttemptFailure,
): { round: FailoverRound; next: Channel | null } {
  const base =
    round && round.groupKey === sourceGroupKey(current)
      ? round
      : freshRound(current);
  // 每次尝试的相同故障只报告一次，重复报告不改变状态。
  const key = streamAddressKey(current.streamUrl);
  if (base.triedUrls.includes(key)) return { round: base, next: null };
  const triedUrls = [...base.triedUrls, key];
  const next = isSwitchableFailure(failure)
    ? nextUntriedSource(sources, current, triedUrls)
    : null;
  return {
    round: { ...base, triedUrls, autoSelected: next ? next.id : null },
    next,
  };
}

/** 自动切换线路并连接时的状态文字，绝不显示地址。 */
export const switchingTitle = (position: { index: number; total: number }) =>
  t("player.connectingRoute", {
    position: position.index,
    total: position.total,
  });
