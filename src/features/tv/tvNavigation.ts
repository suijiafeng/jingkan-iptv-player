import type { Source } from "../../domain/types";

export type TvLayer =
  "closed" | "channels" | "search" | "settings" | "routes" | "exit";

export type TvSourceChange =
  { saved: Source; fromWelcome?: boolean } | { removed: string };

// 先展示已经写入数据库的版本，避免下一次打开编辑页时仍使用旧版本。
export function applyTvSourceChange(rows: Source[], change: TvSourceChange) {
  if ("removed" in change)
    return rows.filter((row) => row.id !== change.removed);
  const { saved } = change;
  const index = rows.findIndex((row) => row.id === saved.id);
  if (index === -1) return [...rows, saved];
  const next = rows.slice();
  next[index] = saved;
  return next;
}

// 只有首次启动可自动打开选台。后续回读不能覆盖用户已经完成的导航。
export function layerAfterTvLibraryRead(
  layer: TvLayer,
  initial: boolean,
  hasChannels: boolean,
  hasPlayback: boolean,
): TvLayer {
  if (layer === "closed" && initial && hasChannels && !hasPlayback)
    return "channels";
  if (!hasChannels && (layer === "channels" || layer === "search"))
    return "closed";
  return layer;
}

export function tvBackAction(active: TvLayer, visible: TvLayer) {
  // 界面切换期间的连续按键不能直接确认尚未显示的退出弹窗。
  if (active !== visible) return "wait";
  if (active === "settings" || active === "search") return active;
  if (active === "exit") return "exit";
  return active === "closed" ? "confirmExit" : "close";
}
