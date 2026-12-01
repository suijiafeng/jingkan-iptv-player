import { useContext } from "react";
import { StyleSheet, Text, View } from "react-native";
import { qualityName } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import {
  TvButton,
  TvDialog,
  TvLayoutContext,
  TvTextScaleContext,
  tvColors,
} from "./TvUi";

export function TvStartScreen({ onAdd }: { onAdd: () => void }) {
  const { x, y, compact, availableWidth } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const showArt = availableWidth >= 560;
  return (
    <View style={[styles.screen, { paddingHorizontal: x, paddingVertical: y }]}>
      <View style={[styles.composition, { gap: compact ? 28 : 64 }]}>
        <View style={[styles.intro, { gap: compact ? 10 : 15 }]}>
          <View style={styles.brandLine}>
            <View style={styles.brandMark} />
            <Text style={[styles.brand, { fontSize: 15 * scale }]}>
              静看 TV
            </Text>
          </View>
          <Text
            accessibilityRole="header"
            style={[styles.heading, { fontSize: (compact ? 32 : 48) * scale }]}
          >
            你的电视频道
          </Text>
          <Text
            style={[styles.hint, { fontSize: (compact ? 15 : 18) * scale }]}
          >
            导入 M3U 或 TXT 节目单，用遥控器选台。
          </Text>
          <TvButton
            title="添加播放源"
            preferred
            compactAction
            style={styles.startButton}
            onPress={onAdd}
          />
        </View>
        {showArt && (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[styles.illustration, { width: compact ? 200 : 320 }]}
          >
            <View style={styles.display}>
              <View style={styles.displayCanvas}>
                <View style={styles.displaySidebar}>
                  <View style={styles.shortLine} />
                  <View style={styles.shortLine} />
                  <View style={styles.shortLine} />
                </View>
                <View style={styles.channelStack}>
                  <View style={[styles.channel, styles.currentChannel]}>
                    <View style={styles.signal} />
                    <View style={styles.currentLine} />
                  </View>
                  <View style={styles.channel}>
                    <View style={styles.longLine} />
                  </View>
                  <View style={styles.channel}>
                    <View style={styles.shortLine} />
                  </View>
                </View>
              </View>
            </View>
            <View style={styles.stem} />
            <View style={styles.stand} />
          </View>
        )}
      </View>
    </View>
  );
}

export function TvPlaybackFailure({
  channel,
  onRetry,
  onChoose,
  onSwitchRoute,
}: {
  channel: string;
  onRetry: () => void;
  onChoose: () => void;
  onSwitchRoute?: () => void;
}) {
  const { x, y, compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  return (
    <View
      style={[
        styles.failureScreen,
        { paddingHorizontal: x, paddingVertical: y },
      ]}
      testID="tv-playback-failure"
    >
      <View style={[styles.failureContent, { gap: compact ? 10 : 15 }]}>
        <View style={styles.brandLine}>
          <View style={styles.failureMark} />
          <Text
            numberOfLines={1}
            style={[styles.channelName, { fontSize: 15 * scale }]}
          >
            {channel}
          </Text>
        </View>
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[styles.heading, { fontSize: (compact ? 27 : 36) * scale }]}
        >
          当前频道暂时无法播放
        </Text>
        <View style={[styles.failureActions, { marginTop: compact ? 5 : 11 }]}>
          <TvButton
            title="重试播放"
            preferred={!onSwitchRoute}
            compactAction
            style={styles.startButton}
            onPress={onRetry}
          />
          {onSwitchRoute && (
            <TvButton
              title="换线路"
              preferred
              compactAction
              style={styles.secondaryButton}
              onPress={onSwitchRoute}
            />
          )}
          <TvButton
            title="选择其他频道"
            compactAction
            style={styles.secondaryButton}
            onPress={onChoose}
          />
        </View>
      </View>
    </View>
  );
}

export function TvRoutePicker({
  channel,
  routes,
  onSelect,
  onCancel,
}: {
  channel: string;
  routes: Channel[];
  onSelect: (route: Channel) => void;
  onCancel: () => void;
}) {
  const scale = useContext(TvTextScaleContext);
  return (
    <TvDialog
      title="选择备用线路"
      actions={<TvButton compactAction title="返回" onPress={onCancel} />}
    >
      <View testID="tv-route-picker" style={styles.routeList}>
        <Text
          numberOfLines={1}
          style={[styles.channelName, { fontSize: 15 * scale }]}
        >
          {channel}
        </Text>
        {routes.map((route, index) => (
          <TvButton
            key={route.id}
            preferred={index === 0}
            title={`备用线路 ${index + 1}`}
            subtitle={route.sourceName || undefined}
            detail={qualityName(route)}
            style={styles.routeButton}
            onPress={() => onSelect(route)}
          />
        ))}
      </View>
    </TvDialog>
  );
}

const styles = StyleSheet.create({
  routeList: { gap: 5 },
  routeButton: { backgroundColor: tvColors.sidebar },
  screen: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  composition: {
    width: "100%",
    maxWidth: 852,
    flexDirection: "row",
    alignItems: "center",
  },
  intro: { flex: 1, minWidth: 0 },
  brandLine: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: { width: 18, height: 3, backgroundColor: tvColors.accent },
  brand: { color: tvColors.accent, fontWeight: "700", letterSpacing: 1 },
  heading: { color: tvColors.text, fontWeight: "700" },
  hint: { color: tvColors.secondary },
  startButton: {
    alignSelf: "flex-start",
    minWidth: 124,
    minHeight: 47,
    backgroundColor: tvColors.selected,
    borderColor: "#497575",
  },
  secondaryButton: {
    alignSelf: "flex-start",
    minHeight: 47,
    borderColor: tvColors.border,
  },
  illustration: { alignItems: "center" },
  display: {
    width: "100%",
    aspectRatio: 1.65,
    padding: 8,
    borderRadius: 12,
    borderColor: "#48687e",
    borderWidth: 1,
    backgroundColor: tvColors.sidebar,
  },
  displayCanvas: {
    flex: 1,
    flexDirection: "row",
    borderRadius: 5,
    backgroundColor: "#0c1622",
  },
  displaySidebar: {
    width: "28%",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 10,
    borderRightWidth: 1,
    borderRightColor: tvColors.subtleBorder,
  },
  channelStack: { flex: 1, padding: 12, gap: 7, justifyContent: "center" },
  channel: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 8,
    borderRadius: 3,
    backgroundColor: tvColors.panel,
  },
  currentChannel: { backgroundColor: tvColors.selected },
  signal: { width: 5, height: 5, backgroundColor: tvColors.accent },
  shortLine: { width: "62%", height: 2, backgroundColor: "#3d5b6c" },
  longLine: { width: "81%", height: 2, backgroundColor: "#476475" },
  currentLine: { width: "53%", height: 2, backgroundColor: tvColors.accent },
  stem: { width: "10%", height: 11, backgroundColor: tvColors.border },
  stand: { width: "31%", height: 2, backgroundColor: "#48687e" },
  failureScreen: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: tvColors.background,
  },
  failureContent: { width: "100%", maxWidth: 518 },
  failureMark: { width: 18, height: 3, backgroundColor: tvColors.warning },
  channelName: { color: tvColors.secondary, flexShrink: 1 },
  failureActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: tvColors.subtleBorder,
    paddingTop: 16,
  },
});
