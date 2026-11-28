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
    const hasEvidence = channels.some(
      (channel) => channel.groupUnavailable != null || channel.checkedAt != null,
    );
    if (!hasEvidence) return;
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const current = Date.now();
      setNow(current);
      let expiresAt = Infinity;
      for (const channel of channels) {
        const expiry = logical
          ? unavailableExpiresAt(channel, current)
          : isConfirmedUnavailable(channel, current)
            ? channel.checkedAt! + AVAILABILITY_FAILURE_TTL_MS
            : null;
        if (expiry !== null) expiresAt = Math.min(expiresAt, expiry);
      }
      if (Number.isFinite(expiresAt))
        timer = setTimeout(update, Math.max(1, expiresAt - current + 1));
    };
    timer = setTimeout(update, 0);
    return () => clearTimeout(timer);
  }, [channels, logical]);
  return now;
}
