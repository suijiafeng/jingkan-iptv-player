import type { Channel } from "../../domain/types";
import { streamAddressKey } from "../../domain/channelSources";
import {
  advanceRound,
  type AttemptFailure,
  type FailoverRound,
} from "../player/sourceFailover";

export interface TvFailoverRound extends FailoverRound {
  /** 已起播后才中断的地址也属于 triedUrls，但不能据此隐藏整个频道。 */
  failedToStart: ReadonlySet<string>;
}

/** A failed selected route does not establish that its other routes failed. */
export function applyTvPlaybackFailure({
  round,
  current,
  sources,
  failure,
  played = false,
  autoFallback,
  sourceListKnown,
}: {
  round: TvFailoverRound | null;
  current: Channel;
  sources: readonly Channel[];
  failure: AttemptFailure | "ended" | "offline";
  played?: boolean;
  autoFallback: boolean;
  sourceListKnown: boolean;
}): {
  round: TvFailoverRound | null;
  next: Channel | null;
  unavailable: boolean;
} {
  if (
    !sourceListKnown ||
    failure === "unknown" ||
    failure === "ended" ||
    failure === "offline"
  )
    return { round: null, next: null, unavailable: false };

  const result = advanceRound(round, current, sources, failure);
  const failedToStart = new Set(
    round?.groupKey === result.round.groupKey ? round.failedToStart : undefined,
  );
  const key = streamAddressKey(current.streamUrl);
  if (played) failedToStart.delete(key);
  else failedToStart.add(key);
  return {
    round: {
      ...result.round,
      autoSelected: autoFallback ? result.round.autoSelected : null,
      failedToStart,
    },
    next: autoFallback ? result.next : null,
    unavailable:
      sources.length > 0 &&
      sources.every((source) =>
        failedToStart.has(streamAddressKey(source.streamUrl)),
      ),
  };
}
