import type { Channel } from "../../domain/types";
import { isChannelUnavailable } from "../../domain/channelAvailability";
import { sourceGroupKey } from "../player/sourceFailover";

export const TV_AVAILABILITY_TTL_MS = 5 * 60_000;
export const TV_AVAILABLE_TTL_MS = 30 * 60_000;
export const TV_UNKNOWN_PROBE_BACKOFF_MS = 30_000;
export const TV_AVAILABILITY_SETTLE_MS = 300;
export const TV_AVAILABILITY_RECHECK_MS = 60_000;
const PROBE_CONCURRENCY = 2;

type ProbeResult = { ok: boolean; failureKind?: "definite" | "unknown" };
type ProbeOutcome = "available" | "unavailable" | "unknown";
type UrlEntry = {
  outcome: ProbeOutcome;
  observedAt: number;
  expiresAt: number;
  responseMs?: number;
  responseMeasuredAt?: number;
};
type GroupEntry = { expiresAt: number; playbackFailure?: true };
interface ScanOptions {
  channels: readonly Channel[];
  signal: AbortSignal;
  listSources: (groupKey: string) => Promise<readonly Channel[]>;
  probe: (url: string, signal: AbortSignal) => Promise<ProbeResult>;
  measureResponse?: boolean;
  onResult?: (groupKey: string, expiresAt?: number) => void;
}

export class TvAvailability {
  private readonly urls = new Map<string, UrlEntry>();
  private readonly groups = new Map<string, GroupEntry>();
  private readonly savedFailures = new Map<string, number>();
  private readonly playbackEvidence = new Map<string, number>();
  private readonly urlEvidence = new Map<string, number>();
  private readonly sources = new Map<string, string[]>();
  private readonly pending = new Map<string, Promise<UrlEntry | undefined>>();
  private readonly listeners = new Set<() => void>();
  private unavailableKeys: ReadonlySet<string> = new Set();
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;
  private queue = Promise.resolve();
  private generation = 0;

  constructor(private readonly now = Date.now) {}

  clear() {
    ++this.generation;
    this.urls.clear();
    this.groups.clear();
    this.savedFailures.clear();
    this.playbackEvidence.clear();
    this.urlEvidence.clear();
    this.sources.clear();
    this.pending.clear();
    this.publishUnavailable();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    this.publishUnavailable();
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) clearTimeout(this.expiryTimer);
    };
  };

  getUnavailableKeys = () => this.unavailableKeys;

  setSavedChannels = (channels: readonly Channel[]) => {
    this.savedFailures.clear();
    const now = this.now();
    for (const channel of channels) {
      const window = channel.groupUnavailable;
      if (window && isChannelUnavailable(channel, now))
        this.savedFailures.set(sourceGroupKey(channel), window.expiresAt);
    }
    this.publishUnavailable();
  };

  routeEvidence = (url: string): Partial<Channel> | undefined => {
    const result = this.getFreshUrl(url);
    if (!result || result.outcome === "unknown") return undefined;
    return {
      checkStatus: result.outcome === "available" ? "ok" : "unreachable",
      checkFailureKind: result.outcome === "unavailable" ? "definite" : null,
      checkedAt: result.observedAt,
      responseMs: result.responseMs,
      responseMeasuredAt: result.responseMeasuredAt,
    };
  };

  private publishUnavailable() {
    clearTimeout(this.expiryTimer);
    this.expiryTimer = undefined;
    const entries = this.unavailable();
    if (entries.size && this.listeners.size) {
      const expires = Math.min(...entries.values());
      this.expiryTimer = setTimeout(
        () => this.publishUnavailable(),
        Math.max(0, expires - this.now()) + 1,
      );
    }
    const keys = new Set(entries.keys());
    if (
      keys.size === this.unavailableKeys.size &&
      [...keys].every((key) => this.unavailableKeys.has(key))
    )
      return;
    this.unavailableKeys = keys;
    for (const listener of this.listeners) listener();
  }

  unavailable(): Map<string, number> {
    const unavailable = new Map<string, number>();
    const now = this.now();
    for (const [key, expiresAt] of this.savedFailures) {
      if (expiresAt <= now) this.savedFailures.delete(key);
      else unavailable.set(key, expiresAt);
    }
    for (const [key, result] of this.groups) {
      if (result.expiresAt <= now) this.groups.delete(key);
      else
        unavailable.set(
          key,
          Math.max(result.expiresAt, unavailable.get(key) ?? 0),
        );
    }
    return unavailable;
  }

  reportPlayback(channel: Channel, unavailable: boolean) {
    const key = sourceGroupKey(channel);
    const now = this.now();
    this.playbackEvidence.set(key, (this.playbackEvidence.get(key) ?? 0) + 1);
    if (unavailable) {
      const urls = new Set([
        channel.streamUrl,
        ...(this.sources.get(key) ?? []),
      ]);
      for (const url of urls) {
        this.urls.delete(url);
        this.urlEvidence.set(url, (this.urlEvidence.get(url) ?? 0) + 1);
      }
      this.groups.set(key, {
        expiresAt: now + TV_AVAILABILITY_TTL_MS,
        playbackFailure: true,
      });
      this.publishUnavailable();
      return;
    }
    this.groups.delete(key);
    this.publishUnavailable();
  }

  recordPlaybackSuccess(channel: Channel) {
    const observedAt = this.now();
    const expiresAt = observedAt + TV_AVAILABLE_TTL_MS;
    this.urls.set(channel.streamUrl, {
      ...this.getFreshUrl(channel.streamUrl),
      outcome: "available",
      observedAt,
      expiresAt,
    });
    const key = sourceGroupKey(channel);
    this.savedFailures.delete(key);
    const known = this.sources.get(key);
    if (known && !known.includes(channel.streamUrl)) this.sources.delete(key);
    for (const [affectedGroup, urls] of this.sources) {
      if (affectedGroup === key || !urls.includes(channel.streamUrl)) continue;
      this.groups.delete(affectedGroup);
      this.playbackEvidence.set(
        affectedGroup,
        (this.playbackEvidence.get(affectedGroup) ?? 0) + 1,
      );
    }
    this.reportPlayback(channel, false);
  }

  /** The caller owns foreground/network policy and must stop this watcher. */
  watch(options: Omit<ScanOptions, "signal">): () => void {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const run = () => {
      timer = undefined;
      if (stopped) return;
      controller = new AbortController();
      void this.scan({ ...options, signal: controller.signal })
        .catch(() => {
          // A later cycle may recover; scan failures do not prove unavailability.
        })
        .finally(() => {
          controller = undefined;
          if (!stopped) timer = setTimeout(run, TV_AVAILABILITY_RECHECK_MS);
        });
    };
    timer = setTimeout(run, TV_AVAILABILITY_SETTLE_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }

  scan(options: ScanOptions): Promise<void> {
    const generation = this.generation;
    const task = this.queue.then(async () => {
      const active = () =>
        generation === this.generation && !options.signal.aborted;
      if (!active()) return;
      let next = 0;
      const visited = new Set<string>();
      const worker = async () => {
        while (active() && next < options.channels.length) {
          const key = sourceGroupKey(options.channels[next++]);
          if (visited.has(key)) continue;
          visited.add(key);
          await this.checkGroup(key, options, active);
        }
      };
      await Promise.all(Array.from({ length: PROBE_CONCURRENCY }, worker));
    });
    this.queue = task.catch(() => {});
    return task;
  }

  private async checkGroup(
    key: string,
    {
      listSources,
      probe,
      signal,
      onResult,
      measureResponse,
    }: {
      listSources: (key: string) => Promise<readonly Channel[]>;
      probe: (url: string, signal: AbortSignal) => Promise<ProbeResult>;
      signal: AbortSignal;
      onResult?: (groupKey: string, expiresAt?: number) => void;
      measureResponse?: boolean;
    },
    active: () => boolean,
  ) {
    const playbackEvidence = this.playbackEvidence.get(key);
    let urls = this.sources.get(key);
    if (!urls) {
      try {
        const rows = await listSources(key);
        if (!active()) return;
        urls = [...new Set(rows.map((row) => row.streamUrl).filter(Boolean))];
        this.sources.set(key, urls);
      } catch {
        return;
      }
    }
    if (!urls.length) return;
    if (playbackEvidence !== this.playbackEvidence.get(key)) return;

    if (
      !measureResponse &&
      urls.some((url) => this.getFreshUrl(url)?.outcome === "available")
    ) {
      this.groups.delete(key);
      this.publishUnavailable();
      onResult?.(key);
      return;
    }

    let expiresAt = Infinity;
    let allUnavailable = true;
    let anyAvailable = false;
    for (const url of urls) {
      const answer = await this.checkUrl(
        url,
        signal,
        probe,
        active,
        measureResponse,
      );
      if (
        !answer ||
        !active() ||
        playbackEvidence !== this.playbackEvidence.get(key)
      )
        return;
      if (answer.outcome === "available") {
        anyAvailable = true;
        if (measureResponse) continue;
        this.groups.delete(key);
        this.publishUnavailable();
        onResult?.(key);
        return;
      }
      if (answer.outcome === "unknown") allUnavailable = false;
      expiresAt = Math.min(expiresAt, answer.expiresAt);
    }
    if (anyAvailable) this.groups.delete(key);
    else if (allUnavailable) this.groups.set(key, { expiresAt });
    else if (!this.groups.get(key)?.playbackFailure) this.groups.delete(key);
    this.publishUnavailable();
    onResult?.(key, this.groups.get(key)?.expiresAt);
  }

  private getFreshUrl(url: string) {
    const entry = this.urls.get(url);
    return entry && entry.expiresAt > this.now() ? entry : undefined;
  }

  private async checkUrl(
    url: string,
    signal: AbortSignal,
    probe: (url: string, signal: AbortSignal) => Promise<ProbeResult>,
    active: () => boolean,
    measureResponse = false,
  ): Promise<UrlEntry | undefined> {
    if (!active()) return undefined;
    const previous = this.urls.get(url);
    const fresh = this.getFreshUrl(url);
    if (
      fresh &&
      (!measureResponse ||
        fresh.outcome !== "available" ||
        (fresh.responseMeasuredAt !== undefined &&
          this.now() - fresh.responseMeasuredAt < TV_AVAILABLE_TTL_MS))
    )
      return fresh;
    const inFlight = this.pending.get(url);
    if (inFlight) return inFlight;
    const urlEvidence = this.urlEvidence.get(url);
    const started = performance.now();
    const observedAt = this.now();
    const task = (async () => {
      let outcome: ProbeOutcome = "unknown";
      try {
        const result = await probe(url, signal);
        if (result.ok) outcome = "available";
        else if (result.failureKind === "definite") outcome = "unavailable";
      } catch {
        // Transport and parser failures do not prove that the URL is unavailable.
      }
      if (!active()) return undefined;
      if (urlEvidence !== this.urlEvidence.get(url)) return undefined;
      const updated = this.urls.get(url);
      if (updated !== previous) return updated;
      const expiresAt =
        this.now() +
        (outcome === "unknown"
          ? TV_UNKNOWN_PROBE_BACKOFF_MS
          : outcome === "available"
            ? TV_AVAILABLE_TTL_MS
            : TV_AVAILABILITY_TTL_MS);
      const entry: UrlEntry = {
        outcome,
        observedAt,
        expiresAt,
        ...(measureResponse && outcome === "available"
          ? {
              responseMs: Math.round(performance.now() - started),
              responseMeasuredAt: observedAt,
            }
          : {}),
      };
      this.urls.set(url, entry);
      return entry;
    })();
    this.pending.set(url, task);
    try {
      return await task;
    } finally {
      if (this.pending.get(url) === task) this.pending.delete(url);
    }
  }
}
