import React from "react";
import { Image, Pressable, Text, useWindowDimensions, View } from "react-native";
import { createThemedStyles, radii, useTheme, controls, type } from "../../theme";
import { mobileColors } from "../../mobileTheme";
import { Button } from "../../components/ui";

const chevronIcon = require("../../../assets/tv-icons/chevron.png");

/** 用内嵌分组表面容器与可选标题区分设置分组。 */
export function SettingSection({
  label,
  children,
}: {
  /** 上方已有内容说明分组用途时，省略此项。 */
  label?: string;
  children: React.ReactNode;
}) {
  const rowStyles = useRowStyles();
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={rowStyles.section}>
      {!!label && <Text style={rowStyles.sectionLabel}>{label}</Text>}
      <View style={rowStyles.group}>
        {items.map((child, index) => (
          <React.Fragment key={index}>
            {index > 0 && <View style={rowStyles.divider} />}
            {child}
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}

/**
 * 一行设置：标题可附状态标签，下方仅在有必要时显示说明，
 * 可选当前值，末尾是开关、文字操作或箭头。
 * 提供 onPress 时，整行都可以点击。
 */
export function SettingRow({
  title,
  icon,
  caption,
  status,
  value,
  trailing,
  onPress,
  accessibilityLabel,
  danger = false,
  dimmed = false,
  warn = false,
}: {
  title: string;
  /** 标题左侧的装饰图标，不单独响应操作或朗读。 */
  icon?: React.ReactNode;
  caption?: string;
  status?: { label: string; tone: "accent" | "muted" | "warn" };
  /** 当前值以弱化颜色显示在末尾控件之前，例如“2 份”。 */
  value?: string;
  /** 警告色说明：存在需要用户处理的事项。 */
  warn?: boolean;
  trailing?: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** 破坏性操作行，标题使用错误色。 */
  danger?: boolean;
  /** 当前不适用时淡化显示，与禁用的开关一致。 */
  dimmed?: boolean;
}) {
  const { styles } = useTheme();
  const rowStyles = useRowStyles();
  const { width, fontScale } = useWindowDimensions();
  // 控件占据大半行时，仍保持标题和状态可读。
  const stacked = width / Math.max(1, fontScale) < 340;
  const body = (
    <>
      <View style={[rowStyles.leading, stacked && rowStyles.stackedLeading]}>
        {icon && (
          <View
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={rowStyles.icon}
          >
            {icon}
          </View>
        )}
        <View style={rowStyles.text}>
          <View style={rowStyles.titleLine}>
            <Text
              style={[
                styles.body,
                rowStyles.title,
                danger && rowStyles.dangerTitle,
              ]}
            >
              {title}
            </Text>
            {status && (
              <Text style={[rowStyles.pill, rowStyles[`pill_${status.tone}`]]}>
                {status.label}
              </Text>
            )}
          </View>
          {caption && (
            <Text style={[styles.caption, warn && rowStyles.warnCaption]}>
              {caption}
            </Text>
          )}
        </View>
      </View>
      {(value || trailing) && (
        <View
          style={[rowStyles.controls, stacked && rowStyles.stackedControls]}
        >
          {value && <Text style={rowStyles.value}>{value}</Text>}
          {trailing && <View style={rowStyles.trailing}>{trailing}</View>}
        </View>
      )}
    </>
  );
  if (!onPress)
    return (
      <View
        style={[
          rowStyles.row,
          stacked && rowStyles.stackedRow,
          dimmed && rowStyles.dimmed,
        ]}
      >
        {body}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      style={({ pressed }) => [
        rowStyles.row,
        stacked && rowStyles.stackedRow,
        pressed && rowStyles.pressed,
      ]}
    >
      {body}
    </Pressable>
  );
}

/**
 * 行尾的次要操作，例如“撤销”，和对话框及表单使用同一套按钮状态。
 */
export function RowAction({
  label,
  onPress,
  danger = false,
  disabled = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Button
      compact
      secondary
      danger={danger}
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      label={label}
      onPress={onPress}
    />
  );
}

export function Chevron() {
  const rowStyles = useRowStyles();
  return (
    <Image
      accessible={false}
      source={chevronIcon}
      style={rowStyles.chevron}
    />
  );
}

const useRowStyles = createThemedStyles(({ colors, mode }) => ({
  section: { gap: 8 },
  sectionLabel: {
    ...type.muted,
    fontWeight: "500",
    color: colors.muted,
    paddingHorizontal: 6,
  },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: "hidden",
  },
  divider: {
    height: 1,
    backgroundColor: mobileColors[mode].divider,
    marginLeft: 14,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  pressed: { opacity: controls.pressedOpacity },
  dimmed: { opacity: 0.4 },
  leading: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  icon: { width: 20, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, minWidth: 0, gap: 2 },
  stackedRow: { flexDirection: "column", alignItems: "stretch", gap: 8 },
  stackedLeading: { flexGrow: 0, flexShrink: 0, flexBasis: "auto" },
  titleLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  title: { flexShrink: 1 },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: "100%",
  },
  trailing: { maxWidth: "100%", flexShrink: 1 },
  stackedControls: {
    alignSelf: "flex-end",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    maxWidth: "100%",
  },
  dangerTitle: { color: colors.bad },
  warnCaption: { color: colors.warn },
  value: { ...type.body, color: colors.muted, flexShrink: 1 },
  pill: {
    ...type.caption,
    borderRadius: radii.xs,
    paddingHorizontal: 8,
    paddingVertical: 1,
    overflow: "hidden",
  },
  pill_accent: { color: colors.accent, backgroundColor: colors.accentSoft },
  pill_muted: { color: colors.muted, backgroundColor: colors.raised },
  pill_warn: { color: colors.ink, backgroundColor: colors.warn },
  chevron: { width: 16, height: 16, tintColor: colors.muted },
}));
