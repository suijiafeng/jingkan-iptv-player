import { createTvStyles, useTvTheme } from "./tvTheme";
import {
  createContext,
  useContext,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  TVFocusGuideView,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { getTvLayout } from "./tvLayout";
import { TvMarqueeText } from "./TvMarqueeText";
import { controls } from "../../theme";

export const TvTextScaleContext = createContext(1);
export const TvLayoutContext = createContext(getTvLayout(1280, 720));
export const TvPanelBackgroundContext = createContext<string | undefined>(
  undefined,
);

export function TvPlaybackNotice({
  message,
  detail,
  loading = false,
}: {
  message: string;
  detail?: string;
  loading?: boolean;
}) {
  const styles = useStyles();
  const { x, y } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);

  return (
    <View
      pointerEvents="none"
      style={[styles.playbackNotice, { left: x, top: y }]}
    >
      <View style={styles.playbackNoticeLine}>
        {loading && (
          <ActivityIndicator
            size="small"
            color={styles.playbackNoticeText.color}
          />
        )}
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.playbackNoticeText, { fontSize: 14 * scale }]}
        >
          {message}
        </Text>
      </View>
      {detail && (
        <Text style={[styles.playbackNoticeText, { fontSize: 13 * scale }]}>
          {detail}
        </Text>
      )}
    </View>
  );
}

export function TvPanelFooter({
  action = "上一级",
  hidden = false,
  children,
}: {
  action?: string;
  hidden?: boolean;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const { compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const inset = compact ? 12 : 16;
  const lineHeight = 20 * scale;
  const hasHelp = children != null;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.panelFooter,
        hasHelp && styles.panelFooterDivider,
        {
          paddingHorizontal: inset,
          paddingBottom: inset,
          minHeight: 8 + lineHeight + inset,
        },
      ]}
    >
      {hasHelp && <View style={styles.panelFooterHelp}>{children}</View>}
      {!hidden && (
        <Text
          testID="tv-panel-back-hint"
          numberOfLines={1}
          style={[styles.backHint, { fontSize: 14 * scale, lineHeight }]}
        >
          {`返回键 · ${action}`}
        </Text>
      )}
    </View>
  );
}

export function TvButton({
  title,
  subtitle,
  detail,
  detailStyle,
  accessibilityLabel,
  accessibilityHint,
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
  nextFocusUp,
  nextFocusForward,
  leading,
  trailing,
  nextFocusDown,
  nextFocusLeft,
  nextFocusRight,
  titleLines = 1,
  compactAction = false,
  primaryAction = false,
  danger = false,
}: {
  title: string;
  subtitle?: string;
  detail?: string;
  detailStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress: () => void;
  onLongPress?: () => void;
  onFocus?: PressableProps["onFocus"];
  onBlur?: () => void;
  marquee?: boolean;
  style?: StyleProp<ViewStyle>;
  preferred?: boolean;
  active?: boolean;
  disabled?: boolean;
  buttonRef?: Ref<ComponentRef<typeof View>>;
  nextFocusUp?: number;
  nextFocusForward?: number;
  leading?: (color: string) => ReactNode;
  trailing?: (color: string, focused: boolean) => ReactNode;
  nextFocusDown?: number;
  nextFocusLeft?: number;
  nextFocusRight?: number;
  titleLines?: 1 | 2;
  compactAction?: boolean;
  primaryAction?: boolean;
  danger?: boolean | "subtle" | "strong";
}) {
  const styles = useStyles();
  const { tvColors } = useTvTheme();
  const textScale = useContext(TvTextScaleContext);
  const scaledTitle = { fontSize: 17 * textScale };
  const scaledSubtitle = { fontSize: 13 * textScale };
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel ??
        [title, subtitle, detail].filter(Boolean).join("，")
      }
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, selected: active }}
      focusable={!disabled}
      disabled={disabled}
      hasTVPreferredFocus={preferred && !disabled}
      nextFocusUp={nextFocusUp}
      nextFocusForward={nextFocusForward}
      nextFocusDown={nextFocusDown}
      nextFocusLeft={nextFocusLeft}
      nextFocusRight={nextFocusRight}
      onPress={onPress}
      onLongPress={onLongPress}
      onFocus={onFocus}
      onBlur={onBlur}
      style={({ focused, pressed }) => [
        styles.button,
        compactAction && styles.compactAction,
        style,
        active && styles.active,
        primaryAction && !disabled && styles.primaryAction,
        danger && styles.dangerButton,
        danger === "subtle" && styles.dangerButtonSubtle,
        danger === "strong" && styles.dangerButtonStrong,
        disabled && styles.disabled,
        focused && (danger ? styles.dangerFocused : styles.focused),
        focused && danger === "subtle" && styles.dangerFocusedSubtle,
        focused && danger === "strong" && styles.dangerFocusedStrong,
        pressed && !disabled && styles.pressed,
      ]}
    >
      {({ focused }) => {
        const iconColor = focused
          ? tvColors.ink
          : active
            ? tvColors.accent
            : tvColors.secondary;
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
              compactAction && !leading && styles.actionContent,
            ]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {leading?.(iconColor)}
            <View
              style={compactAction ? styles.actionLabels : styles.buttonLabels}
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
                style={[
                  subtitleStyle,
                  compactAction ? styles.actionDetail : styles.buttonDetail,
                  detailStyle,
                  focused && styles.focusedSubtitle,
                ]}
              >
                {detail}
              </Text>
            ) : null}
            {trailing?.(iconColor, focused)}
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
  const styles = useStyles();
  const scale = useContext(TvTextScaleContext);
  const { x, y, compact } = useContext(TvLayoutContext);
  const panelBackground = useContext(TvPanelBackgroundContext);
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
        style={[
          styles.dialog,
          compact && styles.compactDialog,
          panelBackground && { backgroundColor: panelBackground },
        ]}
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
            style={[styles.dialogTitle, { fontSize: (compact ? 20 : 24) * scale }]}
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
  const styles = useStyles();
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

const useStyles = createTvStyles(
  ({ tvColors, tvFocusSurface, tvFocusOutline }) => ({
    panelFooter: {
      flexDirection: "row",
      flexShrink: 0,
      justifyContent: "flex-end",
      alignItems: "flex-end",
      gap: 12,
      paddingTop: 8,
    },
    panelFooterDivider: {
      borderTopWidth: 1,
      borderTopColor: tvColors.subtleBorder,
    },
    panelFooterHelp: {
      flex: 1,
      flexDirection: "row",
      flexWrap: "wrap",
      columnGap: 16,
      rowGap: 4,
    },
    playbackNotice: {
      position: "absolute",
      maxWidth: "45%",
      gap: 4,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: tvColors.toast,
    },
    playbackNoticeLine: { flexDirection: "row", alignItems: "center", gap: 8 },
    playbackNoticeText: { flexShrink: 1, color: tvColors.text },
    backHint: {
      flexShrink: 1,
      color: tvColors.secondary,
      textAlign: "right",
    },
    button: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      minHeight: 44,
      borderWidth: 1,
      borderColor: "transparent",
      justifyContent: "center",
      borderRadius: controls.radius,
      backgroundColor: "transparent",
    },
    buttonContent: { flexDirection: "row", alignItems: "center", gap: 8 },
    compactAction: {
      alignSelf: "flex-start",
      minWidth: 96,
      maxWidth: "100%",
      flexShrink: 1,
      paddingHorizontal: 16,
      backgroundColor: tvColors.sidebar,
      borderColor: tvColors.border,
    },
    primaryAction: {
      backgroundColor: tvColors.selected,
      borderColor: tvColors.focusOutline,
    },
    // A compact action sizes to its label. A flex basis of 0 makes the label
    // collapse inside the intrinsic-width button on Android TV.
    actionContent: { flexDirection: "column", alignItems: "stretch", gap: 4 },
    actionLabels: { minWidth: 0 },
    actionDetail: { textAlign: "center" },
    centeredText: { textAlign: "center" },
    buttonLabels: { flex: 1, minWidth: 0 },
    buttonDetail: { maxWidth: "44%", flexShrink: 1, textAlign: "right" },
    active: { backgroundColor: tvColors.selected, borderColor: "transparent" },
    selectedTitle: { color: tvColors.accent },
    disabled: { opacity: 0.6 },
    focused: { ...tvFocusSurface, borderColor: "transparent" },
    pressed: { opacity: controls.pressedOpacity },
    dangerButton: {
      backgroundColor: tvColors.dangerSurface,
      borderColor: tvColors.dangerBorder,
    },
    dangerButtonSubtle: {
      backgroundColor: tvColors.dangerSurfaceSubtle,
      borderColor: tvColors.dangerBorderSubtle,
    },
    dangerButtonStrong: {
      backgroundColor: tvColors.dangerSurfaceStrong,
      borderColor: tvColors.dangerBorderStrong,
    },
    dangerFocusedSubtle: {
      backgroundColor: tvColors.dangerFocusSubtle,
      borderColor: tvColors.dangerFocusSubtle,
    },
    dangerFocusedStrong: {
      backgroundColor: tvColors.dangerFocusStrong,
      borderColor: tvColors.dangerFocusStrong,
    },
    dangerFocused: {
      ...tvFocusOutline,
      outlineColor: tvColors.dangerBorderStrong,
      backgroundColor: tvColors.dangerFocus,
      borderColor: tvColors.dangerFocus,
    },
    dangerLabel: { color: tvColors.dangerText, textShadowColor: "transparent" },
    dangerFocusedLabel: { color: tvColors.dangerFocusInk },
    buttonTitle: {
      color: tvColors.text,
      fontWeight: "600",
      textShadowColor: tvColors.textShadow,
      textShadowRadius: 0,
    },
    focusedTitle: { color: tvColors.ink, textShadowColor: "transparent" },
    subtitle: {
      color: tvColors.secondary,
      textShadowColor: tvColors.textShadow,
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
      backgroundColor: "rgba(5,9,12,0.76)",
    },
    dialog: {
      width: "100%",
      maxWidth: 480,
      maxHeight: "100%",
      padding: 24,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: tvColors.border,
      backgroundColor: tvColors.panel,
    },
    compactDialog: { padding: 16 },
    dialogScroll: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
    dialogContent: { gap: 8, paddingBottom: 16 },
    dialogTitle: { color: tvColors.text, fontWeight: "600" },
    dialogActions: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "flex-end",
      flexShrink: 0,
      gap: 8,
    },
    notice: { color: tvColors.secondary },
    error: { color: tvColors.warning },
  }),
);
