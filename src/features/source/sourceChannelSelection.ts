import type { Channel } from "../../domain/types";

/** 编辑器使用资料库的原始逻辑频道身份，不使用电视端合并后的身份。 */
export interface SourceChannelChoice {
  groupKey: string;
  name: string;
  groupName: string;
}

export function sourceChannelChoices(
  channels: readonly Pick<Channel, "groupKey" | "name" | "groupName">[],
): SourceChannelChoice[] {
  const seen = new Set<string>();
  const choices: SourceChannelChoice[] = [];
  for (const channel of channels) {
    // 缺失身份时拒绝保存整份选择，避免把频道误当成新频道或删除偏好。
    if (!channel.groupKey) throw new Error("Missing source channel group key");
    if (seen.has(channel.groupKey)) continue;
    seen.add(channel.groupKey);
    choices.push({
      groupKey: channel.groupKey,
      name: channel.name,
      groupName: channel.groupName,
    });
  }
  return choices;
}

function searchText(text: string): string {
  return text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\s\-‐‑‒–—―_·・/\\|]+/gu, "");
}

/** 搜索只匹配名称；体育 5 与体育 5+ 中的加号仍有意义。 */
export function filterSourceChannelChoices(
  channels: readonly SourceChannelChoice[],
  query: string,
): SourceChannelChoice[] {
  const needle = searchText(query);
  return needle
    ? channels.filter((channel) => searchText(channel.name).includes(needle))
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
