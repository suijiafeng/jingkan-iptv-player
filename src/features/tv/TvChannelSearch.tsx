import { createTvStyles, useTvTheme } from "./tvTheme";
import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  FlatList,
  Keyboard,
  Pressable,
  Text,
  TextInput,
  TVFocusGuideView,
  View,
} from "react-native";
import type { Channel } from "../../domain/types";
import { ChannelLogo } from "../../components/ChannelLogo";
import { sourceGroupKey } from "../player/sourceFailover";
import {
  channelsInScope,
  type TvCatalog,
  type TvLanguageScope,
} from "./tvCatalog";
import { searchTvChannels } from "./tvSearch";
import { visibleTvChannels } from "./tvChannelOrder";
import { TvMarqueeText } from "./TvMarqueeText";
import {
  TvButton,
  TvLayoutContext,
  TvPanelFooter,
  TvTextScaleContext,
} from "./TvUi";

interface Props {
  channels: Channel[];
  catalog: TvCatalog;
  initialScope: TvLanguageScope;
  current?: Channel;
  unavailableKeys?: ReadonlySet<string>;
  hideUnavailable?: boolean;
  onPlay: (channel: Channel) => void;
  onFavorite: (channel: Channel) => void;
  onClose: () => void;
}
export interface TvChannelSearchHandle {
  back: () => boolean;
}

const TOP_OFFSET = { x: 0, y: 0 };
const scopes: { key: TvLanguageScope; title: string }[] = [
  { key: "chinese", title: "中文频道" },
  { key: "international", title: "国际频道" },
];

export const TvChannelSearch = forwardRef<TvChannelSearchHandle, Props>(
  function TvChannelSearch(
    {
      channels,
      catalog,
      initialScope,
      current,
      unavailableKeys,
      hideUnavailable = true,
      onPlay,
      onFavorite,
      onClose,
    },
    ref,
  ) {
    const { tvColors } = useTvTheme();
    const styles = useStyles();
    const scale = useContext(TvTextScaleContext);
    const { compact } = useContext(TvLayoutContext);
    const [scope, setScope] = useState<TvLanguageScope>(initialScope);
    const [query, setQuery] = useState("");
    const [sortKeys, setSortKeys] = useState(unavailableKeys);
    const [editing, setEditing] = useState(true);
    const [keyboardVisible, setKeyboardVisible] = useState(false);
    const [inputSession, setInputSession] = useState(1);
    const [preferInput, setPreferInput] = useState(false);
    const [viewportHeight, setViewportHeight] = useState(0);
    const input = useRef<ComponentRef<typeof TextInput>>(null);
    const inputSequence = useRef(1);
    const blurFrame = useRef<number | null>(null);
    const keyboardShown = useRef(false);
    const alive = useRef(true);
    const rowHeight = Math.round((compact ? 48 : 60) * scale);
    const wholeRowsHeight = Math.floor(viewportHeight / rowHeight) * rowHeight;
    const resultsHeight =
      compact && wholeRowsHeight > 0 ? wholeRowsHeight : viewportHeight;
    const currentKey = current ? sourceGroupKey(current) : undefined;
    const hasQuery = query.trim().length > 0;
    const blockResults = editing && keyboardVisible;
    const matched = useMemo(
      () => searchTvChannels(channelsInScope(channels, scope, catalog), query),
      [channels, scope, catalog, query],
    );
    const rows = useMemo(
      () => visibleTvChannels(matched, sortKeys, hideUnavailable),
      [matched, sortKeys, hideUnavailable],
    );
    const rowState = useMemo(
      () => ({ blockResults, currentKey, unavailableKeys, scale }),
      [blockResults, currentKey, unavailableKeys, scale],
    );

    useEffect(() => {
      alive.current = true;
      const show = Keyboard.addListener("keyboardDidShow", () => {
        keyboardShown.current = true;
        setKeyboardVisible(true);
      });
      const hide = Keyboard.addListener("keyboardDidHide", () => {
        // Switching IMEs or entering hardware text can hide the soft keyboard.
        // Keep the editing session alive until explicit completion or real blur.
        keyboardShown.current = false;
        setKeyboardVisible(false);
      });
      return () => {
        alive.current = false;
        show.remove();
        hide.remove();
        if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      };
    }, []);

    useEffect(() => {
      if (!editing) return;
      const frame = requestAnimationFrame(() => {
        if (alive.current && inputSequence.current === inputSession)
          input.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }, [editing, inputSession]);

    const beginInput = () => {
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      blurFrame.current = null;
      setInputSession(++inputSequence.current);
      setPreferInput(false);
      setEditing(true);
    };
    const finishInput = (restoreInputFocus = true) => {
      ++inputSequence.current;
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      blurFrame.current = null;
      Keyboard.dismiss();
      input.current?.blur();
      keyboardShown.current = false;
      setKeyboardVisible(false);
      setPreferInput(restoreInputFocus);
      setEditing(false);
    };
    const handleBlur = (session: number) => {
      if (inputSequence.current !== session) return;
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      blurFrame.current = requestAnimationFrame(() => {
        blurFrame.current = null;
        if (
          !alive.current ||
          inputSequence.current !== session ||
          input.current?.isFocused()
        )
          return;
        ++inputSequence.current;
        setPreferInput(false);
        setEditing(false);
      });
    };

    useImperativeHandle(ref, () => ({
      back: () => {
        const visible = keyboardShown.current || Keyboard.isVisible();
        if (editing || visible) {
          finishInput();
          if (visible) return true;
          // Android may already have consumed Back to hide its IME.
        }
        onClose();
        return true;
      },
    }));

    return (
      <View style={styles.root}>
        <TVFocusGuideView
          autoFocus
          trapFocusUp
          trapFocusDown
          trapFocusLeft
          trapFocusRight
          style={[styles.content, compact && styles.compactContent]}
        >
          <View style={styles.heading}>
            {!compact && (
              <Text style={[styles.brand, { fontSize: 12 * scale }]}>
                静看 TV
              </Text>
            )}
            <Text
              style={[styles.title, { fontSize: (compact ? 20 : 24) * scale }]}
            >
              搜索频道
            </Text>
          </View>
          <View style={styles.scopeRow}>
            {scopes.map((item) => (
              <TvButton
                key={item.key}
                title={item.title}
                active={scope === item.key}
                style={[
                  styles.scopeButton,
                  compact && styles.compactScopeButton,
                ]}
                onFocus={() => setPreferInput(false)}
                onPress={() => {
                  finishInput(false);
                  setSortKeys(unavailableKeys);
                  setScope(item.key);
                }}
              />
            ))}
          </View>
          <View style={styles.inputRow}>
            {editing ? (
              <TextInput
                ref={input}
                value={query}
                onChangeText={(value) => {
                  setSortKeys(unavailableKeys);
                  setQuery(value);
                }}
                accessibilityLabel="输入频道名称"
                placeholder="输入频道名称"
                placeholderTextColor={tvColors.secondary}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={120}
                returnKeyType="done"
                style={[
                  styles.input,
                  compact && styles.compactInput,
                  styles.inputFocused,
                  { fontSize: 16 * scale },
                ]}
                onBlur={() => handleBlur(inputSession)}
                onSubmitEditing={() => {
                  if (inputSequence.current === inputSession) finishInput();
                }}
              />
            ) : (
              <TvButton
                title={query || "输入频道名称"}
                preferred={preferInput}
                style={[
                  styles.inputButton,
                  compact && styles.compactInputButton,
                ]}
                onPress={beginInput}
              />
            )}
            {query.length > 0 ? (
              <TvButton
                title="清空"
                compactAction
                style={[
                  styles.clearButton,
                  compact && styles.compactInputButton,
                ]}
                onFocus={() => setPreferInput(false)}
                onPress={() => {
                  setQuery("");
                  beginInput();
                }}
              />
            ) : null}
          </View>
          {rows.length > 0 && (
            <View style={styles.summary}>
              <Text style={[styles.secondary, { fontSize: 12 * scale }]}>
                {rows.length} 个结果
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.summaryHint, { fontSize: 12 * scale }]}
              >
                长按 OK 收藏
              </Text>
            </View>
          )}
          <View
            style={styles.viewport}
            onLayout={({ nativeEvent }) =>
              setViewportHeight(Math.max(0, nativeEvent.layout.height))
            }
          >
            {!hasQuery ? (
              <View style={styles.empty}>
                <Text style={[styles.emptyTitle, { fontSize: 18 * scale }]}>
                  输入频道名称
                </Text>
                <Text style={[styles.emptyHint, { fontSize: 14 * scale }]}>
                  用方向键选择结果，按 OK 播放
                </Text>
              </View>
            ) : !rows.length ? (
              <View style={styles.empty}>
                <Text style={[styles.emptyTitle, { fontSize: 18 * scale }]}>
                  {matched.length ? "匹配的频道暂不可用" : "没有找到相关频道"}
                </Text>
                {matched.length > 0 && (
                  <Text
                    style={[
                      styles.emptyHint,
                      { fontSize: 12 * scale, lineHeight: 20 * scale },
                    ]}
                  >
                    可在播放设置中显示暂不可用频道
                  </Text>
                )}
              </View>
            ) : viewportHeight > 0 ? (
              <TVFocusGuideView
                autoFocus
                focusable={!blockResults}
                style={styles.results}
              >
                <FlatList
                  key={JSON.stringify([scope, query])}
                  style={{
                    height: resultsHeight,
                    ...(compact ? { maxHeight: resultsHeight } : {}),
                  }}
                  data={rows}
                  extraData={rowState}
                  keyExtractor={sourceGroupKey}
                  contentOffset={TOP_OFFSET}
                  getItemLayout={(_data, index) => ({
                    length: rowHeight,
                    offset: rowHeight * index,
                    index,
                  })}
                  initialNumToRender={16}
                  maxToRenderPerBatch={16}
                  windowSize={7}
                  removeClippedSubviews={false}
                  showsVerticalScrollIndicator={false}
                  renderItem={({ item }) => (
                    <SearchRow
                      channel={item}
                      height={rowHeight}
                      editing={blockResults}
                      playing={sourceGroupKey(item) === currentKey}
                      unavailable={
                        unavailableKeys?.has(sourceGroupKey(item)) ?? false
                      }
                      onFocus={() => setPreferInput(false)}
                      onPlay={() => onPlay(item)}
                      onFavorite={() => onFavorite(item)}
                    />
                  )}
                />
              </TVFocusGuideView>
            ) : null}
          </View>
        </TVFocusGuideView>
        <TvPanelFooter action={keyboardVisible ? "收起键盘" : undefined} />
      </View>
    );
  },
);

function SearchRow({
  channel,
  height,
  editing,
  playing,
  unavailable,
  onFocus,
  onPlay,
  onFavorite,
}: {
  channel: Channel;
  height: number;
  editing: boolean;
  playing: boolean;
  unavailable: boolean;
  onFocus: () => void;
  onPlay: () => void;
  onFavorite: () => void;
}) {
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const longPressed = useRef(false);
  const stateLabel = [
    playing && !unavailable && "正在播放",
    channel.favorite && "已收藏",
    unavailable && "暂不可用",
  ]
    .filter(Boolean)
    .join("，");
  return (
    <Pressable
      focusable={!editing}
      disabled={editing}
      accessibilityRole="button"
      accessibilityLabel={[channel.name, stateLabel].filter(Boolean).join("，")}
      accessibilityHint={
        unavailable
          ? "按确定重试，长按确定切换收藏"
          : "按确定播放，长按确定切换收藏"
      }
      onFocus={onFocus}
      delayLongPress={650}
      onPressIn={() => {
        longPressed.current = false;
      }}
      onLongPress={() => {
        longPressed.current = true;
        onFavorite();
      }}
      onPress={() => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        onPlay();
      }}
      style={({ focused }) => [
        styles.row,
        { height },
        focused && styles.focused,
      ]}
    >
      {({ focused }) => (
        <View
          style={styles.rowContent}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <ChannelLogo
            uri={channel.logoUrl}
            title={channel.name}
            enabled
            showLoadingPlaceholder
            size={40 * scale}
          />
          <View style={styles.labels}>
            <TvMarqueeText
              text={channel.name}
              focused={focused}
              style={[
                styles.channelName,
                { fontSize: 18 * scale },
                unavailable && styles.secondary,
                focused && styles.focusedText,
              ]}
            />
          </View>
          {playing && !unavailable ? (
            <Text
              numberOfLines={1}
              style={[
                styles.playing,
                { fontSize: 12 * scale },
                focused && styles.focusedText,
              ]}
            >
              播放中
            </Text>
          ) : null}
          {channel.favorite ? (
            <Text style={[styles.favorite, focused && styles.focusedText]}>
              ★
            </Text>
          ) : null}
          {unavailable ? (
            <Text
              numberOfLines={1}
              style={[
                styles.unavailable,
                { fontSize: 12 * scale },
                focused && styles.focusedText,
              ]}
            >
              暂不可用
            </Text>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const useStyles = createTvStyles(
  ({ tvColors, tvFocusOutline, tvFocusSurface }) => ({
    root: { flex: 1, minWidth: 0 },
    content: {
      flex: 1,
      minHeight: 0,
      paddingTop: 16,
      paddingHorizontal: 16,
      gap: 12,
    },
    compactContent: { paddingTop: 12, paddingHorizontal: 12, gap: 8 },
    heading: { gap: 4 },
    brand: { color: tvColors.secondary, fontWeight: "500" },
    title: { color: tvColors.text, fontWeight: "600" },
    scopeRow: { flexDirection: "row", gap: 8 },
    scopeButton: { alignSelf: "flex-start", minWidth: 112 },
    compactScopeButton: { minHeight: 36, paddingVertical: 4 },
    inputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    input: {
      flex: 1,
      minWidth: 0,
      minHeight: 48,
      paddingHorizontal: 12,
      paddingVertical: 8,
      color: tvColors.text,
      borderRadius: 10,
      borderWidth: 1,
      backgroundColor: tvColors.background,
    },
    inputFocused: tvFocusOutline,
    inputButton: {
      flex: 1,
      minWidth: 0,
      minHeight: 48,
      borderWidth: 1,
      borderColor: tvColors.border,
      borderRadius: 10,
    },
    clearButton: {
      minWidth: 0,
      minHeight: 48,
      flexShrink: 0,
      alignSelf: "center",
    },
    compactInput: { minHeight: 40, paddingVertical: 4 },
    compactInputButton: { minHeight: 40, paddingVertical: 4 },
    summary: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    summaryHint: {
      color: tvColors.secondary,
      textAlign: "right",
      flexShrink: 1,
    },
    viewport: { flex: 1, minWidth: 0, minHeight: 0 },
    results: { flex: 1, minWidth: 0 },
    empty: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 8,
    },
    emptyTitle: { color: tvColors.text, textAlign: "center" },
    emptyHint: { color: tvColors.secondary, textAlign: "center" },
    row: { justifyContent: "center", paddingHorizontal: 8, borderRadius: 10 },
    rowContent: { flexDirection: "row", alignItems: "center", gap: 12 },
    labels: { flex: 1, minWidth: 0 },
    channelName: {
      color: tvColors.text,
      fontWeight: "500",
      textShadowColor: tvColors.textShadow,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 2,
    },
    secondary: { color: tvColors.secondary },
    focused: tvFocusSurface,
    focusedText: { color: tvColors.ink, textShadowRadius: 0 },
    favorite: { color: tvColors.accent, fontSize: 13 },
    unavailable: { color: tvColors.warning },
    playing: { color: tvColors.accent, flexShrink: 0 },
  }),
);
