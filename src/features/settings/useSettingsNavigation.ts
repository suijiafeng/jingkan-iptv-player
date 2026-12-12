import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { Animated, PanResponder, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotion } from "../common/useReduceMotion";

const EDGE_WIDTH = 40;
type Phase = "hidden" | "opening" | "open" | "closing";

// 两端速度为零，起步稍快，落定时不回弹。
const ease = (time: number) =>
  time * time * (3 - 2 * time + 1.2 * (1 - time) ** 2);

/** 标题和正文共用进度。关闭完成后再卸载设置，底下的列表始终保留。 */
export function useSettingsNavigation() {
  const [phase, setPhase] = useState<Phase>("hidden");
  const [progress] = useState(() => new Animated.Value(0));
  const reduceMotion = useReduceMotion();
  const open = useCallback(() => setPhase("opening"), []);
  const close = useCallback(() => {
    setPhase((current) => (current === "hidden" ? current : "closing"));
  }, []);
  const { left, right } = useSafeAreaInsets();
  const width = Math.max(1, useWindowDimensions().width - left - right);
  const translateX = useMemo(
    () => progress.interpolate({ inputRange: [0, 1], outputRange: [width, 0] }),
    [progress, width],
  );

  useLayoutEffect(() => {
    if (phase !== "opening" && phase !== "closing") return;
    const entering = phase === "opening";
    const toValue = entering ? 1 : 0;
    const settled = entering ? "open" : "hidden";
    const animation = Animated.timing(progress, {
      toValue,
      duration: reduceMotion ? 0 : entering ? 240 : 210,
      easing: ease,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished)
        setPhase((current) => (current === phase ? settled : current));
    });
    return () => animation.stop();
  }, [phase, progress, reduceMotion]);

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (
          _event,
          { numberActiveTouches, moveX, dx, dy },
        ) =>
          numberActiveTouches === 1 &&
          moveX - dx <= left + EDGE_WIDTH &&
          dx > 10 &&
          dx > Math.abs(dy) * 2,
        onPanResponderMove: (_event, { dx }) => {
          if (!reduceMotion)
            progress.setValue(1 - Math.max(0, Math.min(1, dx / width)));
        },
        onPanResponderRelease: (_event, { dx, vx }) => {
          if (dx > width / 3 || (dx > 32 && vx > 0.6)) close();
          else open();
        },
        onPanResponderTerminate: open,
      }),
    [close, left, open, progress, reduceMotion, width],
  );
  return {
    visible: phase !== "hidden",
    open,
    close,
    progress,
    width,
    translateX,
    panHandlers: phase === "open" ? swipe.panHandlers : undefined,
  };
}

export type SettingsNavigation = ReturnType<typeof useSettingsNavigation>;
