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
  hasError,
  hasUrlField,
  canSave,
}: {
  previous: string;
  origin: string;
  fromConfirm: boolean;
  hasError: boolean;
  hasUrlField: boolean;
  canSave: boolean;
}): string {
  if (fromConfirm) return previous === "remove" ? "remove" : origin;
  if (hasError) return hasUrlField ? "url" : origin;
  if (previous === "save" || previous === "cancel") return origin;
  if (!canSave && previous === "save") return origin;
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
  if (previous === "first" || previous === "update")
    return hasRows ? "first" : "search";
  if (previous === "cancel" || previous === "save") return origin;
  return previous;
}
