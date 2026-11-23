import {
  m3uNameGroupKeys,
  parsedChannelGroupKey,
} from "../../domain/channelSources";
import type { ParsedChannel } from "../../domain/types";

/** 编辑器使用资料库的原始逻辑频道身份，不使用电视端合并后的身份。 */
export interface SourceChannelChoice {
  groupKey: string;
  name: string;
  groupName: string;
}

/** 同一来源内的一台节目，保留所有原始线路供草稿检测。 */
export interface SourceDraftChannel extends SourceChannelChoice {
  variants: readonly ParsedChannel[];
}

/** 已存行保留 raw groupKey，新清单使用与入库完全相同的身份规则。 */
export function sourceDraftChannels(
  sourceId: string,
  rows: readonly ParsedChannel[],
  knownKeys?: ReadonlySet<string>,
): SourceDraftChannel[] {
  if (!sourceId) throw new Error("Missing source identity");
  const groups = new Map<
    string,
    SourceChannelChoice & { variants: ParsedChannel[] }
  >();
  const m3uKeys = rows.every((row) => row.groupKey !== undefined)
    ? undefined
    : m3uNameGroupKeys(sourceId, rows, knownKeys);
  for (const row of rows) {
    if (!row.identityKey || !row.streamUrl)
      throw new Error("Missing source channel identity or URL");
    const groupKey =
      row.groupKey ?? parsedChannelGroupKey(sourceId, row, m3uKeys);
    if (!groupKey) throw new Error("Missing source channel group key");
    const previous = groups.get(groupKey);
    if (previous) {
      previous.variants.push(row);
    } else {
      groups.set(groupKey, {
        groupKey,
        name: row.name,
        groupName: row.groupName,
        variants: [row],
      });
    }
  }
  return [...groups.values()];
}

/** 按同批入库时的规则合并旧线路的显示选择；任一已知线路可见就显示频道。 */
export function refreshDraftVisibility(
  previous: readonly SourceDraftChannel[],
  updated: readonly SourceDraftChannel[],
  hidden: ReadonlySet<string>,
): ReadonlySet<string> {
  if (!hidden.size) return hidden;
  const oldByRoute = new Map<string, string>();
  for (const channel of previous)
    for (const route of channel.variants)
      oldByRoute.set(route.identityKey, channel.groupKey);
  const next = new Set(hidden);
  const moved = new Set<string>();
  const updatedKeys = new Set(updated.map((channel) => channel.groupKey));
  for (const channel of updated) {
    const parents = new Set<string>();
    let changed = false;
    for (const route of channel.variants) {
      const key = oldByRoute.get(route.identityKey);
      if (key === undefined) continue;
      if (
        !/^(?:txt|m3u):/u.test(key) &&
        !/^(?:txt|m3u):/u.test(channel.groupKey)
      )
        continue;
      parents.add(key);
      if (key !== channel.groupKey) {
        moved.add(route.identityKey);
        changed = true;
      }
    }
    if (changed) {
      if ([...parents].every((key) => hidden.has(key)))
        next.add(channel.groupKey);
      else next.delete(channel.groupKey);
    }
  }
  for (const channel of previous) {
    if (
      !updatedKeys.has(channel.groupKey) &&
      channel.variants.every((row) => moved.has(row.identityKey))
    )
      next.delete(channel.groupKey);
  }
  return next;
}

function searchText(text: string): string {
  return text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\s\-‐‑‒–—―_·・/\\|]+/gu, "");
}

/** 搜索只匹配名称；体育 5 与体育 5+ 中的加号仍有意义。 */
export function filterSourceChannelChoices<
  Choice extends SourceChannelChoice & {
    variants?: readonly Pick<ParsedChannel, "name">[];
  },
>(channels: readonly Choice[], query: string): Choice[] {
  const needle = searchText(query);
  return needle
    ? channels.filter(
        (channel) =>
          searchText(channel.name).includes(needle) ||
          channel.variants?.some((route) =>
            searchText(route.name).includes(needle),
          ),
      )
    : [...channels];
}

/** 只修改给定清单，保留不在当前清单内的旧隐藏记录。 */
export function setSourceChannelVisibility(
  hidden: ReadonlySet<string>,
  groupKeys: readonly string[],
  visible: boolean,
): Set<string> {
  const next = new Set(hidden);
  for (const groupKey of groupKeys) {
    if (visible) next.delete(groupKey);
    else next.add(groupKey);
  }
  return next;
}

export function sameSourceChannelSelection(
  first: ReadonlySet<string>,
  second: ReadonlySet<string>,
): boolean {
  return (
    first.size === second.size &&
    [...first].every((groupKey) => second.has(groupKey))
  );
}
