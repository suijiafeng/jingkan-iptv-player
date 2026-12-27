import { useMemo, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { BACK_TITLE_INSET, BackBar } from "../../components/ui";
import { t } from "../../i18n/core";
import { controls, createThemedStyles, sizes } from "../../theme";
import type { SettingsNavigation } from "../settings/useSettingsNavigation";
import type { ListTab, Tab } from "./ChannelListParts";

const tabs = [
  ["all", "navigation.channels"],
  ["favorites", "navigation.favorites"],
  ["recent", "navigation.recent"],
] as const;

export function adjacentTab(tab: ListTab, dx: number): ListTab | undefined {
  const index = tabs.findIndex(([key]) => key === tab);
  return tabs[index + (dx < 0 ? 1 : -1)]?.[0];
}

export function ChannelTabs({
  tab,
  onChange,
  settings,
}: {
  tab: ListTab;
  onChange: (key: Tab) => void;
  settings: SettingsNavigation;
}) {
  const styles = useStyles();
  const { visible, width, progress, close } = settings;
  const [labelWidth, setLabelWidth] = useState(0);
  // 测量文字而非点击区，语言和系统字号变化时仍能准确对齐。
  const travel = Math.max(
    0,
    width - 2 * styles.bar.paddingHorizontal - BACK_TITLE_INSET - labelWidth,
  );
  const motion = useMemo(
    () => ({
      titleX: progress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, -travel],
      }),
      tabs: progress.interpolate({
        inputRange: [0, 0.49, 1],
        outputRange: [1, 0, 0],
      }),
      arrow: progress.interpolate({
        inputRange: [0, 0.54, 1],
        outputRange: [0, 0, 1],
      }),
    }),
    [progress, travel],
  );
  return (
    <View style={styles.bar}>
      <Animated.View
        accessibilityRole="tablist"
        pointerEvents={visible ? "none" : "auto"}
        accessibilityElementsHidden={visible}
        importantForAccessibility={visible ? "no-hide-descendants" : "auto"}
        style={[styles.tabs, { opacity: motion.tabs }]}
      >
        {tabs.map(([key, label]) => {
          const selected = tab === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={t(label)}
              onPress={() => onChange(key)}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[styles.label, selected && styles.selected]}
              >
                {t(label)}
              </Text>
              {selected && <View style={styles.indicator} />}
            </Pressable>
          );
        })}
      </Animated.View>
      {visible && (
        <Animated.View style={[styles.backBar, { opacity: motion.arrow }]}>
          <BackBar onBack={close} />
        </Animated.View>
      )}
      <Animated.View
        style={[styles.entry, { transform: [{ translateX: motion.titleX }] }]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityHint={visible ? t("common.back") : undefined}
          onPress={visible ? close : () => onChange("settings")}
          style={({ pressed }) => [styles.settings, pressed && styles.pressed]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            onLayout={({ nativeEvent }) =>
              setLabelWidth(nativeEvent.layout.width)
            }
            style={styles.link}
          >
            {t("navigation.settings")}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

// 让首个标签的文字与搜索框左边缘对齐，点击区仍向两侧延伸。
const tabPadding = 6;

const useStyles = createThemedStyles(({ colors, styles }) => ({
  bar: {
    ...styles.navigationBar,
    justifyContent: "space-between",
    gap: 12,
  },
  tabs: {
    flexDirection: "row",
    flexShrink: 1,
    marginHorizontal: -tabPadding,
    gap: 12,
  },
  item: {
    minHeight: sizes.touch,
    minWidth: sizes.touch,
    paddingHorizontal: tabPadding,
    flexShrink: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  label: { ...styles.navigationLabel, color: colors.muted },
  selected: { color: colors.accent },
  indicator: {
    position: "absolute",
    bottom: 2,
    height: 3,
    width: 18,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  backBar: { ...StyleSheet.absoluteFill, justifyContent: "center" },
  entry: { maxWidth: "25%" },
  settings: {
    minHeight: sizes.touch,
    minWidth: sizes.touch,
    justifyContent: "center",
    alignItems: "flex-end",
  },
  link: { ...styles.navigationLabel, color: colors.secondary },
  pressed: { opacity: controls.pressedOpacity },
}));
