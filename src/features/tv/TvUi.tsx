import {
  createContext,
  useContext,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from "react";
import {
  Pressable,
  ScrollView,
  TVFocusGuideView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { getTvLayout } from "./tvLayout";
import { TvMarqueeText } from "./TvMarqueeText";

export const TvTextScaleContext = createContext(1);
export const TvLayoutContext = createContext(getTvLayout(1280, 720));

export const tvColors = {
  background: "#080f18",
  sidebar: "#111e2c",
  panel: "#162637",
  border: "#354d61",
  subtleBorder: "#263b50",
  selected: "#203c47",
  text: "#f1f6fc",
  secondary: "#afc4d4",
  accent: "#82dfd3",
  focus: "#6bbdb3",
  focusSecondary: "#23444a",
  ink: "#091f27",
  warning: "#ffbcb1",
};

export function TvButton({
  title,
  subtitle,
  detail,
  onPress,
  onLongPress,
  onFocus,
  onBlur,
  marquee = false,
  style,
  preferred = false,
  active = false,
  disabled = false,
  buttonRef,
  nextFocusLeft,
  titleLines = 1,
  compactAction = false,
  danger = false,
}: {
  title: string;
  subtitle?: string;
  detail?: string;
  onPress: () => void;
  onLongPress?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  marquee?: boolean;
  style?: StyleProp<ViewStyle>;
  preferred?: boolean;
  active?: boolean;
  disabled?: boolean;
  buttonRef?: Ref<ComponentRef<typeof View>>;
  nextFocusLeft?: number;
  titleLines?: 1 | 2;
  compactAction?: boolean;
  danger?: boolean | "subtle" | "strong";
}) {
  const textScale = useContext(TvTextScaleContext);
  const scaledTitle = { fontSize: 17 * textScale };
  const scaledSubtitle = { fontSize: 13 * textScale };
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, detail].filter(Boolean).join("，")}
      accessibilityState={{ disabled, selected: active }}
      focusable={!disabled}
      disabled={disabled}
      hasTVPreferredFocus={preferred && !disabled}
      nextFocusLeft={nextFocusLeft}
      onPress={onPress}
      onLongPress={onLongPress}
      onFocus={onFocus}
      onBlur={onBlur}
      style={({ focused }) => [
        styles.button,
        compactAction && styles.compactAction,
        style,
        active && styles.active,
        danger && styles.dangerButton,
        danger === "subtle" && styles.dangerButtonSubtle,
        danger === "strong" && styles.dangerButtonStrong,
        disabled && styles.disabled,
        focused && (danger ? styles.dangerFocused : styles.focused),
        focused && danger === "subtle" && styles.dangerFocusedSubtle,
        focused && danger === "strong" && styles.dangerFocusedStrong,
      ]}
    >
      {({ focused }) => {
        const titleStyle = [
          styles.buttonTitle,
          scaledTitle,
          compactAction && styles.centeredText,
          active && !focused && styles.selectedTitle,
          danger && styles.dangerLabel,
          focused && (danger ? styles.dangerFocusedLabel : styles.focusedTitle),
        ];
        const subtitleStyle = [
          styles.subtitle,
          scaledSubtitle,
          compactAction && styles.centeredText,
          focused && styles.focusedSubtitle,
        ];
        return (
          <View
            style={[
              styles.buttonContent,
              compactAction && styles.actionContent,
            ]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {active && !focused && <View style={styles.activeMarker} />}
            <View
              style={[
                styles.buttonLabels,
                compactAction && styles.actionLabels,
              ]}
            >
              {marquee ? (
                <TvMarqueeText
                  text={title}
                  focused={focused}
                  style={titleStyle}
                />
              ) : (
                <Text
                  numberOfLines={compactAction ? 2 : titleLines}
                  style={titleStyle}
                >
                  {title}
                </Text>
              )}
              {subtitle ? (
                <Text numberOfLines={1} style={subtitleStyle}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {detail ? (
              <Text
                numberOfLines={2}
                style={[subtitleStyle, styles.buttonDetail]}
              >
                {detail}
              </Text>
            ) : null}
          </View>
        );
      }}
    </Pressable>
  );
}

export function TvDialog({
  title,
  children,
  actions,
  inset = false,
}: {
  title: string;
  children?: ReactNode;
  actions: ReactNode;
  inset?: boolean;
}) {
  const scale = useContext(TvTextScaleContext);
  const { x, y, compact } = useContext(TvLayoutContext);
  return (
    <TVFocusGuideView
      autoFocus
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
      style={[
        styles.dialogOverlay,
        {
          paddingHorizontal: inset ? 12 : x,
          paddingVertical: inset ? 10 : y,
        },
      ]}
    >
      <View
        style={[styles.dialog, compact && styles.compactDialog]}
        accessibilityViewIsModal
        testID="tv-dialog"
      >
        <ScrollView
          style={styles.dialogScroll}
          contentContainerStyle={styles.dialogContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
        >
          <Text
            accessibilityRole="header"
            style={[styles.dialogTitle, { fontSize: 23 * scale }]}
          >
            {title}
          </Text>
          {children}
        </ScrollView>
        <View style={styles.dialogActions}>{actions}</View>
      </View>
    </TVFocusGuideView>
  );
}

export function TvNotice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  const textScale = useContext(TvTextScaleContext);
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        { fontSize: 13 * textScale, lineHeight: 18 * textScale },
        error && styles.error,
      ]}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    minHeight: 42,
    borderWidth: 1,
    borderColor: "transparent",
    justifyContent: "center",
    borderRadius: 6,
    backgroundColor: "transparent",
  },
  buttonContent: { flexDirection: "row", alignItems: "center", gap: 6 },
  compactAction: {
    alignSelf: "flex-start",
    minWidth: 96,
    maxWidth: "100%",
    flexShrink: 1,
    paddingHorizontal: 16,
  },
  actionContent: { justifyContent: "center" },
  actionLabels: { flexGrow: 0, flexShrink: 1, flexBasis: "auto" },
  centeredText: { textAlign: "center" },
  buttonLabels: { flex: 1, minWidth: 0 },
  buttonDetail: { maxWidth: "44%", flexShrink: 1, textAlign: "right" },
  active: { backgroundColor: "transparent", borderColor: "transparent" },
  selectedTitle: { color: tvColors.accent },
  activeMarker: {
    position: "absolute",
    left: -9,
    top: 1,
    bottom: 1,
    width: 2,
    borderRadius: 1,
    backgroundColor: tvColors.accent,
  },
  disabled: { opacity: 0.38 },
  focused: { backgroundColor: tvColors.focus, borderColor: tvColors.focus },
  dangerButton: { backgroundColor: "#3b222b", borderColor: "#96535c" },
  dangerButtonSubtle: { backgroundColor: "#2b222d", borderColor: "#855861" },
  dangerButtonStrong: { backgroundColor: "#582833", borderColor: "#bc6870" },
  dangerFocusedSubtle: { backgroundColor: "#edb1a9", borderColor: "#edb1a9" },
  dangerFocusedStrong: { backgroundColor: "#ff9598", borderColor: "#ff9598" },
  dangerFocused: { backgroundColor: "#ffaaa9", borderColor: "#ffaaa9" },
  dangerLabel: { color: "#ffc2bd", textShadowColor: "transparent" },
  dangerFocusedLabel: { color: "#321317" },
  buttonTitle: {
    color: tvColors.text,
    fontWeight: "600",
    textShadowColor: "#00000080",
    textShadowRadius: 0,
  },
  focusedTitle: { color: tvColors.ink, textShadowColor: "transparent" },
  subtitle: {
    color: tvColors.secondary,
    textShadowColor: "#00000080",
    textShadowRadius: 0,
  },
  focusedSubtitle: {
    color: tvColors.focusSecondary,
    textShadowColor: "transparent",
  },
  dialogOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(4,9,15,0.76)",
  },
  dialog: {
    width: "100%",
    maxWidth: 480,
    maxHeight: "100%",
    padding: 22,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tvColors.border,
    backgroundColor: tvColors.panel,
  },
  compactDialog: { padding: 15 },
  dialogScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  dialogContent: { gap: 9, paddingBottom: 14 },
  dialogTitle: { color: tvColors.text, fontWeight: "700" },
  dialogActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    flexShrink: 0,
    gap: 9,
  },
  notice: { color: tvColors.secondary },
  error: { color: tvColors.warning },
});
