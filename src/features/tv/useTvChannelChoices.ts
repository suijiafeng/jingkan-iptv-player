import { useMemo, useState } from "react";
import type { Channel } from "../../domain/types";
import type { SourceEdit } from "../source/useSourceEdit";
import type { TvRefreshGroup } from "./tvSourceRefresh";
import { tvChannelAnchorIndex } from "./tvSourceFormFlow";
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

export type TvChannelView = {
  query: string;
  filters: ReadonlySet<string>;
  channel?: TvRefreshGroup;
  categoryKey?: string;
};

export function useTvChannelChoices(
  sourceId: string,
  edit: SourceEdit,
  projection: readonly Channel[],
  initial?: TvChannelView,
) {
  const [query, setQuery] = useState(initial?.query ?? "");
  const [filters, setFilters] = useState<ReadonlySet<string>>(
    () => initial?.filters ?? new Set<string>(),
  );
  const [anchor, setAnchor] = useState(initial?.channel);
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
        filterSourceChannelChoices(choices, query),
        selected,
      ),
    [choices, selected, query],
  );
  const anchorIndex = useMemo(
    () => tvChannelAnchorIndex(rows, anchor),
    [rows, anchor],
  );
  const categoryKey =
    initial?.categoryKey &&
    categories.some(
      ({ name }) => "group:filter:" + name === initial.categoryKey,
    )
      ? initial.categoryKey
      : "group:all";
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
  const key = JSON.stringify([query, ...selected]);
  const filter = (name?: string) => {
    setAnchor(undefined);
    setFilters(
      name === undefined ? new Set() : toggleCategorySelection(selected, name),
    );
  };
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
    anchorIndex,
    categoryKey,
    query,
    setQuery: (value: string) => {
      setAnchor(undefined);
      setQuery(value);
    },
    states,
    count,
    key,
    filter,
    toggleGroup,
  };
}
export type TvChannelChoices = ReturnType<typeof useTvChannelChoices>;
