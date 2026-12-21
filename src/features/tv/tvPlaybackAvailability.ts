import type { Channel } from "../../domain/types";
import { streamAddressKey } from "../../domain/channelSources";
import {
  advanceRound,
  type AttemptFailure,
  type FailoverRound,
} from "../player/sourceFailover";

/** A failed selected route does not establish that its other routes failed. */
export function applyTvPlaybackFailure({
  round,
  current,
  sources,
  allSources = sources,
  failure,
  autoFallback,
  sourceListKnown,
}: {
  round: FailoverRound | null;
  current: Channel;
  sources: readonly Channel[];
  allSources?: readonly Channel[];
  failure: AttemptFailure | "ended" | "offline";
  autoFallback: boolean;
  sourceListKnown: boolean;
}): {
  round: FailoverRound | null;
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
  return {
    round: autoFallback
      ? result.round
      : { ...result.round, autoSelected: null },
    next: autoFallback ? result.next : null,
    // 换线只考虑已获许可的地址，隐藏整台则需要所有启用线路的失败证据。
    unavailable:
      allSources.length > 0 &&
      allSources.every((source) =>
        result.round.triedUrls.includes(streamAddressKey(source.streamUrl)),
      ),
  };
}
