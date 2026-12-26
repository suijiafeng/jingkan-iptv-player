import { createThemedStyles, useTheme } from "../../theme";
import { useLanguage } from "../../i18n/react";
import { useMemo, useRef, useState, type RefObject } from "react";
import {
  PanResponder,
  StyleSheet,
  FlatList,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import type { Channel } from "../../domain/types";
import { filteredGroup } from "../../domain/channelLabels";
import {
  CHANNEL_ROW_GAP,
  ChannelRow,
  channelRowHeight,
  channelRowLayout,
} from "../../components/ChannelRow";

import {
  ChannelFilterBar,
  ChannelListEmpty,
  type ListTab,
  type HeaderProps,
} from "../channel/ChannelListParts";
import {
  channelListKey,
  EMPTY_ROW,
  type ChannelListItem,
} from "./channelListItems";
import { adjacentTab } from "../channel/ChannelTabs";
import { MINI_WINDOW_SPACE } from "./useFloatingWindow";
import { ChannelLoadNotice } from "../channel/ChannelLoadNotice";
import { sameChannel } from "../player/playerShared";
import { DisabledFavoriteRow } from "./DisabledFavoriteRows";

/** 分类栏与第一条列表行之间的间距。 */
const LIST_TOP_GAP = 12;
const INITIAL_ROWS = 12;

const ListSeparator = () => {
  const styles = useListStyles();
  return (
    <View style={styles.separator}>
      <View style={styles.divider} />
    </View>
  );
};

export interface ChannelListEmptyActions {
  hasSources: boolean;
  hasEnabledSources: boolean;
  filtered: boolean;
  onRetry: () => void;
  onAddUrl: () => void;
  onAddFile: () => void;
  onShowAll: () => void;
  onResetFilters: () => void;
  onManageSources: () => void;
}

export function ChannelListPage({
  switchingTab,
  initialOffset,
  listRef,
  onTabChange,
  onListScroll,
  onScrollBeginDrag,
  onScrollSettled,
  listLoading,
  pendingFilter,
  listError,
  listIncomplete,
  listTailError,
  headerProps,
  rows,
  disabledFavorites,
  onEnableFavoriteSource,
  currentChannel = null,
  emptyActions,
  artworkEnabled,
  onPlay,
  onFavorite,
  onRemoveRecent,
  recentBusy,
  reserveMiniBar,
}: {
  switchingTab: boolean;
  initialOffset: number;
  listRef: RefObject<FlatList<ChannelListItem> | null>;
  onTabChange: (tab: ListTab) => void;
  onListScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onScrollBeginDrag: () => void;
  /** 拖动或惯性滚动停止时的偏移量。 */
  onScrollSettled: (offsetY: number) => void;
  listLoading: boolean;
  pendingFilter: { previousGroup: string | null } | null;
  listError: string;
  listIncomplete: boolean;
  listTailError: string;
  headerProps: HeaderProps;
  rows: Channel[];
  disabledFavorites: Channel[];
  onEnableFavoriteSource: (sourceId: string) => Promise<void>;
  currentChannel?: Channel | null;
  emptyActions: ChannelListEmptyActions;
  artworkEnabled: boolean;
  onPlay: (channel: Channel) => void;
  onFavorite: (channel: Channel) => void;
  onRemoveRecent?: (channel: Channel) => void;
  recentBusy: boolean;
  /** 底部留白，防止最后几行被停靠播放器遮挡。 */
  reserveMiniBar: boolean;
}) {
  const { styles: theme } = useTheme();
  const { locale } = useLanguage();
  // 频道行会随字体缩放而增高；参见 channelRowHeight。
  const { fontScale } = useWindowDimensions();
  const [pendingSource, setPendingSource] = useState<string | null>(null);
  const enableInFlight = useRef(false);
  const favoritesTab = headerProps.tab === "favorites";
  const enableSource = async (sourceId: string) => {
    if (enableInFlight.current) return;
    enableInFlight.current = true;
    setPendingSource(sourceId);
    try {
      await onEnableFavoriteSource(sourceId);
    } finally {
      enableInFlight.current = false;
      setPendingSource(null);
    }
  };
  const showDisabled =
    favoritesTab &&
    disabledFavorites.length > 0 &&
    (!listIncomplete || !!listTailError);
  const listData = useMemo<ChannelListItem[]>(() => {
    if (!showDisabled) return rows.length ? rows : [EMPTY_ROW];
    return [...rows, ...disabledFavorites];
  }, [rows, showDisabled, disabledFavorites]);
  const rowState = useMemo(
    () => ({ headerProps, currentChannel, locale, recentBusy, pendingSource }),
    [headerProps, currentChannel, locale, recentBusy, pendingSource],
  );
  const rowHeight = channelRowHeight(fontScale);
  // 每个标签挂载时只计算一次。首屏渲染目标行，原生列表精确保留行内偏移。
  const [start] = useState(() => {
    const first = Math.floor(
      (initialOffset - LIST_TOP_GAP) / (rowHeight + CHANNEL_ROW_GAP),
    );
    return {
      initialScrollIndex: Math.max(
        0,
        Math.min(first, listData.length - INITIAL_ROWS),
      ),
      contentOffset: { x: 0, y: initialOffset },
    };
  });
  const showingPreviousRows = pendingFilter !== null && rows.length > 0;
  const hiddenGroup = filteredGroup(
    headerProps.tab,
    pendingFilter ? pendingFilter.previousGroup : headerProps.group,
  );
  // 只在列表正文捕获横向拖动，搜索、来源和分类保留自身手势。
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (
          _event,
          { dx, dy, numberActiveTouches },
        ) =>
          numberActiveTouches === 1 &&
          Math.abs(dx) > 16 &&
          Math.abs(dx) > Math.abs(dy) * 2,
        onPanResponderRelease: (_event, { dx, dy }) => {
          if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
          const next = adjacentTab(headerProps.tab, dx);
          if (next) onTabChange(next);
        },
      }),
    [headerProps.tab, onTabChange],
  );
  return (
    <View
      style={pageStyles.list}
      pointerEvents={switchingTab ? "none" : "auto"}
      accessibilityElementsHidden={switchingTab}
      importantForAccessibility={switchingTab ? "no-hide-descendants" : "auto"}
    >
      <View style={pageStyles.filters}>
        <ChannelFilterBar {...headerProps} />
      </View>
      <View style={pageStyles.list} {...swipe.panHandlers}>
        <FlatList<ChannelListItem>
          testID="channel-list"
          ref={listRef}
          data={listData}
          extraData={rowState}
          pointerEvents={showingPreviousRows ? "none" : "auto"}
          accessibilityElementsHidden={showingPreviousRows}
          importantForAccessibility={
            showingPreviousRows ? "no-hide-descendants" : "auto"
          }
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onScroll={onListScroll}
          onScrollBeginDrag={onScrollBeginDrag}
          // 每个标签的滚动位置在拖动或惯性滚动结束时记录。
          onScrollEndDrag={(event) =>
            onScrollSettled(event.nativeEvent.contentOffset.y)
          }
          onMomentumScrollEnd={(event) =>
            onScrollSettled(event.nativeEvent.contentOffset.y)
          }
          scrollEventThrottle={16}
          keyExtractor={channelListKey}
          // 各行高度一致，列表无需测量就能计算位置；
          // 一个单元还包含下方的分隔区域，提前渲染足够远的内容
          // 也能跟上 Android 上快速的惯性滚动。
          getItemLayout={(_items, index) => {
            const layout = channelRowLayout(rowHeight, index, LIST_TOP_GAP);
            return { ...layout, length: layout.length + CHANNEL_ROW_GAP };
          }}
          {...start}
          initialNumToRender={INITIAL_ROWS}
          maxToRenderPerBatch={16}
          updateCellsBatchingPeriod={16}
          windowSize={21}
          removeClippedSubviews={false}
          contentContainerStyle={[
            theme.content,
            // 行间距仅由分隔组件提供，与 getItemLayout 的计算假设保持一致；
            // 页面的内容间距会额外增加每行 12dp，而布局计算没有计入它。
            { paddingTop: LIST_TOP_GAP, gap: 0 },
            reserveMiniBar && { paddingBottom: MINI_WINDOW_SPACE },
          ]}
          ItemSeparatorComponent={ListSeparator}
          ListFooterComponent={
            !showingPreviousRows && listData[0] !== EMPTY_ROW ? (
              <ChannelLoadNotice
                loading={listLoading || listIncomplete}
                error={listLoading ? "" : listTailError}
                onRetry={emptyActions.onRetry}
              />
            ) : undefined
          }
          renderItem={({ item }) => {
            if (item === EMPTY_ROW)
              return (
                <ChannelListEmpty
                  tab={headerProps.tab}
                  loading={listLoading}
                  error={listError}
                  {...emptyActions}
                />
              );
            const channel = item;
            if (favoritesTab && !channel.active)
              return (
                <DisabledFavoriteRow
                  channel={channel}
                  height={rowHeight}
                  pendingSource={pendingSource}
                  onEnable={enableSource}
                  onRemove={() => onFavorite(channel)}
                />
              );
            return (
              <ChannelRow
                favoritesTab={favoritesTab}
                channel={channel}
                current={
                  !!currentChannel && sameChannel(channel, currentChannel)
                }
                artworkEnabled={artworkEnabled}
                onPlay={onPlay}
                onFavorite={onFavorite}
                onRemoveRecent={onRemoveRecent}
                recentBusy={recentBusy}
                hiddenGroup={hiddenGroup}
              />
            );
          }}
        />
      </View>
    </View>
  );
}

const pageStyles = StyleSheet.create({
  list: { flex: 1 },
  filters: { paddingHorizontal: 20 },
});

const useListStyles = createThemedStyles(({ colors }) => ({
  separator: {
    height: CHANNEL_ROW_GAP,
    justifyContent: "center",
  },
  divider: {
    height: 1,
    marginHorizontal: 12,
    backgroundColor: colors.line,
  },
}));
