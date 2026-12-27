import { groupLabel } from "../domain/channelLabels";
import { t } from "../i18n/core";
import React, { useCallback, useEffect, useRef } from "react";
import { Pressable, ScrollView, Text, type ViewStyle } from "react-native";
import { controls, createThemedStyles, radii, sizes, type } from "../theme";
import { mobileColors } from "../mobileTheme";

interface Props {
  groups: string[];
  selected: string | null;
  onChange: (group: string | null) => void;
  buttonStyle?: ViewStyle;
  testID?: string;
}

const ALL_KEY = "scope:all";
const groupKey = (name: string) => `group:${name}`;

/** 第一项只清除节目单分组筛选。 */
export function GroupTabs({
  groups,
  selected,
  onChange,
  buttonStyle,
  testID = "group-tabs",
}: Props) {
  const styles = useGroupStyles();
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);
  const viewport = useRef(0);
  const contentWidth = useRef(0);
  const offset = useRef(0);
  const positions = useRef(new Map<string, { x: number; width: number }>());
  const pendingReveal = useRef(true);
  const selectedIndex = selected === null ? -1 : groups.indexOf(selected);
  const selectedKey =
    selected === null
      ? ALL_KEY
      : selectedIndex >= 0
        ? groupKey(selected)
        : null;
  const revealSelected = useCallback(() => {
    if (!pendingReveal.current || selectedKey === null) return;
    const item = positions.current.get(selectedKey);
    if (!item || viewport.current <= 0 || contentWidth.current <= 0) return;
    pendingReveal.current = false;
    let next = offset.current;
    if (item.width >= viewport.current || item.x < next) next = item.x;
    else if (item.x + item.width > next + viewport.current)
      next = item.x + item.width - viewport.current;
    next = Math.max(0, Math.min(next, contentWidth.current - viewport.current));
    if (Math.abs(next - offset.current) > 1) {
      offset.current = next;
      scroller.current?.scrollTo({ x: next, animated: false });
    }
  }, [selectedKey]);
  useEffect(() => {
    pendingReveal.current = true;
    revealSelected();
  }, [revealSelected, selectedIndex]);

  if (!groups.length) return null;
  const items = [
    {
      key: ALL_KEY,
      label: t("filter.all"),
      testID: `${testID}-all`,
      selected: selected === null,
      onPress: () => {
        if (selected !== null) onChange(null);
      },
    },
    ...groups.map((name, index) => ({
      key: groupKey(name),
      label: name === "全部" ? t("filter.allGroups") : groupLabel(name),
      testID: `${testID}-item-${index}`,
      selected: selected === name,
      onPress: () => {
        if (selected !== name) onChange(name);
      },
    })),
  ];
  return (
    <ScrollView
      ref={scroller}
      testID={testID}
      horizontal
      style={styles.scroller}
      contentContainerStyle={styles.content}
      // 标签本身已表明这一行可滚动，再加滚动条只会干扰。
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      onLayout={({ nativeEvent }) => {
        if (viewport.current !== nativeEvent.layout.width) {
          viewport.current = nativeEvent.layout.width;
          pendingReveal.current = true;
        }
        revealSelected();
      }}
      onContentSizeChange={(width) => {
        if (contentWidth.current !== width) {
          contentWidth.current = width;
          pendingReveal.current = true;
        }
        revealSelected();
      }}
      onScroll={({ nativeEvent }) => {
        offset.current = nativeEvent.contentOffset.x;
      }}
      scrollEventThrottle={32}
    >
      {items.map((item) => (
        <Pressable
          key={item.key}
          testID={item.testID}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          accessibilityState={{ selected: item.selected }}
          onPress={item.onPress}
          style={({ pressed }) => [
            styles.item,
            item.selected && styles.selected,
            buttonStyle,
            pressed && styles.pressed,
          ]}
          onLayout={({ nativeEvent }) => {
            const { x, width } = nativeEvent.layout;
            const previous = positions.current.get(item.key);
            positions.current.set(item.key, { x, width });
            if (
              item.key === selectedKey &&
              (previous?.x !== x || previous?.width !== width)
            )
              pendingReveal.current = true;
            revealSelected();
          }}
        >
          <Text style={[styles.label, item.selected && styles.selectedLabel]}>
            {item.label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const useGroupStyles = createThemedStyles(({ colors, mode }) => ({
  scroller: { flexGrow: 0, flexShrink: 0 },
  content: { gap: 8, paddingBottom: 2 },
  item: {
    minHeight: sizes.chip,
    borderRadius: radii.sm,
    backgroundColor: mobileColors[mode].chipBg,
    paddingHorizontal: 13,
    paddingVertical: 5,
    justifyContent: "center",
    alignItems: "center",
  },
  selected: { backgroundColor: colors.accentSoft },
  label: { ...type.chip, color: colors.secondary },
  selectedLabel: { color: colors.accent, fontWeight: "600" },
  pressed: { opacity: controls.pressedOpacity },
}));
