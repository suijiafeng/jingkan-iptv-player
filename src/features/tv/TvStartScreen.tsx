import { createTvStyles } from "./tvTheme";
import { useContext } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { routeQuality } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import { radii } from "../../theme";
import {
  TvButton,
  TvDialog,
  TvLayoutContext,
  TvTextScaleContext,
} from "./TvUi";

const tvBrandIcon = require("../../../assets/tv-icon.png");

export function TvStartScreen({ onAdd }: { onAdd: () => void }) {
  const styles = useStyles();
  const { x, y, compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const markSize = Math.round((compact ? 56 : 68) * scale);
  return (
    <View style={[styles.screen, { paddingHorizontal: x, paddingVertical: y }]}>
      <View style={[styles.intro, { gap: compact ? 10 : 14 }]}>
        <Image
          accessible={false}
          source={tvBrandIcon}
          style={[
            styles.mark,
            {
              width: markSize,
              height: markSize,
              borderRadius: Math.round(markSize * 0.24),
            },
          ]}
        />
        <Text
          accessibilityRole="header"
          style={[styles.heading, { fontSize: (compact ? 32 : 44) * scale }]}
        >
          静看 TV
        </Text>
        <Text style={[styles.hint, { fontSize: (compact ? 16 : 20) * scale }]}>
          用手机扫码，或在电视上输入订阅地址
        </Text>
        <TvButton
          title="添加来源"
          preferred
          compactAction
          style={styles.add}
          onPress={onAdd}
        />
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
  const actionSize = { minWidth: 104 * scale };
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
            { fontSize: (compact ? 24 : 32) * scale },
          ]}
        >
          {channel || "当前频道"}
        </Text>
        <Text
          accessibilityLiveRegion="polite"
          style={[
            styles.failureMessage,
            { fontSize: (compact ? 16 : 18) * scale },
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
  intro: { maxWidth: "100%", alignItems: "center" },
  mark: {
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: tvColors.subtleBorder,
    marginBottom: 4,
  },
  heading: { color: tvColors.text, fontWeight: "600" },
  hint: { color: tvColors.secondary, textAlign: "center" },
  add: { alignSelf: "center", minWidth: 144, marginTop: 8 },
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
