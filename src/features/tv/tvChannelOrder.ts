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

/** No focus request until the row disappears. An empty list returns focus to 收藏. */
export function favoriteFocusAfterRemoval(
  before: readonly Channel[],
  index: number,
  visible: readonly Channel[],
): { channelKey?: string } | undefined {
  if (!before[index] || before === visible) return;
  if (!visible.length) return {};
  const keys = new Set(visible.map(sourceGroupKey));
  if (keys.has(sourceGroupKey(before[index]))) return;
  // Another pending removal may have shifted indices or removed a neighbour.
  for (let distance = 1; distance < before.length; distance++) {
    for (const row of [before[index + distance], before[index - distance]]) {
      if (!row) continue;
      const channelKey = sourceGroupKey(row);
      if (keys.has(channelKey)) return { channelKey };
    }
  }
  return {
    channelKey: sourceGroupKey(visible[Math.min(index, visible.length - 1)]),
  };
}

export function indexTvChannelOrder(channels: readonly Channel[]) {
  const positions = new Map<string, number>();
  channels.forEach((channel, index) => {
    const key = sourceGroupKey(channel);
    if (!positions.has(key)) positions.set(key, index);
  });
  return { channels, positions };
}

/** 受限时从刚选的频道继续。重新授权后允许从头选择，包括只有一台的情况。 */
export function tvChannelCursor(
  playing: Channel | undefined,
  restricted: Channel | undefined,
  allowPrivateNetwork: boolean,
) {
  return playing ?? (allowPrivateNetwork ? undefined : restricted);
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
