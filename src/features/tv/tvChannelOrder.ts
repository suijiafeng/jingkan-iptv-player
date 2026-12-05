import type { Channel } from "../../domain/types";
import { sourceGroupKey } from "../player/sourceFailover";

export function unavailableLast(
  channels: Channel[],
  unavailableKeys?: ReadonlySet<string>,
): Channel[] {
  if (!unavailableKeys?.size) return channels;

  const available: Channel[] = [];
  const unavailable: Channel[] = [];
  for (const channel of channels) {
    const partition = unavailableKeys.has(sourceGroupKey(channel))
      ? unavailable
      : available;
    partition.push(channel);
  }
  return unavailable.length ? available.concat(unavailable) : channels;
}

/** Only confirmed failures are excluded; untested channels remain selectable. */
export function visibleTvChannels(
  channels: Channel[],
  unavailableKeys: ReadonlySet<string> | undefined,
  hideUnavailable: boolean,
): Channel[] {
  return hideUnavailable && unavailableKeys?.size
    ? channels.filter(
        (channel) => !unavailableKeys.has(sourceGroupKey(channel)),
      )
    : unavailableLast(channels, unavailableKeys);
}

export function indexTvChannelOrder(channels: readonly Channel[]) {
  const positions = new Map<string, number>();
  channels.forEach((channel, index) => {
    const key = sourceGroupKey(channel);
    if (!positions.has(key)) positions.set(key, index);
  });
  return { channels, positions };
}

/** Walk the original order once, including when the current channel just failed. */
export function nextTvChannel(
  { channels, positions }: ReturnType<typeof indexTvChannelOrder>,
  current: Channel | undefined,
  direction: 1 | -1,
  unavailableKeys?: ReadonlySet<string>,
): Channel | undefined {
  const currentKey = current ? sourceGroupKey(current) : undefined;
  const index = currentKey === undefined ? -1 : (positions.get(currentKey) ?? -1);
  for (let step = 1; step <= channels.length; step++) {
    const position =
      index < 0
        ? direction === 1
          ? step - 1
          : channels.length - step
        : (index + direction * step + channels.length) % channels.length;
    const channel = channels[position];
    const key = sourceGroupKey(channel);
    if (key !== currentKey && !unavailableKeys?.has(key)) return channel;
  }
  return undefined;
}
