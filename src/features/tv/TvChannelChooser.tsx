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
import { TvMarqueeText } from "./TvMarqueeText";
import {
  TvButton,
  TvLayoutContext,
  TvTextScaleContext,
  tvColors,
} from "./TvUi";
import { visibleTvChannels } from "./tvChannelOrder";
import { tvPanelBackground, type TvPreferences } from "./tvPreferences";

import {
  channelsInCategory,
  type TvCatalog,
  type TvCategory,
} from "./tvCatalog";
type ChooserBackground = TvPreferences["background"];

const TOP_OFFSET = { x: 0, y: 0 };

interface Props {
  channels: Channel[];
  catalog: TvCatalog;
  category: TvCategory | null;
  current?: Channel;
  unavailableKeys?: ReadonlySet<string>;
  hideUnavailable?: boolean;
  background?: ChooserBackground;
  focusSearch?: boolean;
  choices: readonly TvCategory[];
  onCategory: (category: TvCategory) => void;
  onPlay: (channel: Channel) => void;
  onFavorite: (channel: Channel) => void;
  onSettings: () => void;
  onSearch: () => void;
  onActivity: () => void;
}

type OrderSnapshot = {
  category: TvCategory | null;
  unavailableKeys?: ReadonlySet<string>;
};

export function TvChannelChooser({
  channels,
  catalog,
  category,
  choices,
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
  const { compact } = useContext(TvLayoutContext);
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
  const [settingsFocusTag, setSettingsFocusTag] = useState<number>();
  const setSettingsButton = useCallback(
    (button: ComponentRef<typeof View> | null) => {
      setSettingsFocusTag(
        button ? (findNodeHandle(button) ?? undefined) : undefined,
      );
    },
    [],
  );
  const rowHeight = Math.round((compact ? 45 : 52) * scale);
  const entryKey =
    entryFocus && entry.category === category ? entry.id : undefined;
  return (
    <TVFocusGuideView
      autoFocus
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={[styles.panel, { backgroundColor: tvPanelBackground[background] }]}
    >
      <View style={[styles.header, compact && styles.compactHeader]}>
        <View style={styles.headerIdentity}>
          <Text style={[styles.brand, { fontSize: 12 * scale }]}>静看 TV</Text>
          <Text
            numberOfLines={1}
            style={[
              styles.headerTitle,
              { fontSize: (compact ? 21 : 25) * scale },
            ]}
          >
            电视频道
          </Text>
        </View>
        <Text
          numberOfLines={1}
          style={[styles.headerHint, { fontSize: 12 * scale }]}
        >
          {rows.length} 个频道
        </Text>
      </View>
      <View
        style={styles.body}
        onLayout={({ nativeEvent }) =>
          setChannelListHeight(Math.max(0, nativeEvent.layout.height - 20))
        }
      >
        {channelListHeight > 0 && (
          <>
            <TVFocusGuideView
              autoFocus
              onFocusEnter={() => setOrderSnapshot(null)}
              style={[
                styles.categories,
                { width: Math.round((compact ? 105 : 120) * scale) },
              ]}
            >
              <TvTextScaleContext.Provider value={scale}>
                <ScrollView
                  style={styles.list}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.categoryList}
                >
                  {choices.map((choice) => (
                    <TvButton
                      key={choice}
                      title={
                        choice === "favorites"
                          ? "收藏"
                          : choice === "international"
                            ? "国际频道"
                            : choice.slice(6)
                      }
                      active={category === choice}
                      nextFocusLeft={settingsFocusTag}
                      preferred={
                        entryFocus && !entry.id && entry.category === choice
                      }
                      onFocus={() => {
                        setEntryFocus(false);
                        onActivity();
                        onCategory(choice);
                      }}
                      onPress={() => {
                        setEntryFocus(false);
                        onActivity();
                        onCategory(choice);
                      }}
                      style={[
                        styles.categoryButton,
                        { minHeight: Math.round(35 * scale) },
                      ]}
                    />
                  ))}
                </ScrollView>
                <View style={styles.settingsEntry}>
                  <TvButton
                    title="搜索"
                    nextFocusLeft={settingsFocusTag}
                    preferred={searchPreferred}
                    onFocus={() => {
                      setSearchPreferred(false);
                      setEntryFocus(false);
                      onActivity();
                    }}
                    onPress={onSearch}
                    style={[
                      styles.categoryButton,
                      { minHeight: Math.round(35 * scale) },
                    ]}
                  />
                  <TvButton
                    title="设置"
                    buttonRef={setSettingsButton}
                    onFocus={onActivity}
                    onPress={onSettings}
                    style={[
                      styles.categoryButton,
                      { minHeight: Math.round(35 * scale) },
                    ]}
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
                  <Text style={[styles.emptyTitle, { fontSize: 19 * scale }]}>
                    {hideUnavailable && categoryRows.length > 0
                      ? "本分类频道暂不可用"
                      : "暂无频道"}
                  </Text>
                </View>
              )}
            </TVFocusGuideView>
          </>
        )}
      </View>
      <View style={[styles.footer, compact && styles.compactFooter]}>
        <Text style={styles.footerText}>方向键 浏览</Text>
        <Text style={styles.footerText}>OK 播放</Text>
        <Text style={styles.footerText}>长按 OK 收藏</Text>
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
                { fontSize: 19 * scale },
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
  headerIdentity: { gap: 4 },
  brand: { color: tvColors.accent, fontWeight: "700", letterSpacing: 2 },
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    flexShrink: 0,
    columnGap: 18,
    rowGap: 3,
    paddingHorizontal: 17,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderColor: tvColors.subtleBorder,
  },
  footerText: { color: tvColors.secondary, fontSize: 12 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 17,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: tvColors.subtleBorder,
  },
  headerTitle: { color: tvColors.text, fontWeight: "700", flexShrink: 0 },
  headerHint: {
    color: tvColors.accent,
    flexShrink: 1,
    textAlign: "right",
    backgroundColor: tvColors.selected,
    borderRadius: 9,
    overflow: "hidden",
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  compactHeader: { paddingVertical: 6 },
  compactFooter: { paddingVertical: 5 },
  body: { flex: 1, minHeight: 0, flexDirection: "row" },
  list: { flex: 1, minHeight: 0 },
  categories: {
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: tvColors.subtleBorder,
  },
  categoryList: { gap: 1 },
  categoryButton: { paddingHorizontal: 7, paddingVertical: 4 },
  settingsEntry: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: tvColors.subtleBorder,
    paddingTop: 4,
    marginTop: 4,
  },
  channelColumn: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  channel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "transparent",
  },
  focused: { backgroundColor: tvColors.focus },
  focusedText: { color: tvColors.ink, textShadowRadius: 0 },
  number: {
    color: tvColors.secondary,
    minWidth: 24,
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
});
