import { useCallback, useEffect, useRef, useState } from "react";
import type { Source } from "../../domain/types";
import type { ListTab } from "./ChannelListParts";

/** 用户离开时，各列表标签需要记住的状态。 */
export interface ListFilters {
  sourceId: string;
  group: string | null;
  search: string;
}

const CLEARED: ListFilters = {
  sourceId: "",
  group: null,
  search: "",
};

/** 频道页与播放器共用搜索、来源和分类。 */
export function useChannelFilters() {
  const [filters, setFilters] = useState<ListFilters>(CLEARED);
  // 实际发起查询的搜索词；输入先等待 250 ms 稳定下来。
  const [query, setQuery] = useState("");
  const saved = useRef<Partial<Record<ListTab, ListFilters>>>({});
  useEffect(() => {
    const id = setTimeout(() => setQuery(filters.search.trim()), 250);
    return () => clearTimeout(id);
  }, [filters.search]);

  const setSearch = useCallback((search: string) => {
    setFilters((previous) => ({ ...previous, search }));
  }, []);
  const clearSearch = useCallback(() => {
    setFilters((previous) => ({ ...previous, search: "" }));
    setQuery("");
  }, []);
  const setSource = useCallback((sourceId: string) => {
    setFilters((previous) => ({
      ...previous,
      sourceId,
      group: null,
    }));
  }, []);
  const setGroup = useCallback((group: string | null) => {
    setFilters((previous) => ({ ...previous, group }));
  }, []);
  const reset = useCallback(() => {
    setFilters(CLEARED);
    setQuery("");
  }, []);
  /** 记住正在离开的标签页筛选条件，再恢复下一标签页的条件。 */
  const switchTab = useCallback(
    (from: ListTab | null, to: ListTab | null) => {
      if (from)
        saved.current[from] =
          from === "all" ? filters : { ...CLEARED, search: filters.search };
      if (!to) return;
      const next = saved.current[to];
      const restored =
        to === "all"
          ? (next ?? CLEARED)
          : { ...CLEARED, search: next?.search ?? "" };
      setFilters(restored);
      setQuery(restored.search.trim());
    },
    [filters],
  );
  /** 删除的来源不能继续被选中、展示或记住。 */
  const forgetSource = useCallback((sourceId: string) => {
    for (const key of Object.keys(saved.current) as ListTab[]) {
      const tabFilters = saved.current[key];
      if (tabFilters?.sourceId === sourceId)
        saved.current[key] = {
          ...tabFilters,
          sourceId: "",
          group: null,
        };
    }
    setFilters((previous) =>
      previous.sourceId === sourceId
        ? { ...previous, sourceId: "", group: null }
        : previous,
    );
  }, []);
  // 切到设置页调整来源后，当前状态和暂存的频道页都不能残留隐藏的筛选。
  const reconcileSources = useCallback(
    (sources: Source[], groups?: string[]) => {
      const enabled = sources.filter((source) => source.enabled);
      const reconcile = (state: ListFilters) => {
        if (!enabled.length) return CLEARED;
        if (!state.sourceId) return state;
        if (enabled.some((source) => source.id === state.sourceId))
          return enabled.length === 1 ? { ...state, sourceId: "" } : state;
        return { ...state, sourceId: "", group: null };
      };
      if (saved.current.all) saved.current.all = reconcile(saved.current.all);
      // 只有频道页会加载分类，不能重置收藏和最近页各自的搜索词。
      if (groups) {
        setFilters((state) => {
          const next = reconcile(state);
          return next.group !== null && !groups.includes(next.group)
            ? { ...next, group: null }
            : next;
        });
      }
    },
    [],
  );
  const forgetSaved = useCallback(() => {
    saved.current = {};
  }, []);
  return {
    ...filters,
    query,
    setSearch,
    clearSearch,
    setSource,
    setGroup,
    reconcileSources,
    reset,
    switchTab,
    forgetSource,
    forgetSaved,
  };
}
