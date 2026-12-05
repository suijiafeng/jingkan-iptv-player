import {
  compareChannelSources,
  streamAddressKey,
  uniqueStreams,
} from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import { sourceGroupKey } from "../player/sourceFailover";

export type TvRouteChoice = Pick<Channel, "id" | "streamUrl">;

export function tvAlternateRoutes(
  current: Channel,
  sources: readonly Channel[],
): Channel[] {
  const currentAddress = streamAddressKey(current.streamUrl);
  const group = sourceGroupKey(current);
  return uniqueStreams(
    sources.filter(
      (source) =>
        source.active &&
        sourceGroupKey(source) === group &&
        streamAddressKey(source.streamUrl) !== currentAddress,
    ),
  );
}

export function tvPlaybackRoutes(
  current: Channel,
  sources: readonly Channel[],
): Channel[] {
  return [current, ...tvAlternateRoutes(current, sources)].sort(
    compareChannelSources,
  );
}

export function findManualTvRoute(
  sources: readonly Channel[],
  choice?: TvRouteChoice,
): Channel | undefined {
  return choice
    ? sources.find(
        (source) =>
          source.active &&
          source.id === choice.id &&
          source.streamUrl === choice.streamUrl,
      )
    : undefined;
}
