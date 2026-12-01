import { splitGroups, UNGROUPED } from "../../domain/channelLabels";
import {
  m3uNameGroupKeys,
  parsedChannelGroupKey,
  streamAddressKey,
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
  const oldByUrl = new Map<string, string | null>();
  for (const channel of previous)
    for (const route of channel.variants) {
      oldByRoute.set(route.identityKey, channel.groupKey);
      if (route.streamUrl) {
        const urlKey = streamAddressKey(route.streamUrl);
        const prior = oldByUrl.get(urlKey);
        oldByUrl.set(
          urlKey,
          prior === undefined || prior === channel.groupKey
            ? channel.groupKey
            : null,
        );
      }
    }
  const next = new Set(hidden);
  const moved = new Set<string>();
  const movedUrls = new Set<string>();
  const updatedKeys = new Set(updated.map((channel) => channel.groupKey));
  for (const channel of updated) {
    const parents = new Set<string>();
    let changed = false;
    for (const route of channel.variants) {
      const urlKey = route.streamUrl
        ? streamAddressKey(route.streamUrl)
        : undefined;
      const key =
        oldByRoute.get(route.identityKey) ??
        (urlKey ? (oldByUrl.get(urlKey) ?? undefined) : undefined);
      if (key === undefined) continue;
      if (
        !/^(?:txt|m3u):/u.test(key) &&
        !/^(?:txt|m3u):/u.test(channel.groupKey)
      )
        continue;
      parents.add(key);
      if (key !== channel.groupKey) {
        moved.add(route.identityKey);
        if (urlKey) movedUrls.add(urlKey);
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
      channel.variants.every(
        (row) =>
          moved.has(row.identityKey) ||
          (!!row.streamUrl && movedUrls.has(streamAddressKey(row.streamUrl))),
      )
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

export interface SourceChannelCategory<
  Choice extends SourceChannelChoice = SourceChannelChoice,
> {
  name: string;
  channels: Choice[];
}

export interface SourceCategorySelectionState {
  checked: boolean | "mixed";
  selected: number;
  total: number;
}

export type SourceCategoryListItem<
  Choice extends SourceChannelChoice = SourceChannelChoice,
> =
  | {
      kind: "category";
      key: string;
      category: SourceChannelCategory<Choice>;
      expanded: boolean;
    }
  | {
      kind: "channel";
      key: string;
      categoryName: string;
      channel: Choice;
    };

/** 按节目单分类分组，保留首次出现顺序；若同时存在已分组与未分组，则将未分组排在末尾。 */
export function groupSourceChannelChoices<Choice extends SourceChannelChoice>(
  channels: readonly Choice[],
  onlyCategories?: ReadonlySet<string>,
): SourceChannelCategory<Choice>[] {
  const restrict = onlyCategories && onlyCategories.size > 0;
  const map = new Map<string, Choice[]>();
  for (const channel of channels) {
    const groups = new Set(splitGroups(channel.groupName));
    for (const group of groups) {
      if (restrict && !onlyCategories.has(group)) continue;
      const list = map.get(group);
      if (list) list.push(channel);
      else map.set(group, [channel]);
    }
  }
  const categories: SourceChannelCategory<Choice>[] = [];
  let ungrouped: SourceChannelCategory<Choice> | undefined;
  for (const [name, list] of map) {
    const category = { name, channels: list };
    if (name === UNGROUPED) ungrouped = category;
    else categories.push(category);
  }
  if (ungrouped) categories.push(ungrouped);
  return categories;
}

/** 按选中的频道分类过滤频道；空集合表示不过滤（全部）。 */
export function filterBySourceCategories<Choice extends SourceChannelChoice>(
  channels: readonly Choice[],
  selectedCategories: ReadonlySet<string>,
): Choice[] {
  if (!selectedCategories.size) return [...channels];
  return channels.filter((channel) =>
    splitGroups(channel.groupName).some((group) =>
      selectedCategories.has(group),
    ),
  );
}

/** 仅保留当前节目单中仍存在的已选分类，避免刷新清单后残留无效筛选。 */
export function retainValidCategories<Choice extends SourceChannelChoice>(
  selectedCategories: ReadonlySet<string>,
  categories: readonly SourceChannelCategory<Choice>[],
): ReadonlySet<string> {
  if (!selectedCategories.size) return selectedCategories;
  const availableNames = new Set(categories.map((category) => category.name));
  const retained = new Set<string>();
  for (const name of selectedCategories) {
    if (availableNames.has(name)) retained.add(name);
  }
  return retained;
}

/** 切换某个分类的选中状态：已选则取消，未选则加入。 */
export function toggleCategorySelection(
  selectedCategories: ReadonlySet<string>,
  categoryName: string,
): Set<string> {
  const next = new Set(selectedCategories);
  if (next.has(categoryName)) next.delete(categoryName);
  else next.add(categoryName);
  return next;
}

/** 计算某个分类的三态勾选状态：全选、未选或部分选中（mixed）。 */
export function categorySelectionState<Choice extends SourceChannelChoice>(
  channels: readonly Choice[],
  channelChecked: (choice: Choice) => boolean | "mixed",
): SourceCategorySelectionState {
  const total = channels.length;
  if (!total) return { checked: false, selected: 0, total: 0 };
  let full = 0;
  let selected = 0;
  for (const channel of channels) {
    const state = channelChecked(channel);
    if (state === true) {
      full++;
      selected++;
    } else if (state === "mixed") {
      selected++;
    }
  }
  return {
    checked: full === total ? true : selected === 0 ? false : "mixed",
    selected,
    total,
  };
}

/** 将分类与展开后的频道拍平为列表项；搜索或单分类时自动展开。 */
export function flattenSourceChannelCategories<
  Choice extends SourceChannelChoice,
>(
  categories: readonly SourceChannelCategory<Choice>[],
  expandedCategories: ReadonlySet<string>,
  autoExpand = false,
): SourceCategoryListItem<Choice>[] {
  const items: SourceCategoryListItem<Choice>[] = [];
  const expandAll = autoExpand || categories.length === 1;
  for (const category of categories) {
    const expanded = expandAll || expandedCategories.has(category.name);
    items.push({
      kind: "category",
      key: `cat:${category.name}`,
      category,
      expanded,
    });
    if (expanded) {
      for (const channel of category.channels) {
        items.push({
          kind: "channel",
          key: `ch:${category.name}:${channel.groupKey}`,
          categoryName: category.name,
          channel,
        });
      }
    }
  }
  return items;
}
