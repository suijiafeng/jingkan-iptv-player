import {
  createContext,
  useContext,
  type ComponentRef,
  type ReactNode,
  type Ref,
} from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { TvMarqueeText } from "./TvMarqueeText";

export const TvTextScaleContext = createContext(1);

export const tvColors = {
  background: "#0b1115",
  sidebar: "#111b22",
  panel: "#16242b",
  text: "#eaf3f4",
  secondary: "#a8bdc3",
  accent: "#89ebe0",
  focus: "rgba(137, 235, 224, 0.82)",
  ink: "#0b2224",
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
}) {
  const textScale = useContext(TvTextScaleContext);
  const scaledTitle = { fontSize: 15 * textScale };
  const scaledSubtitle = { fontSize: 11 * textScale };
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
        style,
        active && styles.active,
        disabled && styles.disabled,
        focused && styles.focused,
      ]}
    >
      {({ focused }) => {
        const titleStyle = [
          styles.buttonTitle,
          scaledTitle,
          focused && styles.focusedTitle,
        ];
        const subtitleStyle = [
          styles.subtitle,
          scaledSubtitle,
          focused && styles.focusedSubtitle,
        ];
        return (
          <View
            style={styles.buttonContent}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {active && !focused && <View style={styles.activeMarker} />}
            <View style={styles.buttonLabels}>
              {marquee ? (
                <TvMarqueeText
                  text={title}
                  focused={focused}
                  style={titleStyle}
                />
              ) : (
                <Text numberOfLines={1} style={titleStyle}>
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
              <Text numberOfLines={1} style={subtitleStyle}>
                {detail}
              </Text>
            ) : null}
          </View>
        );
      }}
    </Pressable>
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
    paddingHorizontal: 10,
    paddingVertical: 5,
    minHeight: 34,
    justifyContent: "center",
    borderRadius: 7,
    backgroundColor: "transparent",
  },
  buttonContent: { flexDirection: "row", alignItems: "center", gap: 6 },
  buttonLabels: { flex: 1, minWidth: 0 },
  active: { backgroundColor: "rgba(73, 145, 142, 0.15)" },
  activeMarker: {
    position: "absolute",
    left: -7,
    top: 1,
    bottom: 1,
    width: 2,
    borderRadius: 1,
    backgroundColor: "#527b7d",
  },
  disabled: { opacity: 0.38 },
  focused: { backgroundColor: tvColors.focus },
  buttonTitle: {
    color: tvColors.text,
    fontWeight: "600",
    textShadowColor: "#00000080",
    textShadowRadius: 2,
  },
  focusedTitle: { color: tvColors.ink, textShadowColor: "transparent" },
  subtitle: {
    color: tvColors.secondary,
    textShadowColor: "#00000080",
    textShadowRadius: 2,
  },
  focusedSubtitle: { color: "#285153", textShadowColor: "transparent" },
  notice: { color: tvColors.secondary },
  error: { color: tvColors.warning },
});
