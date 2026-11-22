import { parseDeclaredQuality } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import { isTvCctvKey, tvCctvAlias } from "./tvChannelAliases";

type Profile = readonly [country: string, language: string];
interface NamedGroup {
  rawKey: string;
  name: string;
  feed: string;
  profile: Profile;
  alias?: string;
}
const NAME_PREFIX = "tv:name:";

// Keep punctuation, quality, regional and time-shift labels as part of the name.
export const normalizeTvChannelName = (name: string): string =>
  name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

const codes = (values: readonly string[] | undefined) =>
  [...new Set((values ?? []).map((value) => value.trim().toLowerCase()))]
    .filter(Boolean)
    .sort()
    .join(",");
const compatible = (left: Profile, right: Profile) =>
  left.every(
    (value, index) => !value || !right[index] || value === right[index],
  );
const profileKey = (profile: Profile) => JSON.stringify(profile);

function feedOf(row: Channel): string {
  const id = row.tvgId ?? "";
  const suffix = id.includes("@") ? id.slice(id.lastIndexOf("@") + 1) : "";
  // A feed suffix is identity unless the shared parser explicitly knows its quality.
  const feed =
    suffix && !parseDeclaredQuality(suffix) ? suffix.toLowerCase() : "";
  // These strong regional CCTV-4 IDs must not be weakened by an identical display name.
  const region = /^CCTV4(Asia|Europe|America)\.cn(?:@|$)/i.exec(id)?.[1];
  return JSON.stringify([region?.toLowerCase() ?? "", feed]);
}

function describe(rawKey: string, rows: readonly Channel[]): NamedGroup | null {
  for (const row of rows) {
    const identified = /^CCTV-?(\d+)(Plus|\+)?(?:\.cn)?(?:@[^@]+)?$/i.exec(
      row.tvgId ?? "",
    );
    if (!identified) continue;
    const named = /^CCTV[\s\-‐‑‒–—―]?(\d+)(\+)?/i.exec(
      row.name.normalize("NFKC").trim(),
    );
    // A mislabeled CCTV-5+ must not become a fallback for CCTV-5 (or vice versa).
    if (!named || identified[1] !== named[1] || !!identified[2] !== !!named[2])
      return null;
  }
  const names = new Set(rows.map((row) => normalizeTvChannelName(row.name)));
  const feeds = new Set(rows.map(feedOf));
  const countries = new Set(
    rows.map((row) => codes(row.countries)).filter(Boolean),
  );
  const languages = new Set(
    rows.map((row) => codes(row.languages)).filter(Boolean),
  );
  if (
    names.size !== 1 ||
    feeds.size !== 1 ||
    countries.size > 1 ||
    languages.size > 1
  )
    return null;
  const name = [...names][0];
  if (!name) return null;
  return {
    rawKey,
    name,
    feed: [...feeds][0],
    profile: [[...countries][0] ?? "", [...languages][0] ?? ""],
  };
}

function parseNameKey(
  key: string,
): readonly [string, string, string, string] | null {
  if (!key.startsWith(NAME_PREFIX) || key.length > 8192) return null;
  try {
    const value: unknown = JSON.parse(key.slice(NAME_PREFIX.length));
    return Array.isArray(value) &&
      value.length === 4 &&
      value[0] &&
      value.every((part) => typeof part === "string")
      ? (value as [string, string, string, string])
      : null;
  } catch {
    return null;
  }
}

export function isTvChannelKey(key: string): boolean {
  return isTvCctvKey(key) || parseNameKey(key) !== null;
}

/** For restoring a removed raw identity, never cross a newly explicit feed conflict. */
export function matchesTvNameKey(
  key: string,
  rows: readonly Channel[],
): boolean {
  const parsed = parseNameKey(key);
  const group = describe("", rows);
  return (
    !!parsed &&
    !!group &&
    parsed[0] === group.name &&
    parsed[1] === group.feed &&
    compatible([parsed[2], parsed[3]], group.profile)
  );
}

function maximalProfiles(groups: readonly NamedGroup[]): Profile[] {
  const unique = [
    ...new Map(
      groups.map((group) => [profileKey(group.profile), group.profile]),
    ).values(),
  ];
  const maximal = unique.filter(
    (profile) =>
      !unique.some(
        (other) =>
          profile !== other &&
          compatible(profile, other) &&
          profile.every((value, index) => !value || value === other[index]) &&
          profile.some((value, index) => !value && other[index]),
      ),
  );
  const visited = new Set<Profile>();
  const result: Profile[] = [];
  for (const profile of maximal) {
    if (visited.has(profile)) continue;
    const component = [profile];
    visited.add(profile);
    for (let index = 0; index < component.length; index++)
      for (const other of maximal)
        if (!visited.has(other) && compatible(component[index], other)) {
          visited.add(other);
          component.push(other);
        }
    // Partial metadata can combine only when the whole component agrees. Unknown
    // country/language must not connect conflicting explicit versions transitively.
    if (
      component.every((left) =>
        component.every((right) => compatible(left, right)),
      )
    )
      result.push([
        component.find((item) => item[0])?.[0] ?? "",
        component.find((item) => item[1])?.[1] ?? "",
      ]);
    else result.push(...component);
  }
  return result;
}

/** A projection only: the raw identity and its rows are never rewritten or split. */
export function buildTvGroupKeys(
  rawGroups: ReadonlyMap<string, Channel[]>,
): Map<string, string> {
  const keys = new Map<string, string>();
  const names = new Map<string, NamedGroup[]>();
  const add = (group: NamedGroup) => {
    const bucket = JSON.stringify([group.name, group.feed]);
    const members = names.get(bucket) ?? [];
    members.push(group);
    names.set(bucket, members);
  };
  for (const [rawKey, rows] of rawGroups) {
    const aliases = rows.map(tvCctvAlias);
    const alias = aliases[0];
    if (alias && aliases.every((value) => value === alias)) {
      keys.set(rawKey, alias);
      // An ordinary ID with the exact same display name may join this proven
      // service; its existing key remains the anchor even across quality names.
      for (const row of rows) {
        const group = describe(rawKey, [row]);
        if (group)
          add({
            ...group,
            alias,
            // The existing whitelist identifies Mandarin feeds in China even when
            // their custom playlist omits metadata. Do not make this a wildcard.
            profile: [group.profile[0] || "cn", group.profile[1] || "zh"],
          });
      }
      continue;
    }
    if (aliases.some(Boolean)) continue;
    const group = describe(rawKey, rows);
    if (!group) continue;
    add(group);
  }
  for (const groups of names.values()) {
    if (groups.length < 2) continue;
    const profiles = maximalProfiles(groups);
    const partitions = new Map<string, NamedGroup[]>();
    for (const group of groups) {
      if (group.alias) continue;
      const candidates = profiles.filter((profile) =>
        compatible(profile, group.profile),
      );
      const anchors = candidates.map(
        (profile) =>
          new Set(
            groups
              .filter(
                (other) => other.alias && compatible(profile, other.profile),
              )
              .map((other) => other.alias!),
          ),
      );
      const aliases = new Set(anchors.flatMap((set) => [...set]));
      if (aliases.size === 1 && anchors.every((set) => set.size === 1)) {
        keys.set(group.rawKey, [...aliases][0]);
        continue;
      }
      const profile = candidates.length === 1 ? candidates[0] : group.profile;
      const key =
        NAME_PREFIX + JSON.stringify([group.name, group.feed, ...profile]);
      const members = partitions.get(key) ?? [];
      members.push(group);
      partitions.set(key, members);
    }
    for (const [key, members] of partitions)
      if (members.length > 1 && key.length <= 8192)
        for (const group of members) keys.set(group.rawKey, key);
  }
  return keys;
}
