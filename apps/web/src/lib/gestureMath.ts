export interface TapPoint {
  x: number;
  y: number;
  timestamp: number;
}

export const DOUBLE_TAP_MAX_INTERVAL_MS = 280;
export const DOUBLE_TAP_MAX_DISTANCE_PX = 40;

/**
 * Determines whether two consecutive tap points form a double-tap gesture
 * within the allowed time window and spatial tolerance.
 */
export function isDoubleTapPair(
  previous: TapPoint | null,
  current: TapPoint,
  maxIntervalMs = DOUBLE_TAP_MAX_INTERVAL_MS,
  maxDistancePx = DOUBLE_TAP_MAX_DISTANCE_PX
): boolean {
  if (!previous) return false;
  const elapsedMs = current.timestamp - previous.timestamp;
  if (elapsedMs < 0 || elapsedMs > maxIntervalMs) return false;
  const deltaX = current.x - previous.x;
  const deltaY = current.y - previous.y;
  return Math.hypot(deltaX, deltaY) <= maxDistancePx;
}
