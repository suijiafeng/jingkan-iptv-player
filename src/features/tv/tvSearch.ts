import type { Channel } from "../../domain/types";
import { sourceGroupKey } from "../player/sourceFailover";

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\-‐‑‒–—―_·・•./\\|:]+/gu, "");
}

/** 只搜索频道名称；逻辑频道保留最先匹配的代表，同级结果沿用列表顺序。 */
export function searchTvChannels(
  channels: readonly Channel[],
  query: string,
): Channel[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];

  const exact: Channel[] = [];
  const prefix: Channel[] = [];
  const containing: Channel[] = [];
  const matchedGroups = new Set<string>();
  for (const channel of channels) {
    const groupKey = sourceGroupKey(channel);
    if (matchedGroups.has(groupKey)) continue;
    const name = normalizeSearchText(channel.name);
    if (!name.includes(normalizedQuery)) continue;
    matchedGroups.add(groupKey);
    const results =
      name === normalizedQuery
        ? exact
        : name.startsWith(normalizedQuery)
          ? prefix
          : containing;
    results.push(channel);
  }
  return exact.concat(prefix, containing);
}
