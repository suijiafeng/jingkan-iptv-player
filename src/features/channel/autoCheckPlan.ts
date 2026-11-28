import { STREAM_RESPONSE_TTL_MS } from "../../domain/channelAvailability";
import type { Channel } from "../../domain/types";

const COMPLETED_FILTER_CACHE_MAX = 64;

/**
 * 编排分类自动检测顺序：多线路频道先放入前 2 条线路以保证比速择优生效，
 * 随后覆盖单线路频道的首条连通性，最后按深度扩展其余备用线路。
 */
export function prioritizeAutoCheckCandidates(
  lists: readonly (readonly Channel[])[],
): Channel[] {
  if (!lists.length) return [];
  const multi = lists.filter((lines) => lines.length > 1);
  const single = lists.filter((lines) => lines.length === 1);
  const candidates: Channel[] = [];
  for (let depth = 0; depth < 2; depth++) {
    for (const lines of multi) {
      if (lines[depth]) candidates.push(lines[depth]);
    }
  }
  for (const lines of single) {
    if (lines[0]) candidates.push(lines[0]);
  }
  const maximumDepth = Math.max(...lists.map((lines) => lines.length));
  for (let depth = 2; depth < maximumDepth; depth++) {
    for (const lines of multi) {
      if (lines[depth]) candidates.push(lines[depth]);
    }
  }
  return candidates;
}

export function isFilterRecentlyCompleted(
  cache: Map<string, number>,
  filterKey: string,
  now = Date.now(),
): boolean {
  const completedAt = cache.get(filterKey);
  if (completedAt === undefined) return false;
  if (now >= completedAt && now - completedAt < STREAM_RESPONSE_TTL_MS)
    return true;
  cache.delete(filterKey);
  return false;
}

export function recordCompletedFilter(
  cache: Map<string, number>,
  filterKey: string,
  now = Date.now(),
) {
  cache.delete(filterKey);
  cache.set(filterKey, now);
  while (cache.size > COMPLETED_FILTER_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
