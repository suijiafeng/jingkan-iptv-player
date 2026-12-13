import { useLanguage } from "../../i18n/react";
import { t } from "../../i18n/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import type { Repository } from "../../data/repository";
import type { Channel, Source } from "../../domain/types";
import { createScrollRestore } from "../channel/scrollRestore";
import type { ListTab } from "../channel/ChannelListParts";
import type { ChannelListItem } from "./channelListItems";

// 先显示一屏；一万行列表的其余内容随后在第二次
// 读取，让切换标签或筛选不必等待整张表。
const FIRST_PAGE = 40;
const SOURCE_SUMMARY_TTL_MS = 30_000;

/**
 * 标签或筛选条件变化时，从 SQLite 读取频道页，并在标签切换之间
 * 保留每个标签的滚动位置。
 */
export function useChannelListData({
  repo,
  tab,
  sourceId,
  group,
  query,
  reconcileSources,
}: {
  repo: Repository | null;
  tab: ListTab;
  sourceId: string;
  group: string | null;
  query: string;
  reconcileSources: (sources: Source[], groups?: string[]) => void;
}) {
  const { locale } = useLanguage();
  const [listError, setListError] = useState(""),
    [sources, setSources] = useState<Source[]>([]),
    [channels, setChannels] = useState<Channel[]>([]),
    [disabledFavorites, setDisabledFavorites] = useState<Channel[]>([]),
    [disabledFavoritesError, setDisabledFavoritesError] = useState(""),
    [listIncomplete, setListIncomplete] = useState(false),
    [listTailError, setListTailError] = useState(""),
    [groups, setGroups] = useState<string[]>([]),
    [revision, setRevision] = useState(0);
  const loadGeneration = useRef(0);
  const metadataReads = useRef<{
    repo: Repository;
    revision: number;
    locale: typeof locale;
    sources?: { expiresAt: number; pending: Promise<Source[]> };
    groups?: { sourceId: string; pending: Promise<string[]> };
  } | null>(null);
  const restoreFrame = useRef<number | null>(null);
  const listRef = useRef<FlatList<ChannelListItem>>(null),
    tabOffsets = useRef<Partial<Record<ListTab, number>>>({}),
    restoreTab = useRef<ListTab | null>(null),
    // 加载完毕后解析为完整的当前列表，也就是播放队列。
    fullList = useRef<Promise<Channel[]>>(Promise.resolve([])),
    listSettled = useRef(true),
    [scrollRestore] = useState(createScrollRestore);
  // 异步处理函数读取此值，以完成时实际显示的标签为准。
  const tabRef = useRef(tab);
  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);
  const changed = useCallback(() => setRevision((current) => current + 1), []);
  const sourceRenamed = (previous: Source, name: string) => {
    const patch = (row: Channel) =>
      row.sourceId === previous.id ? { ...row, sourceName: name } : row;
    if (metadataReads.current) metadataReads.current.sources = undefined;
    setSources((rows) =>
      rows.map((row) =>
        row.id === previous.id && row.revision === previous.revision
          ? { ...row, name, revision: row.revision + 1 }
          : row,
      ),
    );
    setChannels((rows) => rows.map(patch));
    setDisabledFavorites((rows) => rows.map(patch));
    if (!listSettled.current) changed();
    return patch;
  };
  const sourceEnabledSaved = (id: string, enabled: boolean) => {
    ++loadGeneration.current;
    setSources((current) =>
      current.map((source) =>
        source.id === id ? { ...source, enabled } : source,
      ),
    );
    changed();
  };

  // 每一帧都重新发送，直到列表报告目标偏移；参见 scrollRestore。
  const restoreOffset = useCallback(
    (target: number) => {
      if (restoreFrame.current !== null)
        cancelAnimationFrame(restoreFrame.current);
      const send = (offset: number | null) => {
        restoreFrame.current = null;
        if (offset === null) return;
        listRef.current?.scrollToOffset({ offset, animated: false });
        if (scrollRestore.pending())
          restoreFrame.current = requestAnimationFrame(() =>
            send(scrollRestore.retry()),
          );
      };
      send(scrollRestore.request(target));
    },
    [scrollRestore],
  );
  const loadRequest = useMemo(
    () => ({
      repo,
      tab,
      sourceId,
      group,
      query,
      revision,
      locale,
    }),
    [repo, tab, sourceId, group, query, revision, locale],
  );
  // 首批数据和初始位置一起提交。切换期间仍显示原标签，避免先清空再重排。
  const [loaded, setLoaded] = useState<{
    request: typeof loadRequest;
    offset: number;
  } | null>(null);
  const loadedRequest = loaded?.request;
  const previousTab =
    loadedRequest && loadedRequest.tab !== tab ? loadedRequest : null;
  const listLoading = loadedRequest !== loadRequest;

  const onListScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollRestore.scrolled(event.nativeEvent.contentOffset.y);
    },
    [scrollRestore],
  );
  const hasCurrentList =
    loadedRequest?.tab === tab &&
    loadedRequest.sourceId === sourceId &&
    loadedRequest.group === group &&
    loadedRequest.query === query;
  const pendingFilter =
    tab === "all" && loadedRequest?.tab === tab && !hasCurrentList && !listError
      ? { previousGroup: loadedRequest.group }
      : null;

  useEffect(() => {
    if (!repo) return;
    let active = true;
    let layoutFrame: number | null = null;
    const loadId = ++loadGeneration.current;
    const current = () => active && loadId === loadGeneration.current;
    scrollRestore.cancel();
    const restoring = restoreTab.current === tab;
    // 恢复滚动位置需要所有行完成布局，因此一次读完。
    const paged = !(restoring && (tabOffsets.current[tab] ?? 0) > 0);
    listSettled.current = false;
    let settle!: (rows: Channel[]) => void;
    const settled = new Promise<Channel[]>((resolve) => (settle = resolve));
    fullList.current = settled;
    // 后续加载失败不能丢弃用户已经可以使用的页面。
    let publishedRows: Channel[] | null = null;
    const load = async () => {
      const old = metadataReads.current;
      const reads =
        old?.repo === repo && old.revision === revision && old.locale === locale
          ? old
          : { repo, revision, locale };
      metadataReads.current = reads;
      let sourceRead = reads.sources;
      if (!sourceRead || sourceRead.expiresAt <= Date.now()) {
        const pending = repo.listSources().catch((error: unknown) => {
          if (reads.sources?.pending === pending) reads.sources = undefined;
          throw error;
        });
        sourceRead = { pending, expiresAt: Date.now() + SOURCE_SUMMARY_TTL_MS };
        reads.sources = sourceRead;
      }
      let groupRead = tab === "all" ? reads.groups : undefined;
      if (tab === "all" && groupRead?.sourceId !== sourceId) {
        const pending = repo
          .listGroups(sourceId || undefined)
          .catch((error: unknown) => {
            if (reads.groups?.pending === pending) reads.groups = undefined;
            throw error;
          });
        groupRead = { sourceId, pending };
        reads.groups = groupRead;
      }
      const filter = {
        mode: tab,
        sourceId: tab === "all" ? sourceId || undefined : undefined,
        groupName: tab === "all" ? (group ?? undefined) : undefined,
        search: query,
      };
      const [nextSources, nextGroups, firstRows, disabledRows] =
        await Promise.all([
          sourceRead.pending,
          groupRead?.pending,
          repo.listChannels(paged ? { ...filter, limit: FIRST_PAGE } : filter),
          tab === "favorites"
            ? repo.listUnavailableFavorites(query).catch(() => null)
            : [],
        ]);
      if (!current()) return;
      const partial = paged && firstRows.length === FIRST_PAGE;
      setListError("");
      setListTailError("");
      reconcileSources(nextSources, nextGroups);
      setSources(nextSources);
      setChannels(firstRows);
      setDisabledFavorites(disabledRows ?? []);
      setDisabledFavoritesError(
        disabledRows === null ? t("source.disabledFavoritesFailed") : "",
      );
      publishedRows = firstRows;
      setListIncomplete(partial);
      if (nextGroups) setGroups(nextGroups);
      const offset = restoring ? (tabOffsets.current[tab] ?? 0) : 0;
      setLoaded({ request: loadRequest, offset });
      if (restoring) {
        restoreTab.current = null;
        layoutFrame = requestAnimationFrame(() => {
          layoutFrame = null;
          if (current()) restoreOffset(offset);
        });
      }
      if (!partial) return firstRows;
      const remainingRows = await repo.listChannels({
        ...filter,
        offset: FIRST_PAGE,
      });
      if (!current()) return firstRows;
      const allRows = [...firstRows, ...remainingRows];
      setChannels((shown) =>
        // 保留期间发生的本地修补（收藏、移除最近观看）。
        shown.length === firstRows.length
          ? [...shown, ...remainingRows]
          : allRows,
      );
      setListIncomplete(false);
      return allRows;
    };
    void load()
      .catch(() => {
        if (current()) {
          if (publishedRows !== null)
            setListTailError(t("library.loadMoreFailed"));
          else {
            setListError(t("library.loadFailed"));
            setLoaded({ request: loadRequest, offset: 0 });
          }
        }
        return publishedRows ?? [];
      })
      .then((rows) => {
        if (current()) listSettled.current = true;
        settle(rows ?? []);
      });
    return () => {
      active = false;
      scrollRestore.cancel();
      if (layoutFrame !== null) cancelAnimationFrame(layoutFrame);
      if (restoreFrame.current !== null)
        cancelAnimationFrame(restoreFrame.current);
      restoreFrame.current = null;
    };
  }, [
    repo,
    tab,
    sourceId,
    group,
    query,
    revision,
    locale,
    loadRequest,
    reconcileSources,
    scrollRestore,
    restoreOffset,
  ]);

  /** 下次读取 `target` 时从顶部开始，而非已保存的偏移。 */
  const scrollToTopOnNextLoad = (target: ListTab) => {
    tabOffsets.current[target] = 0;
    restoreTab.current = target;
  };

  /** 下一次读取 target 时恢复其已保存的滚动偏移。 */
  const restoreOnNextLoad = (target: ListTab) => {
    restoreTab.current = target;
  };

  /** “清空全部”后，每个标签都从顶部开始。 */
  const forgetTabOffsets = () => {
    tabOffsets.current = {};
  };

  /** 在拖动或惯性滚动停止后，记录该标签页的位置。 */
  const saveTabOffset = (offsetY: number) => {
    if (!listLoading && scrollRestore.scrolled(offsetY))
      tabOffsets.current[tab] = offsetY;
  };

  return {
    changed,
    tabRef,
    listError,
    listLoading,
    previousTab,
    initialOffset: loaded?.offset ?? 0,
    hasCurrentList,
    pendingFilter,
    sources,
    setSources,
    sourceRenamed,
    sourceEnabledSaved,
    channels,
    setChannels,
    disabledFavorites,
    disabledFavoritesError,
    listIncomplete,
    listTailError,
    groups,
    listRef,
    fullList,
    listSettled,
    scrollRestore,
    onListScroll,
    scrollToTopOnNextLoad,
    restoreOnNextLoad,
    forgetTabOffsets,
    saveTabOffset,
  };
}

export type ChannelListData = ReturnType<typeof useChannelListData>;
