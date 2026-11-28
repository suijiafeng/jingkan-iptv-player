import { useEffect, useState } from "react";
import {
  AVAILABILITY_FAILURE_TTL_MS,
  isConfirmedUnavailable,
  unavailableExpiresAt,
  type ChannelAvailabilityEvidence,
} from "../domain/channelAvailability";

/** Recheck the clock when evidence changes and when the next failure expires. */
export function useAvailabilityNow(
  channels: readonly ChannelAvailabilityEvidence[],
  logical = true,
): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (fromTimer: boolean) => {
      const current = Date.now();
      let expiresAt = Infinity;
      for (const channel of channels) {
        const expiry = logical
          ? unavailableExpiresAt(channel, current)
          : isConfirmedUnavailable(channel, current)
            ? channel.checkedAt! + AVAILABILITY_FAILURE_TTL_MS
            : null;
        if (expiry !== null) expiresAt = Math.min(expiresAt, expiry);
      }
      if (fromTimer || Number.isFinite(expiresAt)) setNow(current);
      if (Number.isFinite(expiresAt))
        timer = setTimeout(
          () => schedule(true),
          Math.max(1, expiresAt - current + 1),
        );
    };
    schedule(false);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [channels, logical]);
  return now;
}
