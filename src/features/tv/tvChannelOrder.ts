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
