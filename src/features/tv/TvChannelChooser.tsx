import { createTvStyles, useTvTheme } from "./tvTheme";
import {
  useCallback,
  useContext,
  useMemo,
  useState,
  type ComponentRef,
} from "react";
import {
  findNodeHandle,
  FlatList,
  type FlatListProps,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";
import type { Channel } from "../../domain/types";
import { sourceGroupKey } from "../player/sourceFailover";
import { TvIcon } from "./TvIcon";
import { TvMarqueeText } from "./TvMarqueeText";
import {
  TvButton,
  TvLayoutContext,
  TvPanelFooter,
  TvTextScaleContext,
} from "./TvUi";
import { favoriteFocusAfterRemoval, visibleTvChannels } from "./tvChannelOrder";

import { TV_CHANNEL_GROUPS, type TvCategory } from "./tvCatalog";

const TOP_OFFSET = { x: 0, y: 0 };

export type TvChooserFocus = "channel" | "settings" | "search";

interface Props {
  categoryRows: Channel[];
  category: TvCategory;
  current?: Channel;
  unavailableKeys?: ReadonlySet<string>;
  hideUnavailable?: boolean;
  initialFocus: TvChooserFocus;
  onCategory: (category: TvCategory) => void;
  onPlay: (channel: Channel) => void;
  onFavorite: (channel: Channel) => void;
  onSettings: () => void;
  onSearch?: () => void;
  onActivity: () => void;
}

type OrderSnapshot = {
  category: TvCategory;
  unavailableKeys?: ReadonlySet<string>;
};

export function TvChannelChooser({
  categoryRows,
  category,
  current,
  unavailableKeys,
  hideUnavailable = true,
  initialFocus,
  onCategory,
  onPlay,
  onFavorite,
  onSettings,
  onSearch,
  onActivity,
}: Props) {
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { compact } = useContext(TvLayoutContext);
  // Keep the initial order until focus first enters the category column.
  const [orderSnapshot, setOrderSnapshot] = useState<OrderSnapshot | null>(
    () => ({ category, unavailableKeys }),
  );
  const sortKeys =
    orderSnapshot?.category === category
      ? orderSnapshot.unavailableKeys
      : unavailableKeys;
  const rows = useMemo(
    () => visibleTvChannels(categoryRows, sortKeys, hideUnavailable),
    [categoryRows, sortKeys, hideUnavailable],
  );
  const currentKey = current ? sourceGroupKey(current) : undefined;
  const rowState = useMemo(
    () => ({ currentKey, unavailableKeys }),
    [currentKey, unavailableKeys],
  );
  const [entry] = useState(() => {
    const row =
      rows.find((item) => sourceGroupKey(item) === currentKey) ?? rows[0];
    return {
      category,
      id: row ? sourceGroupKey(row) : undefined,
    };
  });
  const [preferredEntry, setPreferredEntry] = useState<TvChooserFocus | null>(
    initialFocus,
  );
  const [focusedChannel, setFocusedChannel] = useState<string>();
  const [pendingRemoval, setPendingRemoval] = useState<{
    rows: Channel[];
    index: number;
  }>();
  const restore = useMemo(
    () =>
      category === "favorites" && pendingRemoval
        ? favoriteFocusAfterRemoval(
            pendingRemoval.rows,
            pendingRemoval.index,
            rows,
          )
        : undefined,
    [category, pendingRemoval, rows],
  );
  const [channelListHeight, setChannelListHeight] = useState(0);
  const [settingsFocusTag, setSettingsFocusTag] = useState<number>();
  const [favoritesFocusTag, setFavoritesFocusTag] = useState<number>();
  const setSettingsButton = useCallback(
    (button: ComponentRef<typeof View> | null) => {
      setSettingsFocusTag(
        button ? (findNodeHandle(button) ?? undefined) : undefined,
      );
    },
    [],
  );
  const setFavoritesButton = useCallback(
    (button: ComponentRef<typeof View> | null) => {
      setFavoritesFocusTag(findNodeHandle(button) ?? undefined);
    },
    [],
  );
  const rowHeight = Math.round((compact ? 44 : 52) * scale);
  const hintStyle = [styles.hint, { fontSize: (compact ? 13 : 14) * scale }];
  const categoryButtonStyle = [
    styles.categoryButton,
    { minHeight: Math.round(36 * scale) },
  ];
  const focusEntry = (key?: string) => {
    setFocusedChannel(key);
    // A subsequent move takes precedence over an outstanding database write.
    setPendingRemoval(undefined);
    setPreferredEntry(null);
    onActivity();
  };
  const selectCategory = (choice: TvCategory) => {
    focusEntry();
    onCategory(choice);
  };
  const preferCategory = (choice: TvCategory) =>
    preferredEntry === "channel" && !entry.id && entry.category === choice;
  const entryKey =
    preferredEntry === "channel" && entry.category === category
      ? entry.id
      : restore?.channelKey;
  // 同一个频道可以出现在多个分组，收藏状态以最新列表中的当前行为准。
  const hintKey = entryKey ?? focusedChannel;
  const hintRow = hintKey
    ? rows.find((row) => sourceGroupKey(row) === hintKey)
    : undefined;
  return (
    <TVFocusGuideView
      autoFocus
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={styles.panel}
    >
      <View style={[styles.header, compact && styles.compactHeader]}>
        <Text
          numberOfLines={1}
          style={[
            styles.headerTitle,
            { fontSize: (compact ? 20 : 24) * scale },
          ]}
        >
          电视频道
        </Text>
        <Text
          numberOfLines={1}
          style={[hintStyle, styles.headerHint]}
        >
          {rows.length} 个频道
        </Text>
      </View>
      <View
        style={styles.body}
        onLayout={({ nativeEvent }) =>
          setChannelListHeight(Math.max(0, nativeEvent.layout.height - 24))
        }
      >
        {channelListHeight > 0 && (
          <>
            <TVFocusGuideView
              autoFocus
              onFocusEnter={() => setOrderSnapshot(null)}
              style={[
                styles.categories,
                { width: Math.round((compact ? 128 : 144) * scale) },
              ]}
            >
              <TvTextScaleContext.Provider value={scale}>
                <ScrollView
                  style={styles.list}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.categoryList}
                >
                  {TV_CHANNEL_GROUPS.map(({ id, label }, index) => (
                    <TvButton
                      key={id}
                      title={label}
                      active={category === id}
                      nextFocusLeft={settingsFocusTag}
                      nextFocusDown={
                        index === TV_CHANNEL_GROUPS.length - 1 && !onSearch
                          ? settingsFocusTag
                          : undefined
                      }
                      preferred={preferCategory(id)}
                      onFocus={() => selectCategory(id)}
                      onPress={() => selectCategory(id)}
                      style={categoryButtonStyle}
                    />
                  ))}
                </ScrollView>
                <View style={styles.shortcuts}>
                  {onSearch && (
                    <TvButton
                      title="搜索"
                      nextFocusLeft={settingsFocusTag}
                      preferred={preferredEntry === "search"}
                      onFocus={() => focusEntry()}
                      onPress={onSearch}
                      style={categoryButtonStyle}
                    />
                  )}
                  <View style={styles.shortcutRow}>
                    <TvButton
                      title="设置"
                      buttonRef={setSettingsButton}
                      nextFocusRight={favoritesFocusTag}
                      preferred={preferredEntry === "settings"}
                      onFocus={() => focusEntry()}
                      onPress={onSettings}
                      style={[...categoryButtonStyle, styles.shortcutButton]}
                    />
                    <TvButton
                      title="收藏"
                      buttonRef={setFavoritesButton}
                      active={category === "favorites"}
                      nextFocusLeft={settingsFocusTag}
                      preferred={
                        preferCategory("favorites") ||
                        (restore !== undefined && rows.length === 0)
                      }
                      onFocus={() => selectCategory("favorites")}
                      onPress={() => selectCategory("favorites")}
                      style={[...categoryButtonStyle, styles.shortcutButton]}
                    />
                  </View>
                </View>
              </TvTextScaleContext.Provider>
            </TVFocusGuideView>
            <TVFocusGuideView
              key={category}
              autoFocus
              onFocusEnter={() => {
                setOrderSnapshot((old) =>
                  old?.category === category
                    ? old
                    : { category, unavailableKeys },
                );
              }}
              style={styles.channelColumn}
            >
              {rows.length > 0 ? (
                <ChannelList
                  // RN-TV wraps FlatList in another focus guide without flex.
                  // Give its scroll viewport an explicit height so it cannot collapse.
                  style={{ height: channelListHeight }}
                  data={rows}
                  entryKey={entryKey}
                  extraData={rowState}
                  removeClippedSubviews={false}
                  initialNumToRender={18}
                  maxToRenderPerBatch={18}
                  windowSize={7}
                  getItemLayout={(_data, index) => ({
                    length: rowHeight,
                    offset: rowHeight * index,
                    index,
                  })}
                  showsVerticalScrollIndicator={false}
                  onScrollBeginDrag={onActivity}
                  renderItem={({ item, index }) => {
                    const key = sourceGroupKey(item);
                    return (
                      <ChannelRow
                        channel={item}
                        number={index + 1}
                        height={rowHeight}
                        preferred={key === entryKey}
                        playing={key === currentKey}
                        unavailable={unavailableKeys?.has(key) ?? false}
                        onFocus={() => focusEntry(key)}
                        onPress={() => onPlay(item)}
                        onLongPress={() => {
                          if (
                            category === "favorites" &&
                            focusedChannel === key
                          )
                            setPendingRemoval({ rows, index });
                          onFavorite(item);
                        }}
                      />
                    );
                  }}
                />
              ) : (
                <View style={styles.empty}>
                  <Text style={[styles.emptyTitle, { fontSize: 18 * scale }]}>
                    {hideUnavailable && categoryRows.length > 0
                      ? "本分类频道暂不可用"
                      : category === "favorites"
                        ? "暂无收藏频道"
                        : "暂无频道"}
                  </Text>
                  {category === "favorites" && !categoryRows.length && (
                    <Text style={hintStyle}>在频道上长按 OK 即可收藏</Text>
                  )}
                </View>
              )}
            </TVFocusGuideView>
          </>
        )}
      </View>
      <TvPanelFooter>
        {hintRow ? (
          <>
            <Text style={hintStyle}>
              {unavailableKeys?.has(sourceGroupKey(hintRow))
                ? "OK 重试"
                : "OK 播放"}
            </Text>
            <Text style={hintStyle}>
              {hintRow.favorite ? "长按 OK 取消收藏" : "长按 OK 收藏"}
            </Text>
          </>
        ) : (
          <Text style={hintStyle}>方向键 浏览</Text>
        )}
      </TvPanelFooter>
    </TVFocusGuideView>
  );
}

function ChannelList({
  data,
  entryKey,
  ...props
}: FlatListProps<Channel> & { data: Channel[]; entryKey?: string }) {
  // The scroll setup belongs to this mounted category, even after focus changes.
  const [initialIndex] = useState(() =>
    Math.max(
      0,
      data.findIndex((item) => sourceGroupKey(item) === entryKey),
    ),
  );
  return (
    <FlatList
      {...props}
      data={data}
      keyExtractor={sourceGroupKey}
      initialScrollIndex={initialIndex}
      // A recycled Android TV ScrollView can retain its native offset;
      // VirtualizedList only scrolls to a nonzero initial index.
      contentOffset={initialIndex === 0 ? TOP_OFFSET : undefined}
    />
  );
}

function ChannelRow({
  channel,
  number,
  height,
  playing,
  unavailable,
  preferred,
  onFocus,
  onPress,
  onLongPress,
}: {
  channel: Channel;
  number: number;
  height: number;
  playing: boolean;
  unavailable: boolean;
  preferred: boolean;
  onFocus: () => void;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const styles = useStyles();
  const { tvColors } = useTvTheme();
  const scale = useContext(TvTextScaleContext);
  const status = unavailable ? "，暂不可用" : playing ? "，正在播放" : "";
  const statusSize = { fontSize: 13 * scale };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${channel.name}${status}${channel.favorite ? "，已收藏" : ""}`}
      accessibilityHint={`按确定${unavailable ? "重试" : "播放"}，长按确定${channel.favorite ? "取消收藏" : "收藏"}`}
      focusable
      hasTVPreferredFocus={preferred}
      onFocus={onFocus}
      delayLongPress={650}
      onLongPress={onLongPress}
      onPress={onPress}
      style={({ focused }) => [
        styles.channel,
        { height },
        focused && styles.focused,
      ]}
    >
      {({ focused }) => (
        <>
          <Text
            numberOfLines={1}
            style={[
              styles.number,
              statusSize,
              focused && styles.focusedText,
            ]}
          >
            {String(number).padStart(2, "0")}
          </Text>
          <View style={styles.name}>
            <TvMarqueeText
              text={channel.name}
              focused={focused}
              style={[
                styles.channelName,
                { fontSize: 18 * scale },
                unavailable && styles.unavailableName,
                focused && styles.focusedText,
              ]}
            />
          </View>
          {channel.favorite && (
            <TvIcon
              name="starFilled"
              size={14}
              color={focused ? tvColors.ink : tvColors.accent}
            />
          )}
          {playing && (
            <Text
              numberOfLines={1}
              style={[
                styles.playingText,
                statusSize,
                focused && styles.focusedText,
              ]}
            >
              播放中
            </Text>
          )}
          {unavailable && (
            <Text
              numberOfLines={1}
              style={[
                styles.unavailableBadge,
                statusSize,
                focused && styles.focusedText,
              ]}
            >
              暂不可用
            </Text>
          )}
        </>
      )}
    </Pressable>
  );
}
const useStyles = createTvStyles(({ tvColors, tvFocusSurface }) => ({
  panel: { flex: 1 },
  hint: { color: tvColors.secondary },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: tvColors.subtleBorder,
  },
  headerTitle: { color: tvColors.text, fontWeight: "600", flexShrink: 0 },
  headerHint: { fontVariant: ["tabular-nums"], flexShrink: 1, textAlign: "right" },
  compactHeader: { paddingVertical: 8 },
  body: { flex: 1, minHeight: 0, flexDirection: "row" },
  list: { flex: 1, minHeight: 0 },
  categories: {
    paddingHorizontal: 8,
    paddingVertical: 12,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: tvColors.subtleBorder,
  },
  categoryList: { gap: 4 },
  categoryButton: { paddingHorizontal: 8, paddingVertical: 4 },
  shortcuts: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: tvColors.subtleBorder,
    paddingTop: 4,
    marginTop: 4,
  },
  shortcutRow: { flexDirection: "row", gap: 4 },
  shortcutButton: { flex: 1, minWidth: 0 },
  channelColumn: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  channel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "transparent",
  },
  focused: tvFocusSurface,
  focusedText: { color: tvColors.ink, textShadowRadius: 0 },
  number: {
    color: tvColors.secondary,
    minWidth: 24,
    fontVariant: ["tabular-nums"],
  },
  name: { flex: 1, minWidth: 0 },
  playingText: { color: tvColors.accent, flexShrink: 0 },
  channelName: {
    color: tvColors.text,
    fontWeight: "500",
    textShadowColor: tvColors.textShadow,
    textShadowRadius: 2,
    textShadowOffset: { width: 0, height: 1 },
  },
  unavailableName: { color: tvColors.secondary },
  unavailableBadge: { color: tvColors.warning },
  empty: { flex: 1, justifyContent: "center", alignItems: "center", gap: 12 },
  emptyTitle: { color: tvColors.text, textAlign: "center" },
}));
