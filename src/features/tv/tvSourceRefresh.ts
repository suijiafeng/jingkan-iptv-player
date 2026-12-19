import type { Selection } from "../source/sourceSelectionDraft";
import type { TvSourceChoice } from "./tvSourceChoices";
import type { TvConfirmation } from "./useTvConfirmation";

export async function confirmTvRefresh(
  draft: Selection,
  signal: AbortSignal,
  ask: TvConfirmation["ask"],
): Promise<boolean> {
  if (signal.aborted) return false;
  // A merged channel stays visible while any of its raw groups is selected.
  if (
    draft.channels.some((row) => !draft.hidden.has(row.groupKey)) ||
    !draft.originalChannels.some(
      (row) => !draft.originalHidden.has(row.groupKey),
    )
  )
    return true;
  const accepted = await ask(
    "更新后将隐藏全部频道",
    "新节目单只剩下未勾选的频道。更新后，这个来源将没有可观看的频道。",
    "继续更新",
    "保留原节目单",
    true,
    signal,
  );
  return accepted && !signal.aborted;
}

export type TvRefreshGroup = Pick<TvSourceChoice, "groupKey" | "rawKeys">;

/** Compare the actual TV projections before and after the repository write. */
export function tvRefreshChanges(
  before: readonly TvRefreshGroup[],
  after: readonly TvRefreshGroup[],
) {
  const remaining = new Set(before.map((row) => row.groupKey));
  const unmatched = after.filter((row) => !remaining.delete(row.groupKey));

  // Adding a same-name route can turn a raw key into a TV key. Match a
  // surviving raw group once so a merge or split only counts the net change.
  const previousByRaw = new Map<string, string>();
  for (const row of before) {
    if (!remaining.has(row.groupKey)) continue;
    for (const raw of row.rawKeys) previousByRaw.set(raw, row.groupKey);
  }
  let added = 0;
  for (const row of unmatched) {
    const retained = row.rawKeys.some((raw) => {
      const key = previousByRaw.get(raw);
      return key !== undefined && remaining.delete(key);
    });
    if (!retained) added++;
  }
  return { added, removed: remaining.size };
}
