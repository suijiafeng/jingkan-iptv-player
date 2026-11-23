/**
 * Pure audio & autoplay policy helpers for cross-browser HTMLMediaElement playback.
 */

export const DEFAULT_PLAYBACK_VOLUME = 0.85;

export function isAutoplayBlockedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; message?: unknown };
  if (candidate.name === 'NotAllowedError') return true;
  if (typeof candidate.message === 'string') {
    const normalized = candidate.message.toLowerCase();
    return (
      normalized.includes('autoplay') ||
      normalized.includes('not allowed') ||
      normalized.includes("user didn't interact") ||
      normalized.includes('user gesture')
    );
  }
  return false;
}

export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_PLAYBACK_VOLUME;
  return Math.min(1, Math.max(0, volume));
}

export function resolveRestoreVolume(currentVolume: number): number {
  const clamped = clampVolume(currentVolume);
  return clamped > 0.01 ? clamped : DEFAULT_PLAYBACK_VOLUME;
}
