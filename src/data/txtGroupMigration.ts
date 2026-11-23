import { txtChannelGroupKey } from "../domain/channelSources";
import { looksLikeTxtPlaylist } from "../domain/txtPlaylist";
import type { SqlExecutor } from "./sql";
import { migrateTxtTvState } from "./txtTvStateMigration";

export interface TxtGroupMove {
  id: string;
  oldKey: string;
  newKey: string;
}

/** The caller has updated the route rows and owns the exclusive transaction.
 * Include unchanged old members of each destination to preserve mixed visibility. */
export async function migrateTxtGroupState(
  tx: SqlExecutor,
  sourceId: string,
  moves: readonly TxtGroupMove[],
): Promise<void> {
  if (!moves.some((move) => move.oldKey !== move.newKey)) return;
  await tx.execAsync(`
    CREATE TEMP TABLE IF NOT EXISTS txt_moves (
      id TEXT PRIMARY KEY, oldKey TEXT NOT NULL, newKey TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS temp.txt_moves_old ON txt_moves(oldKey);
    DELETE FROM txt_moves;
  `);
  for (let start = 0; start < moves.length; start += 300) {
    const batch = moves.slice(start, start + 300);
    await tx.runAsync(
      `INSERT INTO txt_moves(id, oldKey, newKey) VALUES ${batch.map(() => "(?,?,?)").join(",")}`,
      batch.flatMap(({ id, oldKey, newKey }) => [id, oldKey, newKey]),
    );
  }
  // A URL identity can still belong to other sources. Keep those favorites.
  await tx.execAsync(`
    INSERT INTO favorite_groups(groupKey, createdAt)
      SELECT m.newKey, MIN(f.createdAt)
      FROM txt_moves m JOIN favorite_groups f ON f.groupKey = m.oldKey
      GROUP BY m.newKey
      ON CONFLICT(groupKey) DO UPDATE SET createdAt = MIN(createdAt, excluded.createdAt);
    DELETE FROM favorite_groups WHERE groupKey IN (SELECT oldKey FROM txt_moves)
      AND NOT EXISTS (SELECT 1 FROM channels c WHERE c.groupKey = favorite_groups.groupKey);

    CREATE TEMP TABLE txt_recents AS
      SELECT r.groupKey AS oldKey,
        COALESCE(c.groupKey, (SELECT MIN(m.newKey) FROM txt_moves m WHERE m.oldKey = r.groupKey)) AS newKey,
        r.preferredChannelId, r.lastPlayedAt
      FROM recent_groups r LEFT JOIN channels c ON c.id = r.preferredChannelId
      WHERE r.groupKey IN (SELECT oldKey FROM txt_moves);
    DELETE FROM recent_groups WHERE groupKey IN
      (SELECT oldKey FROM txt_recents WHERE oldKey <> newKey);
    INSERT INTO recent_groups(groupKey, preferredChannelId, lastPlayedAt)
      SELECT newKey, preferredChannelId, lastPlayedAt FROM txt_recents WHERE oldKey <> newKey
      ON CONFLICT(groupKey) DO UPDATE SET preferredChannelId = excluded.preferredChannelId,
        lastPlayedAt = excluded.lastPlayedAt
      WHERE excluded.lastPlayedAt > recent_groups.lastPlayedAt OR
        (excluded.lastPlayedAt = recent_groups.lastPlayedAt AND
         COALESCE(excluded.preferredChannelId, '') > COALESCE(recent_groups.preferredChannelId, ''));
    DROP TABLE txt_recents;
  `);
  // Take the snapshot before removing old choices. A group stays shown if any
  // previous member was shown; unrelated hidden tombstones remain untouched.
  await tx.runAsync(
    `CREATE TEMP TABLE txt_choices AS SELECT m.newKey,
        MIN(CASE WHEN h.groupKey IS NULL THEN 0 ELSE 1 END) AS hidden
       FROM txt_moves m LEFT JOIN source_hidden_groups h
       ON h.groupKey = m.oldKey AND h.sourceId = ? GROUP BY m.newKey`,
    [sourceId],
  );
  await tx.runAsync(
    `DELETE FROM source_hidden_groups WHERE sourceId = ? AND
      (groupKey IN (SELECT newKey FROM txt_choices WHERE hidden = 0) OR
       (groupKey IN (SELECT oldKey FROM txt_moves) AND NOT EXISTS (
          SELECT 1 FROM channels c WHERE c.sourceId = source_hidden_groups.sourceId
            AND c.groupKey = source_hidden_groups.groupKey)))`,
    [sourceId],
  );
  await tx.runAsync(
    `INSERT OR IGNORE INTO source_hidden_groups(sourceId, groupKey)
      SELECT ?, newKey FROM txt_choices WHERE hidden = 1`,
    [sourceId],
  );
  await tx.execAsync("DROP TABLE txt_choices; DROP TABLE txt_moves;");
  await migrateTxtTvState(tx, moves);
}

interface LegacySource {
  id: string;
  kind: string;
  location: string;
}

async function isLegacyTxt(
  tx: SqlExecutor,
  source: LegacySource,
): Promise<boolean> {
  if (source.kind === "file") {
    const file = await tx.getFirstAsync<{ content: string | null }>(
      "SELECT content FROM sources WHERE id = ?",
      [source.id],
    );
    const text = file?.content ?? "";
    return (
      !/^\s*#(?:EXTM3U\b|EXTINF:)/im.test(text) && looksLikeTxtPlaylist(text)
    );
  }
  // Remote content was never stored. The filename and absence of M3U metadata
  // are the available offline evidence; ambiguous links wait for a refresh.
  return /\.txt$/i.test(source.location.split(/[?#]/, 1)[0]);
}

/** Offline upgrade for existing databases and older version-one backups. */
export async function migrateLegacyTxtGroups(tx: SqlExecutor): Promise<void> {
  const sources = await tx.getAllAsync<LegacySource>(
    `SELECT id, kind, location FROM sources s WHERE NOT EXISTS (
       SELECT 1 FROM channels c WHERE c.sourceId = s.id AND
         (c.tvgId IS NOT NULL OR c.logoUrl IS NOT NULL OR c.countries <> '' OR c.languages <> ''
          OR c.qualityLabel IS NOT NULL)
     ) AND EXISTS (SELECT 1 FROM channels c WHERE c.sourceId = s.id AND c.groupKey = c.identityKey)`,
  );
  for (const source of sources) {
    if (!(await isLegacyTxt(tx, source))) continue;
    const rows = await tx.getAllAsync<{
      id: string;
      groupKey: string;
      name: string;
      groupName: string;
    }>(
      `SELECT id, groupKey, name, groupName FROM channels WHERE sourceId = ?
        AND tvgId IS NULL AND identityKey = ('url:' || streamUrl)`,
      [source.id],
    );
    const moves = rows.map((row) => ({
      id: row.id,
      oldKey: row.groupKey,
      newKey: txtChannelGroupKey(source.id, row),
    }));
    await applyLegacyGroupMoves(tx, source.id, moves);
  }
}

/** 批量更新旧频道身份，并在同一事务中继承使用这些身份的本地记录。 */
export async function applyLegacyGroupMoves(
  tx: SqlExecutor,
  sourceId: string,
  moves: readonly TxtGroupMove[],
): Promise<void> {
  const changed = moves.filter((move) => move.oldKey !== move.newKey);
  for (let start = 0; start < changed.length; start += 300) {
    const batch = changed.slice(start, start + 300);
    await tx.runAsync(
      `UPDATE channels SET groupKey = CASE id ${batch.map(() => "WHEN ? THEN ?").join(" ")} END
         WHERE id IN (${batch.map(() => "?").join(",")})`,
      [
        ...batch.flatMap(({ id, newKey }) => [id, newKey]),
        ...batch.map(({ id }) => id),
      ],
    );
  }
  await migrateTxtGroupState(tx, sourceId, moves);
}
