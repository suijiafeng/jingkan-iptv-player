import { useMemo, useState } from "react";
import type { Channel } from "../../domain/types";
import type { SourceEdit } from "../source/useSourceEdit";
import {
  groupSourceChannelChoices,
  retainValidCategories,
  filterBySourceCategories,
  filterSourceChannelChoices,
  toggleCategorySelection,
} from "../source/sourceChannelSelection";
import {
  tvSourceChoices,
  tvSourceChoiceState,
  type TvSourceChoice,
} from "./tvSourceChoices";

export function useTvChannelChoices(
  sourceId: string,
  edit: SourceEdit,
  projection: readonly Channel[],
) {
  const [filters, setFilters] = useState<ReadonlySet<string>>(new Set());
  const choices = useMemo(
    () => tvSourceChoices(sourceId, edit.channels, projection),
    [sourceId, edit.channels, projection],
  );
  const categories = useMemo(
    () => groupSourceChannelChoices(choices),
    [choices],
  );
  const selected = useMemo(
    () => retainValidCategories(filters, categories),
    [filters, categories],
  );
  const rows = useMemo(
    () =>
      filterBySourceCategories(
        filterSourceChannelChoices(choices, edit.query),
        selected,
      ),
    [choices, selected, edit.query],
  );
  const states = useMemo(
    () =>
      new Map(
        choices.map((row) => [
          row.groupKey,
          tvSourceChoiceState(row, edit.hiddenGroupKeys, edit.channelStatus),
        ]),
      ),
    [choices, edit.hiddenGroupKeys, edit.channelStatus],
  );
  const count = useMemo(
    () =>
      Array.from(states.values()).filter((state) => state.selected > 0).length,
    [states],
  );
  const key = JSON.stringify([edit.query, ...selected]);
  const filter = (name?: string) =>
    setFilters(
      name === undefined ? new Set() : toggleCategorySelection(selected, name),
    );
  const toggleGroup = (group: TvSourceChoice[]) => {
    const visible = group.some(
      (row) => states.get(row.groupKey)?.checked !== true,
    );
    edit.setChannelKeysVisible(
      group.flatMap((row) => row.rawKeys),
      visible,
    );
  };
  return {
    choices,
    categories,
    selected,
    rows,
    states,
    count,
    key,
    filter,
    toggleGroup,
  };
}
export type TvChannelChoices = ReturnType<typeof useTvChannelChoices>;
