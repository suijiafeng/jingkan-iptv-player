import type { Channel, ParsedChannel } from "../../domain/types";
import { uniqueStreams } from "../../domain/channelSources";
import type { SourceDraftChannel } from "../source/sourceChannelSelection";
import type { SourceDraftStatus } from "../source/sourceDraftCheck";
import { rawTvGroupKey } from "./tvChannelAliases";

export interface TvSourceChoice extends SourceDraftChannel {
  /** Display-only identity. Selection always writes these original source keys. */
  rawKeys: string[];
}

const fingerprint = (row: ParsedChannel) =>
  JSON.stringify([
    row.name,
    row.tvgId,
    row.groupName,
    [...(row.countries ?? [])].sort(),
    [...(row.languages ?? [])].sort(),
  ]);

/** Reuse the repository's verified TV projection, never guess identities by name.
 * Changed/new preview identities remain separate until saved and re-projected.
 */
export function tvSourceChoices(
  sourceId: string,
  draft: readonly SourceDraftChannel[],
  projected: readonly Channel[],
): TvSourceChoice[] {
  const known = new Map<string, { key: string; fingerprints: Set<string> }>();
  for (const row of projected) {
    if (row.sourceId !== sourceId) continue;
    const rawKey = rawTvGroupKey(row);
    const item = known.get(rawKey) ?? {
      key: row.groupKey ?? rawKey,
      fingerprints: new Set<string>(),
    };
    item.fingerprints.add(fingerprint(row));
    known.set(rawKey, item);
  }
  const groups = new Map<string, TvSourceChoice>();
  for (const row of draft) {
    const saved = known.get(row.groupKey);
    const key =
      saved &&
      row.variants.every((variant) =>
        saved.fingerprints.has(fingerprint(variant)),
      )
        ? saved.key
        : row.groupKey;
    const previous = groups.get(key);
    if (previous) {
      previous.rawKeys.push(row.groupKey);
      previous.variants = [...previous.variants, ...row.variants];
    } else {
      groups.set(key, { ...row, groupKey: key, rawKeys: [row.groupKey] });
    }
  }
  return [...groups.values()];
}

export function tvSourceChoiceState(
  row: TvSourceChoice,
  hidden: ReadonlySet<string>,
  statuses: ReadonlyMap<string, SourceDraftStatus>,
) {
  const selected = row.rawKeys.filter((key) => !hidden.has(key)).length;
  const checked =
    selected === row.rawKeys.length ? true : selected === 0 ? false : "mixed";
  const status: SourceDraftStatus = row.rawKeys.some(
    (key) => statuses.get(key) === "available",
  )
    ? "available"
    : row.rawKeys.every((key) => statuses.get(key) === "unavailable")
      ? "unavailable"
      : "unknown";
  return {
    checked,
    selected,
    status,
    lines: uniqueStreams(row.variants).length,
  } as const;
}
