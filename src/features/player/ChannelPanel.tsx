import { t } from "../../i18n/core";
import React, { useEffect, useRef } from "react";
import {
  FlatList,
  Pressable,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import {
  CHANNEL_ROW_GAP,
  ChannelRow,
  channelRowHeight,
  channelRowLayout,
} from "../../components/ChannelRow";
import { ChannelSearchInput } from "../channel/ChannelListParts";
import { Button, Notice } from "../../components/ui";
import {
  createThemedStyles,
  useTheme,
  controls,
  sizes,
  type,
} from "../../theme";
import type { Channel } from "../../domain/types";
import { filteredGroup } from "../../domain/channelLabels";
import { sameChannel, type ChannelSheetProps } from "./playerShared";
import { CloseIcon } from "./playerIcons";
import { LoadingTitle } from "./overlayWidgets";
import { ChannelLoadNotice } from "../channel/ChannelLoadNotice";

/** 记录列表离开时的位置，重新打开后回到相同行。 */
export interface SavedListPosition {
  range: string | null;
  offset: number;
}
/** 由页面持有，因为面板隐藏时会卸载。 */
export interface ListPositionStore {
  get(): SavedListPosition | null;
  set(position: SavedListPosition): void;
}

interface ChannelPanelProps {
  sheet: ChannelSheetProps;
  channel: Channel;
  /** 全屏时显示带关闭按钮的标题；竖屏不显示标题栏。 */
  fullscreen: boolean;
  onClose?: () => void;
  /** 用户选中的频道，以及当前可见、可播放行组成的播放队列。 */
  onSelect: (channel: Channel, queue: Channel[]) => void;
  onFavorite: (channel: Channel) => void;
  artworkEnabled: boolean;
  error?: string;
  onDismissError?: () => void;
  savedPosition: ListPositionStore;
}

/**
 * 沿用频道页范围的频道列表及已有搜索。竖屏时放在画面下方，
 * 全屏时放在侧栏；只有可见时才挂载，因此挂载时会恢复位置
 * 或定位当前频道。
 */
export function ChannelPanel(props: ChannelPanelProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { sheet, channel, savedPosition } = props;
  const scope = sheet.filters.tab;
  const shownChannels = sheet.channels;
  const range = sheet.rangeKey;
  const channelList = useRef<FlatList<Channel>>(null);
  const rowHeight = channelRowHeight(useWindowDimensions().fontScale);
  const scrollRetry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTarget = useRef<{ index: number; retries: number } | null>(null);
  // 列表最近一次布局的高度；首次布局前为 0。
  const listHeight = useRef(0);
  const positionedRange = useRef<string | null>(null);
  // 播放页沿用频道页范围；只允许编辑或清除已经存在的搜索。
  const searchActive = !!sheet.filters.search;
  const hiddenGroup = filteredGroup(scope, sheet.filters.group);
  const currentIndex = shownChannels.findIndex((row) =>
    sameChannel(row, channel),
  );
  const cancelPositioning = () => {
    if (scrollRetry.current !== null) clearTimeout(scrollRetry.current);
    scrollRetry.current = null;
    scrollTarget.current = null;
  };
  const selectRow = (row: Channel) => {
    cancelPositioning();
    props.onSelect(
      row,
      shownChannels.filter((candidate) => candidate.active),
    );
  };
  useEffect(() => {
    return cancelPositioning;
  }, [range]);

  useEffect(() => {
    if (range === null || positionedRange.current === range) return;
    const previous = savedPosition.get();
    if (previous?.range === range) {
      positionedRange.current = range;
      channelList.current?.scrollToOffset({
        offset: previous.offset,
        animated: false,
      });
      return;
    }
    if (currentIndex < 0 && (sheet.loading || sheet.loadingMore)) return;
    positionedRange.current = range;
    savedPosition.set({ range, offset: 0 });
    if (currentIndex >= 0) {
      scrollTarget.current = { index: currentIndex, retries: 2 };
      channelList.current?.scrollToIndex({
        index: currentIndex,
        viewPosition: 0.35,
        animated: false,
      });
    } else {
      channelList.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [savedPosition, range, currentIndex, sheet.loading, sheet.loadingMore]);

  return (
    <>
      {props.fullscreen && (
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.headingTitle}>
            {t("player.channels.title")}
          </Text>
          <View style={styles.flex} />
          <Pressable
            style={({ pressed }) => [
              styles.headingAction,
              pressed && styles.headingActionPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={t("player.channels.close")}
            onPress={props.onClose}
          >
            <CloseIcon color={colors.text} />
          </Pressable>
        </View>
      )}
      <View
        key={scope}
        style={[styles.searchLine, !searchActive && styles.hidden]}
      >
        <ChannelSearchInput {...sheet.filters} />
      </View>
      {!!props.error && (
        <View>
          <Notice title={props.error} error />
          <Button
            secondary
            label={t("player.channels.dismissHint")}
            onPress={() => props.onDismissError?.()}
          />
        </View>
      )}
      <ChannelLoadNotice error={sheet.loadError} onRetry={sheet.onRetry} />
      <FlatList
        ref={channelList}
        testID="player-channel-list"
        data={shownChannels}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={(event) => {
          if (range !== null && positionedRange.current === range) {
            savedPosition.set({
              range,
              offset: event.nativeEvent.contentOffset.y,
            });
          }
        }}
        scrollEventThrottle={32}
        onScrollBeginDrag={() => {
          positionedRange.current = range;
          cancelPositioning();
        }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          const target = scrollTarget.current;
          if (!target || target.index !== index) return;
          channelList.current?.scrollToOffset({
            offset: Math.max(0, averageItemLength * index),
            animated: false,
          });
          if (target.retries <= 0) return;
          target.retries -= 1;
          if (scrollRetry.current !== null) clearTimeout(scrollRetry.current);
          scrollRetry.current = setTimeout(() => {
            scrollRetry.current = null;
            if (scrollTarget.current === target) {
              channelList.current?.scrollToIndex({
                index,
                viewPosition: 0.35,
                animated: false,
              });
            }
          }, 100);
        }}
        keyExtractor={(item) => item.id}
        getItemLayout={(_data, index) => channelRowLayout(rowHeight, index)}
        onLayout={({ nativeEvent }) => {
          const { height } = nativeEvent.layout;
          if (height === listHeight.current) return;
          listHeight.current = height;
          // 如果在首次布局前请求滚动，目标行会被放在
          // 列表尚未获得高度时，会有部分内容出现在顶部边缘之外（位于
          // 标签栏；现在 viewPosition 可以生效，再执行一次定位。
          const target = scrollTarget.current;
          if (target)
            channelList.current?.scrollToIndex({
              index: target.index,
              viewPosition: 0.35,
              animated: false,
            });
        }}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        initialNumToRender={12}
        maxToRenderPerBatch={16}
        updateCellsBatchingPeriod={16}
        windowSize={21}
        removeClippedSubviews={false}
        ListFooterComponent={
          <ChannelLoadNotice loading={sheet.loadingMore && !sheet.loadError} />
        }
        ListEmptyComponent={
          sheet.loadError ? undefined : sheet.loading ? (
            <View style={styles.emptyLoading} accessibilityLiveRegion="polite">
              <LoadingTitle
                title={t("player.channels.loading")}
                style={styles.emptyLoadingText}
              />
            </View>
          ) : (
            <Text style={styles.empty}>
              {searchActive
                ? t("player.channels.noMatches", {
                    filterHint: "",
                  })
                : scope === "recent"
                  ? t("player.channels.noHistory")
                  : scope === "favorites"
                    ? t("player.channels.noFavorites")
                    : t("library.noAvailableChannels")}
            </Text>
          )
        }
        renderItem={({ item }) => (
          <ChannelRow
            channel={item}
            current={sameChannel(item, channel)}
            onPlay={selectRow}
            onFavorite={props.onFavorite}
            artworkEnabled={props.artworkEnabled}
            hiddenGroup={hiddenGroup}
          />
        )}
      />
    </>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  flex: { flex: 1 },
  searchLine: { flexDirection: "row" },
  hidden: { display: "none" },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 4,
  },
  headingTitle: {
    ...type.body,
    color: colors.text,
    fontWeight: "600",
  },
  headingAction: {
    minWidth: sizes.touch,
    minHeight: sizes.touch,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: controls.radius,
    backgroundColor: colors.raised,
  },
  headingActionPressed: { opacity: controls.pressedOpacity },
  list: { flex: 1 },
  listContent: { gap: CHANNEL_ROW_GAP },
  empty: {
    ...type.body,
    color: colors.muted,
    paddingVertical: 24,
    textAlign: "center",
  },
  emptyLoading: { paddingVertical: 24 },
  emptyLoadingText: { ...type.body, color: colors.muted },
}));
