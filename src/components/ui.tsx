import { t } from "../i18n/core";
import React from "react";
import {
  Image,
  Pressable,
  Text,
  View,
  ViewStyle,
  type AccessibilityRole,
} from "react-native";
import { createThemedStyles, useTheme, controls, sizes, type } from "../theme";

const checkIcon = require("../../assets/tv-icons/check.png");
const chevronIcon = require("../../assets/tv-icons/chevron.png");

/** 为列表末尾的勾选标记保留固定宽度，切换时不挤动文字。 */
export function SelectionCheck({ selected }: { selected: boolean }) {
  const styles = useUiStyles();
  return selected ? (
    <Image accessible={false} source={checkIcon} style={styles.check} />
  ) : (
    <View style={styles.checkSlot} />
  );
}

export function Button({
  label,
  onPress,
  secondary = false,
  disabled = false,
  danger = false,
  selected,
  accessibilityRole = "button",
  accessibilityLabel,
  style,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  danger?: boolean;
  selected?: boolean;
  accessibilityRole?: AccessibilityRole;
  /** 可见文字缩写时使用的读屏标签，默认使用 label。 */
  accessibilityLabel?: string;
  style?: ViewStyle;
  /** 紧凑页只收横向留白，带选中状态的筛选项另有较小的字号与高度。 */
  compact?: boolean;
}) {
  const { colors } = useTheme();
  const uiStyles = useUiStyles();
  const filter = compact && selected !== undefined;
  const primary = !secondary && !danger && !filter;
  const selectedFilter = filter && selected === true;
  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{
        disabled,
        ...(selected !== undefined ? { selected } : {}),
      }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        uiStyles.button,
        compact && uiStyles.buttonCompact,
        filter && uiStyles.filter,
        {
          backgroundColor: disabled
            ? colors.surface
            : primary
              ? colors.accent
              : selectedFilter
                ? colors.accentSoft
                : colors.raised,
          borderColor:
            !disabled && (primary || selectedFilter)
              ? colors.accent
              : colors.fieldLine,
          opacity: pressed && !disabled ? controls.pressedOpacity : 1,
        },
        style,
      ]}
    >
      <Text
        style={[
          uiStyles.label,
          filter && uiStyles.filterLabel,
          {
            color: disabled
              ? colors.muted
              : danger
                ? colors.bad
                : primary
                  ? colors.ink
                  : selectedFilter
                    ? colors.accent
                    : colors.text,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function Heading({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string;
}) {
  const { styles } = useTheme();
  return (
    <View style={{ gap: 4, marginBottom: 4 }}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {subtitle && <Text style={styles.muted}>{subtitle}</Text>}
    </View>
  );
}
export function Card({ children }: { children: React.ReactNode }) {
  const { styles } = useTheme();
  return <View style={styles.card}>{children}</View>;
}
export function Notice({
  title,
  body,
  error = false,
}: {
  title: string;
  body?: string;
  error?: boolean;
}) {
  const { styles, colors } = useTheme();
  const uiStyles = useUiStyles();
  return (
    <View style={[styles.card, uiStyles.notice]}>
      <Text
        accessibilityRole={error ? "alert" : "text"}
        style={[styles.body, uiStyles.noticeTitle, error && uiStyles.errorText]}
      >
        {title}
      </Text>
      {body && (
        <Text style={[styles.body, { color: colors.muted }]}>{body}</Text>
      )}
    </View>
  );
}
/** 可选带“关闭提示”操作的错误信息；空值不渲染。 */
export function ErrorNotice({
  message,
  onDismiss,
}: {
  message?: string;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <>
      <Notice title={message} error />
      {onDismiss && (
        <Button label={t("common.dismiss")} secondary onPress={onDismiss} />
      )}
    </>
  );
}
const BACK_MARGIN = -18;
const BACK_GAP = 8;
/** 标题相对顶栏内容左边缘的距离，设置入口滑动后与其他标题对齐。 */
export const BACK_TITLE_INSET = BACK_MARGIN + sizes.touch + BACK_GAP;

/** 页面顶部栏：普通返回箭头，其后是页面标题。 */
export function BackBar({
  onBack,
  title,
  accessibilityLabel = t("common.back"),
}: {
  onBack: () => void;
  title?: string;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const uiStyles = useUiStyles();
  return (
    <View style={uiStyles.backBar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        hitSlop={8}
        onPress={onBack}
        style={({ pressed }) => [
          uiStyles.back,
          pressed && { backgroundColor: colors.raised },
        ]}
      >
        <Image
          accessible={false}
          source={chevronIcon}
          style={uiStyles.backIcon}
        />
      </Pressable>
      {title !== undefined && (
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={uiStyles.backTitle}
        >
          {title}
        </Text>
      )}
    </View>
  );
}

const useUiStyles = createThemedStyles(({ colors, styles }) => ({
  check: { width: 19, height: 19, tintColor: colors.accent },
  checkSlot: { width: 19 },
  backBar: { ...styles.navigationBar, gap: BACK_GAP },
  back: {
    // 让箭头尖端对齐正文，同时保留 48dp 的点击区。
    marginLeft: BACK_MARGIN,
    width: sizes.touch,
    height: sizes.touch,
    borderRadius: controls.radius,
    alignItems: "center",
    justifyContent: "center",
  },
  backIcon: {
    width: 18,
    height: 18,
    tintColor: colors.text,
    transform: [{ rotate: "180deg" }],
  },
  backTitle: { ...styles.navigationLabel, flex: 1 },
  button: {
    minHeight: sizes.button,
    borderRadius: controls.radius,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonCompact: {
    paddingHorizontal: 12,
  },
  filter: {
    minHeight: sizes.chip,
    paddingVertical: 4,
  },
  label: { ...type.body, fontWeight: "600", textAlign: "center" },
  filterLabel: type.chip,
  notice: { gap: 4 },
  noticeTitle: { fontWeight: "500" },
  errorText: { color: colors.bad },
}));
