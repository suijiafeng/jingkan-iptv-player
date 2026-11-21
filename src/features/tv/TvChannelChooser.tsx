import { useContext, useMemo, useState } from "react";
import {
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
import { TvMarqueeText } from "./TvMarqueeText";
import { TvButton, TvTextScaleContext, tvColors } from "./TvUi";
import { visibleTvChannels } from "./tvChannelOrder";
import type { TvPreferences } from "./tvPreferences";

import {
  channelsInCategory,
  type TvCatalog,
  type TvCategory,
} from "./tvCatalog";
type ChooserBackground = TvPreferences["background"];

const backgroundVariants: Record<ChooserBackground, string> = {
  light: "rgba(11,17,21,0.56)",
  medium: "rgba(11,17,21,0.70)",
  dark: "rgba(11,17,21,0.84)",
};
const TOP_OFFSET = { x: 0, y: 0 };

interface Props {
  channels: Channel[];
  catalog: TvCatalog;
  category: TvCategory;
  current?: Channel;
  unavailableKeys?: ReadonlySet<string>;
  hideUnavailable?: boolean;
  background?: ChooserBackground;
  focusSearch?: boolean;
  onCategory: (category: TvCategory) => void;
  onPlay: (channel: Channel) => void;
  onFavorite: (channel: Channel) => void;
  onSettings: () => void;
  onSearch: () => void;
  onActivity: () => void;
}

type OrderSnapshot = {
  category: TvCategory;
  unavailableKeys?: ReadonlySet<string>;
};

export function TvChannelChooser({
  channels,
  catalog,
  category,
  current,
  unavailableKeys,
  hideUnavailable = true,
  background = "light",
  focusSearch = false,
  onCategory,
  onPlay,
  onFavorite,
  onSettings,
  onSearch,
  onActivity,
}: Props) {
  const scale = useContext(TvTextScaleContext);
  const categoryRows = useMemo(
    () => channelsInCategory(channels, category, catalog),
    [channels, category, catalog],
  );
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
  const [entryFocus, setEntryFocus] = useState(!focusSearch);
  const [searchPreferred, setSearchPreferred] = useState(focusSearch);
  const [channelListHeight, setChannelListHeight] = useState(0);
  const rowHeight = Math.round(44 * scale);
  const entryKey =
    entryFocus && entry.category === category ? entry.id : undefined;
  const choices: { key: TvCategory; label: string }[] = [
    { key: "all", label: "全部中文" },
    { key: "favorites", label: "收藏" },
    ...catalog.groups.map((name) => ({
      key: `group:${name}` as TvCategory,
      label: name,
    })),
    ...(channels.some(
      (item) => !catalog.byGroupKey.get(sourceGroupKey(item))?.chinese,
    )
      ? [{ key: "international" as const, label: "国际频道" }]
      : []),
  ];
  return (
    <TVFocusGuideView
      autoFocus
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={[
        styles.panel,
        { backgroundColor: backgroundVariants[background] },
      ]}
    >
      <View style={styles.header}>
        <Text
          numberOfLines={1}
          style={[styles.headerTitle, { fontSize: 18 * scale }]}
        >
          电视频道
        </Text>
        <Text
          numberOfLines={1}
          style={[styles.headerHint, { fontSize: 12 * scale }]}
        >
          {rows.length} 个频道{rows.length ? " · 长按 OK 收藏" : ""}
        </Text>
      </View>
      <View
        style={styles.body}
        onLayout={({ nativeEvent }) =>
          setChannelListHeight(Math.max(0, nativeEvent.layout.height - 10))
        }
      >
        {channelListHeight > 0 && (
          <>
            <TVFocusGuideView
              autoFocus
              onFocusEnter={() => setOrderSnapshot(null)}
              style={[styles.categories, { width: Math.round(96 * scale) }]}
            >
              <TvTextScaleContext.Provider value={(scale * 17) / 15}>
                <ScrollView
                  style={styles.list}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.categoryList}
                >
                  {choices.map((choice) => (
                    <TvButton
                      key={choice.key}
                      title={choice.label}
                      active={category === choice.key}
                      preferred={
                        entryFocus && !entry.id && entry.category === choice.key
                      }
                      onFocus={() => {
                        setEntryFocus(false);
                        onActivity();
                        onCategory(choice.key);
                      }}
                      onPress={() => {
                        setEntryFocus(false);
                        onActivity();
                        onCategory(choice.key);
                      }}
                      style={[styles.categoryButton, { minHeight: rowHeight }]}
                    />
                  ))}
                </ScrollView>
                <View style={styles.settingsEntry}>
                  <TvButton
                    title="搜索"
                    preferred={searchPreferred}
                    onFocus={() => {
                      setSearchPreferred(false);
                      setEntryFocus(false);
                      onActivity();
                    }}
                    onPress={onSearch}
                    style={[styles.categoryButton, { minHeight: rowHeight }]}
                  />
                  <TvButton
                    title="设置"
                    onFocus={onActivity}
                    onPress={onSettings}
                    style={[styles.categoryButton, { minHeight: rowHeight }]}
                  />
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
                        onFocus={() => {
                          setEntryFocus(false);
                          onActivity();
                        }}
                        onPress={() => onPlay(item)}
                        onLongPress={() => onFavorite(item)}
                      />
                    );
                  }}
                />
              ) : (
                <View style={styles.empty}>
                  <Text style={[styles.emptyTitle, { fontSize: 17 * scale }]}>
                    {hideUnavailable && categoryRows.length > 0
                      ? "本分类频道暂不可用"
                      : category === "favorites"
                        ? "还没有收藏的频道"
                        : category === "all"
                          ? "暂无已识别的中文频道"
                          : "这个分类暂无频道"}
                  </Text>
                  <Text style={[styles.hint, { fontSize: 12 * scale }]}>
                    {hideUnavailable && categoryRows.length > 0
                      ? "稍后自动复查，或在设置中关闭隐藏后重试"
                      : category === "favorites"
                        ? "到左侧选择有频道的分类"
                        : category === "all"
                          ? "选择「国际频道」查看其他频道"
                          : "按左键选择其他分类"}
                  </Text>
                </View>
              )}
            </TVFocusGuideView>
          </>
        )}
      </View>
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
  const scale = useContext(TvTextScaleContext);
  const status = unavailable ? "，暂不可用" : playing ? "，正在播放" : "";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${channel.name}${status}${channel.favorite ? "，已收藏" : ""}`}
      accessibilityHint={
        unavailable
          ? "按确定重试，长按确定切换收藏"
          : "按确定播放，长按确定切换收藏"
      }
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
              { fontSize: 11 * scale },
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
                { fontSize: 17 * scale },
                unavailable && styles.unavailableName,
                focused && styles.focusedText,
              ]}
            />
          </View>
          {channel.favorite && (
            <Text style={[styles.badge, focused && styles.focusedText]}>★</Text>
          )}
          {playing && (
            <View
              style={[
                styles.playingBadge,
                focused && { borderLeftColor: tvColors.ink },
              ]}
            />
          )}
          {unavailable && (
            <Text
              numberOfLines={1}
              style={[
                styles.unavailableBadge,
                { fontSize: 11 * scale },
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
const styles = StyleSheet.create({
  panel: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
  },
  headerTitle: { color: tvColors.text, fontWeight: "600", flexShrink: 0 },
  headerHint: { color: tvColors.secondary, flexShrink: 1, textAlign: "right" },
  body: { flex: 1, flexDirection: "row" },
  list: { flex: 1 },
  categories: {
    paddingHorizontal: 4,
    paddingVertical: 5,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
  },
  categoryList: { gap: 1 },
  categoryButton: { paddingHorizontal: 7, paddingVertical: 4 },
  settingsEntry: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
    paddingTop: 4,
    marginTop: 4,
  },
  channelColumn: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 5,
    paddingVertical: 5,
  },
  channel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 5,
    borderRadius: 6,
  },
  focused: { backgroundColor: tvColors.focus },
  focusedText: { color: tvColors.ink, textShadowRadius: 0 },
  number: {
    color: tvColors.secondary,
    minWidth: 18,
    fontVariant: ["tabular-nums"],
  },
  name: { flex: 1, minWidth: 0 },
  channelName: {
    color: tvColors.text,
    fontWeight: "500",
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowRadius: 2,
    textShadowOffset: { width: 0, height: 1 },
  },
  unavailableName: { color: tvColors.secondary },
  unavailableBadge: { color: tvColors.warning },
  badge: { color: tvColors.accent, fontSize: 12 },
  playingBadge: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderTopWidth: 4,
    borderBottomWidth: 4,
    borderLeftColor: tvColors.accent,
    borderTopColor: "transparent",
    borderBottomColor: "transparent",
  },
  empty: { flex: 1, justifyContent: "center", alignItems: "center", gap: 10 },
  emptyTitle: { color: tvColors.text, textAlign: "center" },
  hint: { color: tvColors.secondary, textAlign: "center" },
});
