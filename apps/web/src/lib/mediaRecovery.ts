import type { ChannelRecord, ChannelRoute, RecentEntry } from '../types';
import { isHttpOnlyStreamUrl } from '../domain/streamProxy';

const STABLE_PLAYBACK_SECONDS = 10;
const AUDIO_CODEC_RETRY_DELAY_MS = 1500;

/** A recent entry keeps the previous stable route until its replacement proves stable. */
export function preferredRouteId(
  channel: ChannelRecord,
  history: readonly RecentEntry[],
  preferHttpsOnly = false
) {
  const eligible = preferHttpsOnly
    ? channel.routes.filter((route) => !isHttpOnlyStreamUrl(route.url))
    : channel.routes;
  const pool = eligible.length > 0 ? eligible : channel.routes;
  const lastId = history.find((entry) => entry.channelId === channel.id)?.routeId;
  return pool.find((route) => route.id === lastId)?.id ?? pool[0]?.id;
}

/** Follow the displayed order, wrapping once when playback started mid-list. */
export function nextRouteIndex(
  routes: readonly ChannelRoute[],
  currentUrl: string,
  failed: ReadonlySet<string>,
  skipHttpRoutes = false
) {
  const current = routes.findIndex((route) => route.url === currentUrl);
  if (current < 0) return -1;
  for (let offset = 1; offset < routes.length; offset++) {
    const index = (current + offset) % routes.length;
    const url = routes[index].url;
    if (skipHttpRoutes && isHttpOnlyStreamUrl(url)) continue;
    if (url !== currentUrl && !failed.has(url)) return index;
  }
  return -1;
}

export function createMediaRecoveryBudget() {
  let attempts = 0;
  let lastAttemptAt = 0;
  let stableSeconds = 0;

  const reset = () => {
    attempts = 0;
    lastAttemptAt = 0;
    stableSeconds = 0;
  };

  return {
    reset,
    interrupt() {
      stableSeconds = 0;
    },
    advance(seconds: number): boolean {
      if (!(seconds > 0 && seconds <= 2)) {
        if (seconds !== 0) stableSeconds = 0;
        return false;
      }
      stableSeconds += seconds;
      if (stableSeconds < STABLE_PLAYBACK_SECONDS) return false;
      reset();
      return true;
    },
    recover(now: number): 'recover' | 'swap-audio-codec' | null {
      stableSeconds = 0;
      if (attempts === 0) {
        attempts++;
        lastAttemptAt = now;
        return 'recover';
      }
      if (attempts === 1 && now - lastAttemptAt > AUDIO_CODEC_RETRY_DELAY_MS) {
        attempts++;
        return 'swap-audio-codec';
      }
      return null;
    },
  };
}

/** Recalculate the deadline from the start of the current wait without reloading media. */
export function createPlaybackDeadline(onTimeout: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startedAt = 0;

  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (timeoutMs: number) => {
    clear();
    timer = setTimeout(() => {
      timer = undefined;
      onTimeout();
    }, Math.max(0, startedAt + timeoutMs - Date.now()));
  };

  return {
    clear,
    get active() { return timer !== undefined; },
    start(timeoutMs: number) {
      if (timer !== undefined) return;
      startedAt = Date.now();
      schedule(timeoutMs);
    },
    resize(timeoutMs: number) {
      if (timer !== undefined) schedule(timeoutMs);
    },
  };
}
