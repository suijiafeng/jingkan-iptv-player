import type { Source } from "./types";
import { normalizeRemoteUrl } from "./url";

/** HTTP 请求不发送片段；保留查询顺序、令牌值和路径的大小写。 */
export function subscriptionUrlKey(location: string): string | null {
  try {
    return normalizeRemoteUrl(location).split("#", 1)[0];
  } catch {
    // 旧记录仍可单独管理，但不与其他订阅归并。
    return null;
  }
}

export interface SourceSubscriptionGroup {
  source: Source;
  duplicates: Source[];
}

/** 同址的历史配置留在组内。优先展示已启用、添加最早的配置。 */
export function groupSourceSubscriptions(
  sources: readonly Source[],
  visibleOrder?: ReadonlyMap<string, number>,
): SourceSubscriptionGroup[] {
  const groups = new Map<string, Source[]>();
  for (const source of sources) {
    const key =
      (source.kind === "url" && subscriptionUrlKey(source.location)) ||
      `id:${source.id}`;
    const rows = groups.get(key);
    if (rows) rows.push(source);
    else groups.set(key, [source]);
  }
  return [...groups.values()].map((rows) => {
    rows.sort(
      (left, right) =>
        (visibleOrder?.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
          (visibleOrder?.get(right.id) ?? Number.MAX_SAFE_INTEGER) ||
        Number(right.enabled) - Number(left.enabled) ||
        left.createdAt - right.createdAt ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    );
    const [source, ...duplicates] = rows;
    return { source, duplicates };
  });
}
