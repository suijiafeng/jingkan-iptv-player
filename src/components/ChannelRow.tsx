import { useLanguage } from "../i18n/react";
import { t } from "../i18n/core";
import { memo, useMemo, useRef } from "react";
import {
  View,
  Alert,
  Image,
  Text,
  Pressable,
  useWindowDimensions,
} from "react-native";
import { Channel } from "../domain/types";
import { channelTitle, displayGroups } from "../domain/channelLabels";
import { createThemedStyles, useTheme, controls, sizes, type } from "../theme";
import { mobileColors } from "../mobileTheme";
import { ChannelLogo } from "./ChannelLogo";
import { isChannelUnavailable } from "../domain/channelAvailability";
import { useAvailabilityNow } from "../lib/useAvailabilityNow";

const starOutlineIcon = require("../../assets/tv-icons/star.png");
const starFilledIcon = require("../../assets/tv-icons/star-filled.png");

/** 行间距，由列表作为分隔条或内容间距加入。 */
export const CHANNEL_ROW_GAP = 4;

/** 频道列表行间 1px 内缩分割线，保持与 CHANNEL_ROW_GAP 一致的高度。 */
export function ChannelRowSeparator() {
  const rowStyles = useRowStyles();
  return (
    <View style={rowStyles.separator}>
      <View style={rowStyles.divider} />
    </View>
  );
}

/**
 * 所有行高度一致，列表可通过 getItemLayout 直接计算位置，
 * 无须先渲染和测量。否则快速滑动会超过测量进度，出现空白。
 * 内容包括上下各 8dp 留白、一行频道名、2dp 间隔及一行可选说明；
 * 文本行随字体缩放增高。
 */
export function channelRowHeight(fontScale: number): number {
  const lines =
    (type.rowTitle.lineHeight + type.caption.lineHeight) * fontScale;
  return Math.max(sizes.row, Math.ceil(16 + 2 + lines));
}

/** 行高为 rowHeight、行间距为 CHANNEL_ROW_GAP 时，第 `index` 行的偏移。 */
export function channelRowLayout(
  rowHeight: number,
  index: number,
  leading = 0,
): { length: number; offset: number; index: number } {
  return {
    length: rowHeight,
    offset: leading + index * (rowHeight + CHANNEL_ROW_GAP),
    index,
  };
}
/**
 * 使用记忆化：超过一万行时，父组件每次更新都会导致列表重新渲染单元格，
 * 因此调用方应传入引用稳定、以频道为参数的处理函数。
 */
export const ChannelRow = memo(function ChannelRow({
  channel,
  onPlay,
  onFavorite,
  current = false,
  favoritesTab = false,
  onRemoveRecent,
  recentBusy = false,
  artworkEnabled = false,
  hiddenGroup = null,
}: {
  channel: Channel;
  onPlay: (channel: Channel) => void;
  onFavorite: (channel: Channel) => void;
  current?: boolean;
  favoritesTab?: boolean;
  onRemoveRecent?: (channel: Channel) => void;
  recentBusy?: boolean;
  artworkEnabled?: boolean;
  /** 当前列表已按此分组筛选，说明文字中不再重复它。 */
  hiddenGroup?: string | null;
}) {
  const { styles, colors } = useTheme();
  const rowStyles = useRowStyles();
  useLanguage();
  const pressCanceled = useRef(false);
  const pressOrigin = useRef({ x: 0, y: 0 });
  const beginPress = (event: {
    nativeEvent: { pageX: number; pageY: number };
  }) => {
    pressCanceled.current = false;
    pressOrigin.current = {
      x: event.nativeEvent.pageX,
      y: event.nativeEvent.pageY,
    };
  };
  const movePress = (event: {
    nativeEvent: { pageX: number; pageY: number };
  }) => {
    if (
      Math.hypot(
        event.nativeEvent.pageX - pressOrigin.current.x,
        event.nativeEvent.pageY - pressOrigin.current.y,
      ) > 10
    )
      pressCanceled.current = true;
  };
  const { title, tags } = channelTitle(channel.name);
  const availabilityEvidence = useMemo(() => [channel], [channel]);
  const availabilityNow = useAvailabilityNow(availabilityEvidence);
  const unreachable =
    channel.active && isChannelUnavailable(channel, availabilityNow);
  const spokenLabels = [
    ...tags,
    ...(unreachable ? [t("channel.unreachable")] : []),
  ];
  const { fontScale } = useWindowDimensions();
  const rowHeight = channelRowHeight(fontScale);
  const playbackDisabled = !channel.active;
  const caption = favoritesTab
    ? unreachable
      ? t("playlist.check.temporarilyUnavailable")
      : ""
    : channel.active
      ? [displayGroups(channel.groupName, hiddenGroup), ...spokenLabels]
          .filter(Boolean)
          .join(t("common.listSeparator"))
      : t("channel.removed");
  const showRecentActions = () => {
    if (!onRemoveRecent || recentBusy) return;
    Alert.alert(
      title,
      t("history.removeEntryDescription"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("history.removeEntry"),
          style: "destructive",
          onPress: () => onRemoveRecent(channel),
        },
      ],
      { cancelable: true },
    );
  };
  return (
    <View
      style={[
        rowStyles.row,
        current && rowStyles.currentRow,
        { height: rowHeight },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}${current ? t("player.currentChannelSuffix") : ""}${spokenLabels.length ? `${t("common.clauseSeparator")}${spokenLabels.join(t("common.listSeparator"))}` : ""}${t("common.clauseSeparator")}${channel.active ? t("player.play") : t("channel.removed")}`}
        accessibilityActions={
          onRemoveRecent && !recentBusy
            ? [
                {
                  name: "delete",
                  label: t("history.deleteEntry", { channelName: title }),
                },
              ]
            : undefined
        }
        onAccessibilityAction={({ nativeEvent }) => {
          if (
            nativeEvent.actionName === "delete" &&
            onRemoveRecent &&
            !recentBusy
          )
            showRecentActions();
        }}
        accessibilityState={{ disabled: playbackDisabled, selected: current }}
        onPressIn={beginPress}
        onTouchMove={movePress}
        onPointerMove={movePress}
        onLongPress={
          onRemoveRecent && !recentBusy
            ? () => {
                if (pressCanceled.current) return;
                pressCanceled.current = true;
                showRecentActions();
              }
            : undefined
        }
        delayLongPress={500}
        onPress={() => {
          if (!pressCanceled.current) onPlay(channel);
        }}
        disabled={playbackDisabled}
        style={({ pressed }) => [
          rowStyles.main,
          pressed && { opacity: controls.pressedOpacity },
        ]}
      >
        {!favoritesTab && artworkEnabled && (
          <View style={unreachable && rowStyles.unreachableLogo}>
            <ChannelLogo
              uri={channel.logoUrl}
              title={title}
              enabled
              size={sizes.logo}
            />
          </View>
        )}
        <View style={rowStyles.text}>
          <Text
            numberOfLines={1}
            style={[
              rowStyles.title,
              unreachable && rowStyles.unreachableTitle,
              current && rowStyles.currentTitle,
            ]}
          >
            {title}
          </Text>
          {/* 不显示来源名称：这一行代表逻辑频道，
              实际播放的来源会在开始播放时选择。 */}
          {!!caption && (
            <Text numberOfLines={1} style={styles.caption}>
              {caption}
            </Text>
          )}
        </View>
        {favoritesTab && unreachable && (
          <Text style={[styles.muted, { color: colors.accent }]}>
            {t("player.retry")}
          </Text>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(
          channel.favorite ? "favorite.removeNamed" : "favorite.addNamed",
          { channelName: title },
        )}
        accessibilityState={{ selected: channel.favorite }}
        onPressIn={beginPress}
        onTouchMove={movePress}
        onPointerMove={movePress}
        onPress={() => {
          if (!pressCanceled.current) onFavorite(channel);
        }}
        style={({ pressed }) => [
          rowStyles.star,
          pressed && { backgroundColor: colors.raised },
        ]}
      >
        <Image
          accessible={false}
          source={channel.favorite ? starFilledIcon : starOutlineIcon}
          style={[
            rowStyles.starIcon,
            channel.favorite && rowStyles.starOn,
          ]}
        />
      </Pressable>
    </View>
  );
});
const useRowStyles = createThemedStyles(({ colors, mode }) => ({
  // 不自带背景；行直接放在页面和播放器面板上。
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 12,
    paddingRight: 4,
    overflow: "hidden",
  },
  text: { flex: 1, gap: 2 },
  currentRow: {
    backgroundColor: colors.accentSoft,
    borderRadius: controls.radius,
  },
  title: { ...type.rowTitle, color: colors.text, flexShrink: 1 },
  currentTitle: { color: colors.accent, fontWeight: "600" },
  main: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  // 检测未连通的频道仍可点按重试，说明文字保留完整对比度。
  unreachableLogo: { opacity: 0.5 },
  unreachableTitle: { color: colors.muted },
  starIcon: {
    width: 18,
    height: 18,
    tintColor: mobileColors[mode].starOutline,
  },
  starOn: { tintColor: colors.accent },
  star: {
    minWidth: sizes.touch,
    minHeight: sizes.touch,
    borderRadius: controls.radius,
    alignItems: "center",
    justifyContent: "center",
  },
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
