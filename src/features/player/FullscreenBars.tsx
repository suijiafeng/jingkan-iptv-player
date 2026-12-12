import { t } from "../../i18n/core";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { darkColors as colors, type } from "../../theme";
import { MediaStatus, OverlayButton } from "./overlayWidgets";
import { ChevronLeftIcon, ClockIcon, ExitFullscreenIcon, MenuIcon } from "./playerIcons";
import type { SessionProps } from "./ChannelSession";
import type { SessionView } from "./useChannelSession";

/**
 * 仅用于全屏。顶栏依次放返回、标题，然后是右侧控件组中的来源按钮
 * （位于线路浮层上方）和收藏。底栏放时间轴或直播标记，右侧控件组
 * 先放音量，再放纯音频、退出横屏和频道列表。播放/暂停位于画面中央；
 * 纵向拖动左侧调亮度，右侧调音量。
 */
export function FullscreenBars({
  view,
  session: props,
}: {
  view: SessionView;
  session: SessionProps;
}) {
  const {
    insets,
    media,
    setScrubbing,
    controlsVisible,
    title,
    sourceButton,
    favoriteButton,
  } = view;
  return (
    <>
      <View
        testID="fullscreen-controls"
        style={
          props.fullscreen && controlsVisible
            ? [
                styles.fullscreenTop,
                {
                  top: insets.top,
                  left: insets.left,
                  right: insets.right,
                },
              ]
            : styles.hidden
        }
      >
        <OverlayButton
          label={t("player.exitFullscreen")}
          icon={<ChevronLeftIcon size={20} />}
          accessibilityLabel={t("player.exitFullscreen")}
          variant="quiet"
          onPress={props.onToggleFullscreen}
        />
        <View style={styles.flex}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        </View>
        {/* 来源放在右侧控件组的最前面。 */}
        {props.fullscreen && sourceButton}
        {props.fullscreen && favoriteButton}
        {props.fullscreen && props.onOpenSleepTimer && (
          <OverlayButton
            label={t("sleep.title")}
            icon={<ClockIcon color={props.sleepDeadline ? colors.accent : colors.text} />}
            variant="quiet"
            onPress={props.onOpenSleepTimer}
          />
        )}
        {/* 与竖屏一样，将收听/观看按钮放在右上角。 */}
        {props.fullscreen && view.audioButton}
      </View>
      {props.fullscreen && controlsVisible && (
        <View
          testID="fullscreen-bottom-controls"
          style={[
            styles.fullscreenBottom,
            {
              bottom: insets.bottom,
              left: insets.left,
              right: insets.right,
            },
          ]}
        >
          <View style={styles.row}>
            <View style={styles.flex}>
              <MediaStatus media={media} onScrubbingChange={setScrubbing} />
            </View>
            {/* 音量放在右侧控件组的最前面。 */}
            {view.muteButton}
            <OverlayButton
              label={t("player.exitLandscape")}
              icon={<ExitFullscreenIcon size={20} />}
              accessibilityLabel={t("player.exitLandscape")}
              variant="quiet"
              onPress={props.onToggleFullscreen}
            />
            <OverlayButton
              label={t("player.channels.title")}
              icon={<MenuIcon />}
              accessibilityLabel={t("player.channels.title")}
              variant="quiet"
              onPress={props.onOpenSheet}
            />
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  hidden: { display: "none" },
  // 控制栏位于会话绘制的渐变遮罩上，不另设面板背景。
  fullscreenTop: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  fullscreenBottom: {
    position: "absolute",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  title: {
    ...type.heading,
    color: colors.text,
  },
});
