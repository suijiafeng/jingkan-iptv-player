import {
  useCallback,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import type { Repository } from "../../data/channelRepository";
import type { Channel } from "../../domain/types";
import { TvAvailability } from "./tvAvailability";

interface Options {
  repo: Repository | null;
  sourceRevision: number;
}

export function useTvAvailability({ repo, sourceRevision }: Options) {
  const [availability] = useState(() => new TvAvailability());
  const unavailableKeys = useSyncExternalStore(
    availability.subscribe,
    availability.getUnavailableKeys,
    availability.getUnavailableKeys,
  );
  useLayoutEffect(() => {
    return () => availability.clear();
  }, [availability, repo, sourceRevision]);

  const reportPlayback = useCallback(
    (channel: Channel, failed: boolean) => {
      availability.reportPlayback(channel, failed);
    },
    [availability],
  );

  const recordPlaybackSuccess = useCallback(
    (channel: Channel) => {
      availability.recordPlaybackSuccess(channel);
    },
    [availability],
  );
  return {
    unavailableKeys,
    setSavedChannels: availability.setSavedChannels,
    reportPlayback,
    recordPlaybackSuccess,
    routeEvidence: availability.routeEvidence,
  };
}
