const STABLE_PLAYBACK_SECONDS = 10;
const AUDIO_CODEC_RETRY_DELAY_MS = 1500;

export function createMediaRecoveryBudget() {
  let attempts = 0;
  let lastAttemptAt = 0;
  let stableSeconds = 0;

  const reset = () => {
    attempts = 0;
    lastAttemptAt = 0;
    stableSeconds = 0;
  };

  return {
    reset,
    interrupt() {
      stableSeconds = 0;
    },
    advance(seconds: number) {
      if (!attempts) return;
      if (!(seconds > 0 && seconds <= 2)) {
        if (seconds !== 0) stableSeconds = 0;
        return;
      }
      stableSeconds += seconds;
      if (stableSeconds >= STABLE_PLAYBACK_SECONDS) reset();
    },
    recover(now: number): 'recover' | 'swap-audio-codec' | null {
      stableSeconds = 0;
      if (attempts === 0) {
        attempts++;
        lastAttemptAt = now;
        return 'recover';
      }
      if (attempts === 1 && now - lastAttemptAt > AUDIO_CODEC_RETRY_DELAY_MS) {
        attempts++;
        return 'swap-audio-codec';
      }
      return null;
    },
  };
}

/** Recalculate the deadline from the start of the current wait without reloading media. */
export function createPlaybackDeadline(onTimeout: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startedAt = 0;

  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (timeoutMs: number) => {
    clear();
    timer = setTimeout(() => {
      timer = undefined;
      onTimeout();
    }, Math.max(0, startedAt + timeoutMs - Date.now()));
  };

  return {
    clear,
    get active() { return timer !== undefined; },
    start(timeoutMs: number) {
      if (timer !== undefined) return;
      startedAt = Date.now();
      schedule(timeoutMs);
    },
    resize(timeoutMs: number) {
      if (timer !== undefined) schedule(timeoutMs);
    },
  };
}
