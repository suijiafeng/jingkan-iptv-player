import { untilAborted } from "../../lib/abort";
import {
  AVAILABILITY_OK_TTL_MS as SOURCE_DRAFT_STORED_OK_TTL_MS,
  AVAILABILITY_FAILURE_TTL_MS as SOURCE_DRAFT_STORED_FAILURE_TTL_MS,
  AVAILABILITY_UNKNOWN_TTL_MS as SOURCE_DRAFT_UNKNOWN_TTL_MS,
} from "../../domain/channelAvailability";
import type { SourceDraftChannel } from "./sourceChannelSelection";
import type { StreamCheck } from "./streamProbe";

export type SourceDraftStatus = "available" | "unavailable" | "unknown";

export interface SourceDraftStoredCheck {
  streamUrl: string;
  checkStatus: "ok" | "unreachable" | null;
  checkedAt: number;
  failureKind?: "definite" | "unknown" | null;
}

export interface SourceDraftUrlResult {
  streamUrl: string;
  ok: boolean;
  observedAt: number;
  failureKind?: "definite" | "unknown";
  languages?: string[];
}

export interface SourceDraftCheckSummary {
  statuses: Map<string, SourceDraftStatus>;
  results: SourceDraftUrlResult[];
  stopped: boolean;
}

/** checkSourceDraft 已按地址去重。同一频道只要有一条可用线路就可以播放。 */
export function summarizeSourceCheck(check: SourceDraftCheckSummary) {
  let available = 0;
  let unavailable = 0;
  for (const result of check.results) {
    if (result.ok) available++;
    else if (result.failureKind === "definite") unavailable++;
  }
  return {
    channels: check.statuses.size,
    total: check.results.length,
    available,
    unavailable,
    canReplace: !check.stopped && available > 0,
  };
}

export const SOURCE_DRAFT_CACHE_TTL_MS = SOURCE_DRAFT_STORED_FAILURE_TTL_MS;
export {
  SOURCE_DRAFT_STORED_OK_TTL_MS,
  SOURCE_DRAFT_STORED_FAILURE_TTL_MS,
  SOURCE_DRAFT_UNKNOWN_TTL_MS,
};
export const CHECK_CONCURRENCY = 4;
/** Wi-Fi 或以太网下，手动检测的并发探测数量加倍。 */
export const UNMETERED_CHECK_CONCURRENCY = 8;

function statusOf(result: SourceDraftUrlResult | undefined): SourceDraftStatus {
  if (result?.ok) return "available";
  return result?.failureKind === "definite" ? "unavailable" : "unknown";
}

function isFresh(observedAt: number, now: number, ttl: number): boolean {
  const age = now - observedAt;
  return Number.isFinite(observedAt) && age >= 0 && age < ttl;
}

function storedResult(entry: SourceDraftStoredCheck): SourceDraftUrlResult {
  // 旧版 unreachable 也包含超时/断网，不能据此声明所有线路失效。
  return {
    streamUrl: entry.streamUrl,
    ok: entry.checkStatus === "ok",
    observedAt: entry.checkedAt,
    ...(entry.checkStatus === "ok"
      ? {}
      : {
          failureKind:
            entry.checkStatus === "unreachable" &&
            entry.failureKind === "definite"
              ? "definite"
              : "unknown",
        }),
  };
}

function newer(
  first: SourceDraftUrlResult | undefined,
  second: SourceDraftUrlResult,
  now: number,
): SourceDraftUrlResult {
  if (!first || first.observedAt > now || first.observedAt < second.observedAt)
    return second;
  if (
    first.observedAt === second.observedAt &&
    !first.ok &&
    (second.ok ||
      (second.failureKind === "definite" && first.failureKind !== "definite"))
  )
    return second;
  return first;
}

/** 只存 URL 观测，不持有仓库或修改当前观看列表。 */
export class SourceDraftCheckCache {
  private readonly urls = new Map<string, SourceDraftUrlResult>();

  clear(): void {
    this.urls.clear();
  }

  get(streamUrl: string, now = Date.now()): SourceDraftUrlResult | undefined {
    const result = this.urls.get(streamUrl);
    const ttl =
      statusOf(result) === "unknown"
        ? SOURCE_DRAFT_UNKNOWN_TTL_MS
        : SOURCE_DRAFT_CACHE_TTL_MS;
    return result && isFresh(result.observedAt, now, ttl) ? result : undefined;
  }

  record(result: SourceDraftUrlResult, now = Date.now()): void {
    if (!isFresh(result.observedAt, now, Infinity)) return;
    this.urls.set(
      result.streamUrl,
      newer(this.urls.get(result.streamUrl), result, now),
    );
  }
}

function groupStatus(
  channel: SourceDraftChannel,
  observations: ReadonlyMap<string, SourceDraftUrlResult>,
): SourceDraftStatus {
  const urls = [
    ...new Set(channel.variants.map((variant) => variant.streamUrl)),
  ];
  if (urls.some((url) => statusOf(observations.get(url)) === "available"))
    return "available";
  return urls.length &&
    urls.every((url) => statusOf(observations.get(url)) === "unavailable")
    ? "unavailable"
    : "unknown";
}

/** 初次进页的保守状态；无明确失败证据的旧 unreachable 仍是未知。 */
export function sourceDraftStatuses(
  channels: readonly SourceDraftChannel[],
  stored: readonly SourceDraftStoredCheck[],
  now = Date.now(),
  draft: Iterable<SourceDraftUrlResult> = [],
): Map<string, SourceDraftStatus> {
  const observations = new Map<string, SourceDraftUrlResult>();
  const include = (result: SourceDraftUrlResult) => {
    if (!isFresh(result.observedAt, now, Infinity)) return;
    observations.set(
      result.streamUrl,
      newer(observations.get(result.streamUrl), result, now),
    );
  };
  for (const entry of stored) include(storedResult(entry));
  for (const result of draft) include(result);
  for (const [url, result] of observations) {
    const ttl = result.ok
      ? SOURCE_DRAFT_STORED_OK_TTL_MS
      : SOURCE_DRAFT_STORED_FAILURE_TTL_MS;
    if (!isFresh(result.observedAt, now, ttl)) observations.delete(url);
  }
  return new Map(
    channels.map((channel) => [
      channel.groupKey,
      groupStatus(channel, observations),
    ]),
  );
}

/**
 * 检测整份草稿，按完整 URL 去重；只返回观测，不写入频道/收藏/观看偏好。
 * 取消立即结束等待，忽略不支持中止的底层探测随后到达的结果。
 */
export async function checkSourceDraft(
  channels: readonly SourceDraftChannel[],
  options: {
    signal: AbortSignal;
    cache?: SourceDraftCheckCache;
    stored?: readonly SourceDraftStoredCheck[];
    concurrency?: number;
    now?: () => number;
    onResult?: (groupKey: string, status: SourceDraftStatus) => void;
    onObservation?: (result: SourceDraftUrlResult, probed: boolean) => void;
    onProgress?: (done: number, total: number) => void;
    check?: (
      url: string,
      signal: AbortSignal,
    ) => Promise<boolean | StreamCheck>;
  },
): Promise<SourceDraftCheckSummary> {
  const now = options.now ?? Date.now;
  const cache = options.cache ?? new SourceDraftCheckCache();
  const observations = new Map<string, SourceDraftUrlResult>();
  const statuses = new Map<string, SourceDraftStatus>(
    channels.map((channel) => [channel.groupKey, "unknown"]),
  );
  const owners = new Map<string, SourceDraftChannel[]>();
  const counts = new Map<
    string,
    { total: number; available: number; unavailable: number }
  >();
  for (const channel of channels) {
    const unique = new Set(
      channel.variants.map((variant) => variant.streamUrl),
    );
    counts.set(channel.groupKey, {
      total: unique.size,
      available: 0,
      unavailable: 0,
    });
    for (const url of unique) {
      const groups = owners.get(url) ?? [];
      groups.push(channel);
      owners.set(url, groups);
    }
  }
  const urls = [...owners.keys()];
  const active = () => !options.signal.aborted;
  const summary = (): SourceDraftCheckSummary => ({
    statuses: new Map(statuses),
    results: [...observations.values()],
    stopped: !active(),
  });
  if (!active()) return summary();

  for (const entry of options.stored ?? []) {
    const result = storedResult(entry);
    if (
      owners.has(result.streamUrl) &&
      (entry.checkStatus !== "unreachable" || entry.failureKind)
    )
      cache.record(result, now());
  }

  const accept = (result: SourceDraftUrlResult, probed: boolean) => {
    if (!active()) return;
    observations.set(result.streamUrl, result);
    const affected = owners.get(result.streamUrl) ?? [];
    for (const channel of affected) {
      const count = counts.get(channel.groupKey)!;
      if (result.ok) count.available++;
      else if (result.failureKind === "definite") count.unavailable++;
      statuses.set(
        channel.groupKey,
        count.available
          ? "available"
          : count.total && count.unavailable === count.total
            ? "unavailable"
            : "unknown",
      );
    }
    options.onObservation?.(result, probed);
    if (!active()) return;
    for (const channel of affected) {
      options.onResult?.(channel.groupKey, statuses.get(channel.groupKey)!);
      if (!active()) return;
    }
    options.onProgress?.(observations.size, urls.length);
  };

  const pending: string[] = [];
  options.onProgress?.(0, urls.length);
  for (const url of urls) {
    if (!active()) return summary();
    const cached = cache.get(url, now());
    if (cached) accept(cached, false);
    else pending.push(url);
  }

  const check =
    options.check ??
    (async (url: string, signal: AbortSignal) =>
      (await import("./streamProbe")).probeStream(url, signal));
  const requestedConcurrency = options.concurrency ?? CHECK_CONCURRENCY;
  const concurrency = Number.isFinite(requestedConcurrency)
    ? Math.max(
        1,
        Math.min(UNMETERED_CHECK_CONCURRENCY, Math.floor(requestedConcurrency)),
      )
    : CHECK_CONCURRENCY;
  let next = 0;
  const worker = async () => {
    while (active() && next < pending.length) {
      const url = pending[next++];
      const observedAt = now();
      const answer = await untilAborted(
        Promise.resolve()
          .then(() => (active() ? check(url, options.signal) : undefined))
          .catch((): StreamCheck => ({ ok: false, failureKind: "unknown" })),
        options.signal,
      );
      if (answer === undefined || !active()) return;
      const normalized: StreamCheck =
        typeof answer === "boolean" ? { ok: answer } : answer;
      const result: SourceDraftUrlResult = {
        streamUrl: url,
        ok: normalized.ok,
        observedAt,
        ...(!normalized.ok
          ? {
              failureKind:
                normalized.failureKind === "definite"
                  ? ("definite" as const)
                  : ("unknown" as const),
            }
          : {}),
        ...(normalized.languages
          ? { languages: [...normalized.languages] }
          : {}),
      };
      cache.record(result, now());
      const latest = cache.get(url, now()) ?? result;
      accept(latest, latest === result);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, pending.length) }, worker),
  );
  return summary();
}
