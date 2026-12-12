import type { VideoPlayer } from "expo-video";

export const SLEEP_TIMER_ENTRY_ENABLED = false;
export const SLEEP_PRESETS = [15, 30, 60, 90];
export const MAX_SLEEP_MINUTES = 8 * 60;
export const SLEEP_WARNING_MS = 60_000;

export function validSleepMinutes(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= MAX_SLEEP_MINUTES;
}

export function sleepTimerPhase(deadline: number, now: number) {
  if (now >= deadline) return "expired";
  return deadline - now <= SLEEP_WARNING_MS ? "warning" : "running";
}

export function setNativeSleepDeadline(
  player: VideoPlayer,
  deadline: number | null,
) {
  const native = player as VideoPlayer & {
    setSleepTimerDeadline?: (timestamp: number) => void;
  };
  native.setSleepTimerDeadline?.(deadline ?? 0);
}
