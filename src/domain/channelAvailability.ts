/** URL evidence is time bounded; unknown and legacy failures cannot exclude a channel. */
export type AvailabilityStatus = "available" | "unavailable" | "unknown";
export interface AvailabilityEvidence {
  checkStatus: "ok" | "unreachable" | null;
  checkedAt: number | null;
  checkFailureKind?: "definite" | "unknown" | null;
  failureKind?: "definite" | "unknown" | null;
}
export interface UnavailableWindow {
  observedAt: number;
  expiresAt: number;
}
export interface ChannelAvailabilityEvidence extends AvailabilityEvidence {
  /** null means at least one current route has no fresh definite failure. */
  groupUnavailable?: UnavailableWindow | null;
}

export const AVAILABILITY_OK_TTL_MS = 24 * 60 * 60_000;
export const AVAILABILITY_FAILURE_TTL_MS = 5 * 60_000;
export const AVAILABILITY_UNKNOWN_TTL_MS = 30_000;
export const STREAM_RESPONSE_TTL_MS = 30 * 60_000;

export interface StreamResponse {
  responseMs?: number | null;
  responseMeasuredAt?: number | null;
}

export function freshResponseMs(evidence: StreamResponse, now = Date.now()) {
  const { responseMs, responseMeasuredAt } = evidence;
  return typeof responseMs === "number" &&
    Number.isFinite(responseMs) &&
    responseMs >= 0 &&
    typeof responseMeasuredAt === "number" &&
    fresh(responseMeasuredAt, now, STREAM_RESPONSE_TTL_MS)
    ? responseMs
    : null;
}

function fresh(checkedAt: number | null, now: number, ttl: number): boolean {
  return (
    checkedAt !== null &&
    Number.isFinite(checkedAt) &&
    now >= checkedAt &&
    now - checkedAt < ttl
  );
}

export function availabilityStatus(
  evidence: AvailabilityEvidence,
  now = Date.now(),
): AvailabilityStatus {
  if (
    evidence.checkStatus === "ok" &&
    fresh(evidence.checkedAt, now, AVAILABILITY_OK_TTL_MS)
  )
    return "available";
  if (
    evidence.checkStatus === "unreachable" &&
    (evidence.failureKind ?? evidence.checkFailureKind) === "definite" &&
    fresh(evidence.checkedAt, now, AVAILABILITY_FAILURE_TTL_MS)
  )
    return "unavailable";
  return "unknown";
}

export const isConfirmedUnavailable = (
  evidence: AvailabilityEvidence,
  now = Date.now(),
) => availabilityStatus(evidence, now) === "unavailable";

export function isCachedAvailabilityFresh(
  evidence: AvailabilityEvidence,
  now = Date.now(),
): boolean {
  return (
    availabilityStatus(evidence, now) !== "unknown" ||
    fresh(evidence.checkedAt, now, AVAILABILITY_UNKNOWN_TTL_MS)
  );
}

/** A logical channel is unavailable only while every current route is confirmed bad. */
export function logicalUnavailableWindow(
  routes: readonly AvailabilityEvidence[],
  now = Date.now(),
): UnavailableWindow | null {
  if (!routes.length) return null;
  let observedAt = -Infinity;
  let expiresAt = Infinity;
  for (const route of routes) {
    if (!isConfirmedUnavailable(route, now)) return null;
    observedAt = Math.max(observedAt, route.checkedAt!);
    expiresAt = Math.min(
      expiresAt,
      route.checkedAt! + AVAILABILITY_FAILURE_TTL_MS,
    );
  }
  return { observedAt, expiresAt };
}

export function isChannelUnavailable(
  channel: ChannelAvailabilityEvidence,
  now = Date.now(),
): boolean {
  if (channel.groupUnavailable !== undefined) {
    const window = channel.groupUnavailable;
    return (
      window !== null &&
      Number.isFinite(window.observedAt) &&
      Number.isFinite(window.expiresAt) &&
      now >= window.observedAt &&
      now < window.expiresAt
    );
  }
  return isConfirmedUnavailable(channel, now);
}

/** Earliest expiry for currently excluded channels, for one UI refresh at that point. */
export function unavailableExpiresAt(
  channel: ChannelAvailabilityEvidence,
  now = Date.now(),
): number | null {
  if (!isChannelUnavailable(channel, now)) return null;
  return (
    channel.groupUnavailable?.expiresAt ??
    channel.checkedAt! + AVAILABILITY_FAILURE_TTL_MS
  );
}
