import {
  normalizeCountries,
  normalizeLanguages,
} from "../domain/channelFacets";
import { m3uNameGroupKey, m3uNameGroupKeys } from "../domain/channelSources";
import { isPlaylistUpdateTimestamp } from "../domain/txtPlaylist";
import type { SqlExecutor } from "./sql";
import { applyLegacyGroupMoves } from "./txtGroupMigration";

interface LegacySource {
  id: string;
  kind: string;
  location: string;
  hasM3uMetadata: number;
}

interface LegacyRoute {
  id: string;
  identityKey: string;
  groupKey: string;
  tvgId: string | null;
  streamUrl: string;
  name: string;
  groupName: string;
  countries: string;
  languages: string;
  active: number;
}

async function isM3uSource(
  tx: SqlExecutor,
  source: LegacySource,
): Promise<boolean> {
  if (source.kind === "url")
    return (
      !!source.hasM3uMetadata ||
      /\.m3u8?$/i.test(source.location.split(/[?#]/, 1)[0])
    );
  const saved = await tx.getFirstAsync<{ content: string }>(
    "SELECT content FROM sources WHERE id = ?",
    [source.id],
  );
  return (
    /^\s*#EXTM3U(?:\s|$)/i.test(saved?.content ?? "") ||
    /^\s*#EXTINF:/im.test(saved?.content ?? "")
  );
}

/** 旧远程来源没有保存原文，格式不明确的来源留到下一次刷新时处理。 */
export async function migrateLegacyM3uGroups(tx: SqlExecutor): Promise<void> {
  const sources = await tx.getAllAsync<LegacySource>(
    `SELECT s.id, s.kind, s.location, EXISTS(
       SELECT 1 FROM channels c WHERE c.sourceId = s.id AND
         (c.tvgId IS NOT NULL OR c.logoUrl IS NOT NULL OR c.countries <> '' OR
          c.languages <> '' OR c.qualityLabel IS NOT NULL)
     ) AS hasM3uMetadata FROM sources s
     WHERE EXISTS(SELECT 1 FROM channels c WHERE c.sourceId = s.id AND
       ((c.groupKey = c.identityKey AND c.groupKey GLOB 'url:*') OR c.groupName = '更新时间'))`,
  );
  for (const source of sources) {
    if (!(await isM3uSource(tx, source))) continue;
    const notices = await tx.getAllAsync<{ id: string; name: string }>(
      "SELECT id, name FROM channels WHERE sourceId = ? AND groupName = '更新时间' AND active = 1 AND groupKey NOT LIKE 'txt:%'",
      [source.id],
    );
    for (const notice of notices)
      if (isPlaylistUpdateTimestamp("更新时间", notice.name))
        await tx.runAsync("UPDATE channels SET active = 0 WHERE id = ?", [
          notice.id,
        ]);
    const routes = await tx.getAllAsync<LegacyRoute>(
      `SELECT id, identityKey, groupKey, tvgId, streamUrl, name, groupName, countries, languages, active
       FROM channels WHERE sourceId = ? AND groupKey NOT LIKE 'txt:%' AND groupKey NOT LIKE 'iptv:%'
         AND (groupKey = identityKey OR groupKey LIKE 'm3u:%')`,
      [source.id],
    );
    const rows = routes.map((route) => ({
      ...route,
      countries: normalizeCountries(route.countries),
      languages: normalizeLanguages(route.languages),
    }));
    const knownKeys = new Set(
      rows.map((row) => row.groupKey).filter((key) => key.startsWith("m3u:")),
    );
    const grouped = m3uNameGroupKeys(
      source.id,
      rows.filter((row) => row.active),
      knownKeys,
    );
    const moves = rows.flatMap((row) => {
      const newKey = m3uNameGroupKey(source.id, row);
      return grouped.has(newKey)
        ? [{ id: row.id, oldKey: row.groupKey, newKey }]
        : [];
    });
    await applyLegacyGroupMoves(tx, source.id, moves);
  }
}
