import { qualityName } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";

type Route = Pick<Channel, "id" | "streamUrl">;
type VideoSize = { width: number; height: number };
const MAX_OBSERVED_ROUTES = 64;

function routeKey({ id, streamUrl }: Route): string {
  return JSON.stringify([id, streamUrl]);
}

/** Store recent observations only for this player session, never in the library. */
export function rememberStreamQuality(
  previous: ReadonlyMap<string, string>,
  route: Route,
  size?: VideoSize | null,
): ReadonlyMap<string, string> {
  if (!size) return previous;
  const { width, height } = size;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    return previous;
  const label = `${Math.min(width, height)}p`;
  const key = routeKey(route);
  if (previous.get(key) === label) return previous;
  const next = new Map(previous);
  next.delete(key);
  next.set(key, label);
  if (next.size > MAX_OBSERVED_ROUTES) {
    const oldest = next.keys().next();
    if (!oldest.done) next.delete(oldest.value);
  }
  return next;
}

export function streamQualityLabel(
  source: Route & Pick<Channel, "qualityLabel">,
  observed: ReadonlyMap<string, string>,
): string {
  return observed.get(routeKey(source)) ?? qualityName(source);
}
