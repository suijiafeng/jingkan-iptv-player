import { createTvStyles } from "./tvTheme";
import { useContext } from "react";
import { StyleSheet, Text, View } from "react-native";
import { routeQuality } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import {
  TvButton,
  TvDialog,
  TvLayoutContext,
  TvTextScaleContext,
} from "./TvUi";

export function TvStartScreen({ onAdd }: { onAdd: () => void }) {
  const styles = useStyles();
  const { x, y, compact, availableWidth } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const showArt = availableWidth >= 560;
  return (
    <View style={[styles.screen, { paddingHorizontal: x, paddingVertical: y }]}>
      <View style={[styles.composition, { gap: compact ? 24 : 64 }]}>
        <View style={[styles.intro, { gap: compact ? 8 : 16 }]}>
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
            title="添加来源"
            preferred
            compactAction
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
  const styles = useStyles();
  const { x, y, compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const actionSize = { minWidth: 102 * scale };
  return (
    <View
      style={[
        styles.failureScreen,
        { paddingHorizontal: x, paddingVertical: y },
      ]}
      testID="tv-playback-failure"
    >
      <View style={[styles.failureContent, { gap: compact ? 6 : 8 }]}>
        <Text
          accessibilityRole="header"
          numberOfLines={2}
          style={[
            styles.failureTitle,
            { fontSize: (compact ? 25 : 32) * scale },
          ]}
        >
          {channel || "当前频道"}
        </Text>
        <Text
          accessibilityLiveRegion="polite"
          style={[
            styles.failureMessage,
            { fontSize: (compact ? 15 : 17) * scale },
          ]}
        >
          暂时无法播放
        </Text>
        <View style={[styles.failureActions, { marginTop: compact ? 16 : 24 }]}>
          {onSwitchRoute && (
            <TvButton
              title="换线路"
              compactAction
              style={actionSize}
              onPress={onSwitchRoute}
            />
          )}
          <TvButton
            title="重试播放"
            preferred
            compactAction
            style={actionSize}
            onPress={onRetry}
          />
          <TvButton
            title="频道列表"
            compactAction
            style={actionSize}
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
  currentRouteId,
  status,
  onRetry,
  onSelect,
  onCancel,
}: {
  channel: string;
  routes: Channel[];
  currentRouteId?: string;
  status?: string;
  onRetry?: () => void;
  onSelect: (route: Channel) => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const firstSource = routes[0]?.sourceName;
  const showSourceNames = routes.some((route) => route.sourceName !== firstSource);
  return (
    <TvDialog
      title="换线路"
      actions={
        <>
          {onRetry && (
            <TvButton compactAction title="重试" preferred onPress={onRetry} />
          )}
          <TvButton
            compactAction
            title="返回"
            preferred={!onRetry && routes.length === 0}
            onPress={onCancel}
          />
        </>
      }
    >
      <View testID="tv-route-picker" style={styles.routeList}>
        <Text
          numberOfLines={1}
          style={[styles.channelName, { fontSize: 15 * scale }]}
        >
          {channel}
        </Text>
        {status && (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.channelName, { fontSize: 15 * scale }]}
          >
            {status}
          </Text>
        )}
        {routes.map((route, index) => {
          const current = route.id === currentRouteId;
          const quality = routeQuality(route);
          return (
            <TvButton
              key={route.id}
              preferred={current}
              active={current}
              title={`线路 ${index + 1}`}
              subtitle={showSourceNames ? route.sourceName : undefined}
              detail={current ? "当前线路" : quality}
              onPress={() => onSelect(route)}
            />
          );
        })}
      </View>
    </TvDialog>
  );
}

const useStyles = createTvStyles(({ tvColors }) => ({
  routeList: { gap: 4 },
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
  illustration: { alignItems: "center" },
  display: {
    width: "100%",
    aspectRatio: 1.65,
    padding: 8,
    borderRadius: 12,
    borderColor: tvColors.border,
    borderWidth: 1,
    backgroundColor: tvColors.sidebar,
  },
  displayCanvas: {
    flex: 1,
    flexDirection: "row",
    borderRadius: 5,
    backgroundColor: tvColors.background,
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
  shortLine: { width: "62%", height: 2, backgroundColor: tvColors.border },
  longLine: { width: "81%", height: 2, backgroundColor: tvColors.border },
  currentLine: { width: "53%", height: 2, backgroundColor: tvColors.accent },
  stem: { width: "10%", height: 11, backgroundColor: tvColors.border },
  stand: { width: "31%", height: 2, backgroundColor: tvColors.border },
  failureScreen: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: tvColors.background,
  },
  failureContent: { width: "100%", maxWidth: 560, alignItems: "center" },
  failureTitle: {
    alignSelf: "stretch",
    color: tvColors.text,
    fontWeight: "600",
    textAlign: "center",
  },
  failureMessage: { color: tvColors.secondary, textAlign: "center" },
  channelName: { color: tvColors.secondary, flexShrink: 1 },
  failureActions: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
  },
}));
