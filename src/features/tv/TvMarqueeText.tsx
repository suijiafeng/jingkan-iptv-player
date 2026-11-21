import { useLayoutEffect, useState } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";

const PAUSE_MS = 900;
const SPEED_DP_PER_SECOND = 28;
// Keep the whole title reachable inside the chooser's six-second idle window.
const MAX_SCROLL_MS = 4200;

export function TvMarqueeText({
  text,
  focused,
  style,
}: {
  text: string;
  focused: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const { fontScale } = useWindowDimensions();
  const typography = StyleSheet.flatten(style);
  const measurementKey = JSON.stringify([
    text,
    fontScale,
    typography?.fontSize,
    typography?.fontFamily,
    typography?.fontStyle,
    typography?.fontWeight,
    typography?.fontVariant,
    typography?.letterSpacing,
    typography?.textTransform,
  ]);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [measured, setMeasured] = useState<{ key: string; width: number }>();
  const [offset] = useState(() => new Animated.Value(0));
  const overflow =
    measured?.key === measurementKey && viewportWidth > 0
      ? measured.width - viewportWidth
      : 0;
  const scroll = focused && overflow > 1;

  useLayoutEffect(() => {
    offset.setValue(0);
    if (!scroll) return;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const animation = Animated.timing(offset, {
      toValue: -overflow,
      duration: Math.min(
        MAX_SCROLL_MS,
        Math.round((overflow / SPEED_DP_PER_SECOND) * 1000),
      ),
      easing: Easing.linear,
      isInteraction: false,
      useNativeDriver: true,
    });
    const schedule = () => {
      timer = setTimeout(() => {
        animation.start(({ finished }) => {
          if (!finished || stopped) return;
          timer = setTimeout(() => {
            offset.setValue(0);
            schedule();
          }, PAUSE_MS);
        });
      }, PAUSE_MS);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      animation.stop();
      offset.setValue(0);
    };
  }, [measurementKey, offset, overflow, scroll]);

  // A separate, wide measurement layer stays outside the row's flex layout.
  const measureWidth = Math.max(
    viewportWidth,
    (text.length + 4) *
      ((typography?.fontSize ?? 14) * fontScale +
        Math.abs(typography?.letterSpacing ?? 0)) *
      2,
  );

  return (
    <View
      style={styles.viewport}
      onLayout={({ nativeEvent }) => setViewportWidth(nativeEvent.layout.width)}
    >
      {scroll ? (
        <Animated.Text
          accessibilityLabel={text}
          numberOfLines={1}
          style={[
            style,
            {
              width: Math.ceil(measured?.width ?? measureWidth) + 1,
              alignSelf: "flex-start",
              flexShrink: 0,
              transform: [{ translateX: offset }],
            },
          ]}
        >
          {text}
        </Animated.Text>
      ) : (
        <Text
          accessibilityLabel={text}
          ellipsizeMode="tail"
          numberOfLines={1}
          style={style}
        >
          {text}
        </Text>
      )}
      {focused && (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          collapsable={false}
          style={[styles.measurement, { width: measureWidth }]}
        >
          <Text
            key={measurementKey}
            numberOfLines={1}
            onTextLayout={({ nativeEvent }) => {
              const width = nativeEvent.lines[0]?.width;
              if (width === undefined) return;
              setMeasured((previous) =>
                previous?.key === measurementKey && previous.width === width
                  ? previous
                  : { key: measurementKey, width },
              );
            }}
            style={style}
          >
            {text}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { width: "100%", minWidth: 0, overflow: "hidden" },
  // Only this non-interactive measurement copy is hidden. The two visible
  // modes above are mutually exclusive; no transparent text remains behind
  // the native-driver animation on Android TV.
  measurement: { position: "absolute", top: 0, left: 0, opacity: 0 },
});
