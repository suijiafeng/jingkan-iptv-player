import type { SourceSubscriptionGroup } from "../../domain/sourceSubscriptions";

export type SourceEntry = "channels" | "settings";
export type ListTarget = {
  id?: string;
  entry: SourceEntry | "add" | "duplicates";
  expanded?: boolean;
  fallbackId?: string;
};

// 移除后原列表已卸载，打开来源设置时就记下相邻配置。
export function tvSourceNeighbor(
  groups: readonly SourceSubscriptionGroup[],
  id: string,
) {
  for (const [index, { source, duplicates }] of groups.entries()) {
    if (source.id === id)
      return (
        duplicates[0]?.id ??
        groups[index + 1]?.source.id ??
        groups[index - 1]?.source.id
      );
    const duplicate = duplicates.findIndex((row) => row.id === id);
    if (duplicate >= 0)
      return (
        duplicates[duplicate + 1]?.id ??
        duplicates[duplicate - 1]?.id ??
        source.id
      );
  }
}

export function resolveTvSourceListFocus(
  groups: readonly SourceSubscriptionGroup[],
  target: ListTarget | null,
): { id?: string; entry: ListTarget["entry"]; expandedId?: string } {
  if (!groups.length) return { entry: "add" };
  const find = (id?: string) => {
    if (!id) return;
    const group = groups.find(
      ({ source, duplicates }) =>
        source.id === id || duplicates.some((row) => row.id === id),
    );
    if (group) return { id, group };
  };
  const { id, group } = find(target?.id) ??
    find(target?.fallbackId) ?? {
      id: groups[0].source.id,
      group: groups[0],
    };
  if (target?.entry === "duplicates" && group.duplicates.length)
    return {
      id: group.source.id,
      entry: target.entry,
      expandedId: target.expanded ? group.source.id : undefined,
    };
  return {
    id,
    entry:
      target?.entry === "duplicates"
        ? "channels"
        : (target?.entry ?? "channels"),
    expandedId: id === group.source.id ? undefined : group.source.id,
  };
}

export function tvSourceListHint(target: ListTarget | null) {
  switch (target?.entry) {
    case "add":
      return "OK 手机扫码或手动输入";
    case "settings":
      return "OK 来源设置";
    case "duplicates":
      return target.expanded ? "OK 收起其他配置" : "OK 展开其他配置";
    default:
      return "OK 频道管理　右键 来源设置";
  }
}
