import type { TvRefreshGroup } from "./tvSourceRefresh";

export function isTvAddSourceDirty({
  name,
  url,
  enabled,
}: {
  name: string;
  url: string;
  enabled: boolean;
}): boolean {
  return Boolean(name.trim() || url.trim() || !enabled);
}

export function shouldConfirmTvBackExit({
  dirty,
  canSave,
  hasError,
}: {
  dirty: boolean;
  canSave: boolean;
  hasError: boolean;
}): boolean {
  return dirty && canSave && !hasError;
}

export function resolveTvFormRestoreFocus({
  previous,
  origin,
  fromConfirm,
  submitted,
  hasError,
  urlError,
}: {
  previous?: string;
  origin: string;
  fromConfirm?: boolean;
  submitted: boolean;
  hasError: boolean;
  urlError: boolean;
}): string | undefined {
  if (!previous && !submitted) return;
  if (fromConfirm && !submitted)
    return previous === "remove" ? "remove" : origin;
  if (hasError) return urlError ? "url" : origin;
  if (previous === "save" || previous === "cancel" || previous === "stop")
    return origin;
  return previous;
}

export function resolveTvManagerRestoreFocus({
  previous,
  origin,
  hasRows,
}: {
  previous: string;
  origin: string;
  hasRows: boolean;
}): string {
  if (previous === "first") return hasRows ? "first" : "search";
  if (previous === "cancel" || previous === "save") return origin;
  return previous;
}

/** 合并或拆分线路可能改变显示分组，优先匹配原频道，其次匹配仍在的线路。 */
export function tvChannelAnchorIndex(
  rows: readonly TvRefreshGroup[],
  previous?: TvRefreshGroup,
): number {
  if (!previous) return 0;
  const exact = rows.findIndex((row) => row.groupKey === previous.groupKey);
  if (exact >= 0) return exact;
  const rawKeys = new Set(previous.rawKeys);
  const retained = rows.findIndex((row) =>
    row.rawKeys.some((key) => rawKeys.has(key)),
  );
  return Math.max(0, retained);
}
