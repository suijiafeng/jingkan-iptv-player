import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DOUBLE_TAP_MAX_INTERVAL_MS,
  isDoubleTapPair,
  type TapPoint,
} from '../lib/gestureMath';

export interface GestureHudState {
  kind: 'brightness' | 'volume';
  percent: number;
}

interface ActiveDragGesture {
  side: 'left' | 'right';
  startClientX: number;
  startClientY: number;
  initialValue: number;
  hasDragged: boolean;
}

const MIN_BRIGHTNESS = 0.3;
const GESTURE_DRAG_THRESHOLD_PX = 8;
const GESTURE_FULL_SWIPE_PX = 180;
const HUD_DISPLAY_DURATION_MS = 1100;
const SINGLE_TAP_DEBOUNCE_MS = 240;

interface UsePlayerGesturesOptions {
  enabled: boolean;
  volume: number;
  isMuted: boolean;
  onChangeVolume: (nextVolume: number) => void;
  onUnmute: () => void;
  onTap?: (pointerType: string) => void;
  onDoubleTap?: (pointerType: string) => void;
}

export function usePlayerGestures({
  enabled,
  volume,
  isMuted,
  onChangeVolume,
  onUnmute,
  onTap,
  onDoubleTap,
}: UsePlayerGesturesOptions) {
  const [brightness, setBrightness] = useState(1);
  const [gestureHud, setGestureHud] = useState<GestureHudState | null>(null);

  const activeDragRef = useRef<ActiveDragGesture | null>(null);
  const hudTimeoutRef = useRef<number | null>(null);
  const lastTapRef = useRef<TapPoint | null>(null);
  const singleTapTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hudTimeoutRef.current !== null) {
        window.clearTimeout(hudTimeoutRef.current);
      }
      if (singleTapTimeoutRef.current !== null) {
        window.clearTimeout(singleTapTimeoutRef.current);
      }
    };
  }, []);

  const showGestureHud = useCallback((kind: 'brightness' | 'volume', ratio: number) => {
    setGestureHud({ kind, percent: Math.round(ratio * 100) });
    if (hudTimeoutRef.current !== null) {
      window.clearTimeout(hudTimeoutRef.current);
    }
    hudTimeoutRef.current = window.setTimeout(() => {
      setGestureHud(null);
      hudTimeoutRef.current = null;
    }, HUD_DISPLAY_DURATION_MS);
  }, []);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!enabled) return;
      if (
        (event.target as HTMLElement).closest(
          'button, input, [role="menu"], [data-player-controls="true"]'
        )
      ) {
        return;
      }

      const stageBounds = event.currentTarget.getBoundingClientRect();
      const relativeX = (event.clientX - stageBounds.left) / stageBounds.width;
      const side: 'left' | 'right' = relativeX < 0.5 ? 'left' : 'right';

      activeDragRef.current = {
        side,
        startClientX: event.clientX,
        startClientY: event.clientY,
        initialValue: side === 'left' ? brightness : volume,
        hasDragged: false,
      };
    },
    [enabled, brightness, volume]
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const gesture = activeDragRef.current;
      if (!gesture) return;

      const deltaY = gesture.startClientY - event.clientY;
      const deltaX = Math.abs(event.clientX - gesture.startClientX);
      if (Math.abs(deltaY) < GESTURE_DRAG_THRESHOLD_PX && deltaX < GESTURE_DRAG_THRESHOLD_PX) {
        return;
      }

      gesture.hasDragged = true;
      if (Math.abs(deltaY) < GESTURE_DRAG_THRESHOLD_PX) return;

      const normalizedDelta = deltaY / GESTURE_FULL_SWIPE_PX;
      if (gesture.side === 'left') {
        const nextBrightness = Math.min(
          1,
          Math.max(MIN_BRIGHTNESS, gesture.initialValue + normalizedDelta)
        );
        setBrightness(nextBrightness);
        showGestureHud('brightness', nextBrightness);
      } else {
        const nextVolume = Math.min(1, Math.max(0, gesture.initialValue + normalizedDelta));
        onChangeVolume(nextVolume);
        if (nextVolume > 0 && isMuted) {
          onUnmute();
        }
        showGestureHud('volume', nextVolume);
      }
    },
    [isMuted, onChangeVolume, onUnmute, showGestureHud]
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const gesture = activeDragRef.current;
      activeDragRef.current = null;
      if (!gesture || gesture.hasDragged) return;

      const pointerType = event.pointerType;
      const currentTap: TapPoint = {
        x: event.clientX,
        y: event.clientY,
        timestamp: Date.now(),
      };

      if (onDoubleTap && isDoubleTapPair(lastTapRef.current, currentTap, DOUBLE_TAP_MAX_INTERVAL_MS)) {
        if (singleTapTimeoutRef.current !== null) {
          window.clearTimeout(singleTapTimeoutRef.current);
          singleTapTimeoutRef.current = null;
        }
        lastTapRef.current = null;
        onDoubleTap(pointerType);
        return;
      }

      lastTapRef.current = currentTap;

      if (onDoubleTap) {
        if (singleTapTimeoutRef.current !== null) {
          window.clearTimeout(singleTapTimeoutRef.current);
        }
        singleTapTimeoutRef.current = window.setTimeout(() => {
          singleTapTimeoutRef.current = null;
          onTap?.(pointerType);
        }, SINGLE_TAP_DEBOUNCE_MS);
      } else {
        onTap?.(pointerType);
      }
    },
    [onTap, onDoubleTap]
  );

  const clearActiveDrag = useCallback(() => {
    activeDragRef.current = null;
  }, []);

  return {
    brightness,
    gestureHud,
    gestureHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: clearActiveDrag,
    },
  };
}
