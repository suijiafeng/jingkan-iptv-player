import { readState, TV_CCTV_STATE_KEY } from "../features/tv/tvLibraryState";
import type { SqlExecutor } from "./sql";

/** 旧版电视将按名称合并后的收藏、最近观看单独保存在设置中。 */
export async function migrateTxtTvState(
  tx: SqlExecutor,
  moves: readonly { oldKey: string; newKey: string }[],
): Promise<void> {
  const saved = await tx.getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key = ?",
    [TV_CCTV_STATE_KEY],
  );
  if (!saved) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved.value);
  } catch {
    return;
  }
  const state = readState(parsed);
  const members = { ...state.members };
  const aliases = { ...state.aliases };
  const priorKeys = new Map<string, Set<string>>();
  for (const { newKey, oldKey } of moves) {
    const keys = priorKeys.get(newKey) ?? new Set([newKey]);
    keys.add(oldKey);
    priorKeys.set(newKey, keys);
  }
  let changed = false;
  for (const [newKey, keys] of priorKeys) {
    const oldAliases = new Set<string>();
    let favorite: boolean | undefined;
    let recent: { id: string; at: number } | undefined;
    for (const key of keys) {
      const alias = state.aliases[key];
      if (alias) oldAliases.add(alias);
      const member = state.members[key];
      const savedFavorite = member?.favorite ?? state.favorites[alias];
      if (savedFavorite !== undefined) favorite = !!favorite || savedFavorite;
      const watched = member?.recent ?? state.recents[alias];
      if (watched && (!recent || watched.at > recent.at)) recent = watched;
    }
    if (favorite === undefined && !recent) continue;
    members[newKey] = {
      favorite: favorite ?? false,
      ...(recent && { recent }),
    };
    if (oldAliases.size === 1) aliases[newKey] = [...oldAliases][0];
    changed = true;
  }
  if (changed)
    await tx.runAsync("UPDATE settings SET value = ? WHERE key = ?", [
      JSON.stringify({ ...state, members, aliases }),
      TV_CCTV_STATE_KEY,
    ]);
}
