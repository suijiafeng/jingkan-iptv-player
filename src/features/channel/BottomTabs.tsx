import { t } from "../../i18n/core";
import React from "react";
import { Pressable, Text, View } from "react-native";
import {
  ClockIcon,
  SlidersIcon,
  StarIcon,
  TvIcon,
} from "../../components/navIcons";
import {
  createThemedStyles,
  useTheme,
  controls,
  sizes,
  type,
} from "../../theme";
import type { Tab } from "./ChannelListParts";

const TABS = [
  ["all", "navigation.channels", TvIcon],
  ["favorites", "navigation.favorites", StarIcon],
  ["recent", "navigation.recent", ClockIcon],
  ["settings", "navigation.settings", SlidersIcon],
] as const;

/**
 * 应用的四个入口：短标签上方放图标；选中入口使用强调色，
 * 并在图标后方显示一块浅色底。
 */
export function BottomTabs({
  tab,
  onChange,
}: {
  tab: Tab;
  onChange: (tab: Tab) => void;
}) {
  const { colors } = useTheme();
  const tabStyles = useTabStyles();
  return (
    <View accessibilityRole="tablist" style={tabStyles.bar}>
      {TABS.map(([key, label, Icon]) => {
        const selected = tab === key;
        const tint = selected ? colors.accent : colors.muted;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityLabel={t(label)}
            accessibilityState={{ selected }}
            onPress={() => {
              if (!selected) onChange(key);
            }}
            style={({ pressed }) => [
              tabStyles.tab,
              pressed && tabStyles.pressed,
            ]}
          >
            {/* 使用不同的 key，使选中底色在创建时就存在；
                Android 在后加颜色时曾丢失圆角。 */}
            <View
              key={selected ? "selected" : "idle"}
              style={[tabStyles.iconSlot, selected && tabStyles.iconSlotOn]}
            >
              <Icon color={tint} filled={selected} size={24} />
            </View>
            <Text
              style={[
                tabStyles.label,
                { color: tint },
                selected && tabStyles.labelOn,
              ]}
            >
              {t(label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useTabStyles = createThemedStyles(({ colors }) => ({
  bar: {
    flexDirection: "row",
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 4,
    borderTopWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
  },
  tab: {
    flex: 1,
    minHeight: sizes.touch,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  pressed: { opacity: controls.pressedOpacity },
  iconSlot: {
    width: 52,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  iconSlotOn: {
    borderRadius: controls.radius,
    backgroundColor: colors.accentSoft,
  },
  label: type.tabLabel,
  labelOn: { fontWeight: "600" },
}));
