import { createThemedStyles, useTheme } from "../../theme";
import { useLanguage } from "../../i18n/react";
import React, { useMemo, useRef, useState, type RefObject } from "react";
import {
  Animated,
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
  ChannelListTitle,
  type HeaderProps,
} from "../channel/ChannelListParts";
import {
  channelListKey,
  EMPTY_ROW,
  type ChannelListItem,
} from "./channelListItems";
import { MINI_WINDOW_SPACE } from "./useFloatingWindow";
import { ChannelLoadNotice } from "../channel/ChannelLoadNotice";
import { sameChannel } from "../player/playerShared";
import { DisabledFavoriteRow } from "./DisabledFavoriteRows";

/** 顶部覆盖层与第一条列表行之间的间距。 */
const LIST_TOP_GAP = 12;

const ListSeparator = () => <View style={{ height: CHANNEL_ROW_GAP }} />;

export interface ChannelListEmptyActions {
  hasSources: boolean;
  filtered: boolean;
  onRetry: () => void;
  onAddUrl: () => void;
  onAddFile: () => void;
  onShowAll: () => void;
  onResetFilters: () => void;
  onManageSources: () => void;
}

/**
 * 频道页：虚拟列表上方固定标题与筛选栏。标题和筛选栏放在列表上方的覆盖层中，
 * 确保点击命中它们，而不是已滚到下方的行（Android 上把筛选栏放进列表
 * 并使用 stickyHeaderIndices 时曾出现此问题）。随着列表滚动，覆盖层
 * 向上移动一个标题的高度。
 */
export function ChannelListPage({
  listRef,
  scrollY,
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
  listRef: RefObject<FlatList<ChannelListItem> | null>;
  /** 由原生驱动、用于收起标题的滚动偏移。 */
  scrollY: Animated.Value;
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
  const pageStyles = usePageStyles();
  const { locale } = useLanguage();
  // 频道行会随字体缩放而增高；参见 channelRowHeight。
  const { fontScale } = useWindowDimensions();
  const [headerHeight, setHeaderHeight] = useState(0),
    [titleSpace, setTitleSpace] = useState(0);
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
  const listTop = headerHeight + LIST_TOP_GAP;
  const showingPreviousRows = pendingFilter !== null && rows.length > 0;
  const hiddenGroup = filteredGroup(
    headerProps.tab,
    pendingFilter
      ? pendingFilter.previousGroup
      : headerProps.facetSelection.content,
  );
  const headerCollapse = scrollY.interpolate({
    inputRange: [0, Math.max(1, titleSpace)],
    outputRange: [0, -titleSpace],
    extrapolate: "clamp",
  });
  return (
    // 裁剪边界：收起的标题不能滑到状态栏上方。
    <View style={pageStyles.clip}>
      <Animated.FlatList<ChannelListItem>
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
          const layout = channelRowLayout(rowHeight, index, listTop);
          return { ...layout, length: layout.length + CHANNEL_ROW_GAP };
        }}
        initialNumToRender={12}
        maxToRenderPerBatch={16}
        updateCellsBatchingPeriod={16}
        windowSize={21}
        removeClippedSubviews={false}
        contentContainerStyle={[
          theme.content,
          // 行间距仅由分隔组件提供，与 getItemLayout 的计算假设保持一致；
          // 页面的内容间距会额外增加每行 12dp，而布局计算没有计入它。
          { paddingTop: listTop, gap: 0 },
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
                showSkeleton={pendingFilter === null}
                error={listError}
                {...emptyActions}
              />
            );
          const channel = item;
          if (favoritesTab && !channel.sourceEnabled)
            return (
              <DisabledFavoriteRow
                channel={channel}
                height={rowHeight}
                pendingSource={pendingSource}
                onEnable={enableSource}
              />
            );
          return (
            <ChannelRow
              channel={channel}
              current={!!currentChannel && sameChannel(channel, currentChannel)}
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
      <Animated.View
        testID="channel-header-overlay"
        style={[
          pageStyles.headerOverlay,
          { transform: [{ translateY: headerCollapse }] },
        ]}
        onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
      >
        <View
          onLayout={(event) =>
            // 标题及筛选栏上方的间距会一起收起。
            setTitleSpace(event.nativeEvent.layout.height + 20)
          }
        >
          <ChannelListTitle {...headerProps} />
        </View>
        <ChannelFilterBar key={headerProps.tab} {...headerProps} />
      </Animated.View>
    </View>
  );
}

const usePageStyles = createThemedStyles(({ colors }) => ({
  clip: { flex: 1, overflow: "hidden" },
  headerOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 20,
    paddingHorizontal: 20,
    backgroundColor: colors.bg,
  },
}));
