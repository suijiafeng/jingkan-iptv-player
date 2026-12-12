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

/** 播放尝试未产生画面就结束的原因。“unknown”表示原生播放器报告了无法归因于流本身的问题，例如解码器、运行时或无法辨识的厂商消息；这类问题只允许手动重试。 */
export type AttemptFailure = "timeout" | "network" | "media" | "unknown";

/** 换用同一频道的其他地址可能避免的故障。 */
export const isSwitchableFailure = (failure: AttemptFailure) =>
  failure !== "unknown";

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

/** 使用同一排序规则起播和切线。相同证据时保留调用方已有的顺序。 */
export function rankedRoutes(
  sources: readonly Channel[],
  now = Date.now(),
): Channel[] {
  const recentlyFailed = (source: Channel) => {
    const at = source.lastPlaybackFailureAt;
    return (
      (isConfirmedUnavailable(source, now) &&
        (source.lastPlayableAt ?? -1) < (source.checkedAt ?? 0)) ||
      (at != null && now >= at && now - at < AVAILABILITY_FAILURE_TTL_MS)
    );
  };
  return [...sources].sort((left, right) => {
    const failed = Number(recentlyFailed(left)) - Number(recentlyFailed(right));
    if (failed) return failed;
    const recentSuccess = (right.lastPlayableAt ?? -1) - (left.lastPlayableAt ?? -1);
    if (recentSuccess) return recentSuccess;
    const leftSpeed = freshResponseMs(left, now);
    const rightSpeed = freshResponseMs(right, now);
    if (leftSpeed !== rightSpeed)
      return (
        (leftSpeed ?? Number.POSITIVE_INFINITY) -
        (rightSpeed ?? Number.POSITIVE_INFINITY)
      );
    return 0;
  });
}

export function orderedSources(sources: readonly Channel[]): Channel[] {
  return rankedRoutes([...sources].sort(compareChannelSources));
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

/**
 * 从 `current` 之后按顺序寻找本轮尚未尝试的地址；到末尾后绕回开头，
 * 使手动选择的起点之后仍能尝试其它来源。
 * 本轮所有来源都已尝试时返回 null。
 */
export function nextUntriedSource(
  sources: readonly Channel[],
  current: Pick<Channel, "id" | "streamUrl">,
  triedUrls: readonly string[],
): Channel | null {
  const ordered = orderedSources(sources);
  const currentKey = streamAddressKey(current.streamUrl);
  let start = ordered.findIndex((source) => source.id === current.id);
  if (start < 0)
    start = ordered.findIndex(
      (source) => streamAddressKey(source.streamUrl) === currentKey,
    );
  if (start < 0 || ordered.length < 2) return null;
  for (let step = 1; step < ordered.length; step += 1) {
    const candidate = ordered[(start + step) % ordered.length];
    const key = streamAddressKey(candidate.streamUrl);
    if (!triedUrls.includes(key) && key !== currentKey) return candidate;
  }
  return null;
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
