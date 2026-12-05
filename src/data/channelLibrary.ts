import { cleanUnreferenced, VISIBLE_CHANNEL } from "./channelSql";
import { RepositoryError, type SqlExecutor } from "./sql";
import { MIRROR_MEMBER_KEYS } from "./mirrorGroups";

/**
 * 收藏和最近观看按逻辑频道（groupKey）保存，同一频道的其它来源可继续使用。
 * 每个函数都在调用方的独占事务中执行。
 */

export async function toggleFavorite(
  tx: SqlExecutor,
  channelId: string,
  now: number,
): Promise<boolean> {
  const channel = await tx.getFirstAsync<{
    id: string;
    groupKey: string;
  }>("SELECT id, groupKey FROM channels WHERE id = ?", [channelId]);
  if (!channel) throw new RepositoryError("channel_missing");
  const existing = await tx.getFirstAsync<{ groupKey: string }>(
    "SELECT groupKey FROM favorite_groups WHERE groupKey = ?",
    [channel.groupKey],
  );
  const favorite = !existing;
  if (favorite) {
    const active = await tx.getFirstAsync<{ id: string }>(
      `SELECT c.id FROM channels c JOIN sources s ON s.id = c.sourceId
       WHERE c.groupKey IN (${MIRROR_MEMBER_KEYS}) AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL} LIMIT 1`,
      [channel.groupKey, channel.groupKey],
    );
    if (!active) throw new RepositoryError("channel_missing");
    await tx.runAsync(
      `INSERT OR IGNORE INTO favorite_groups(groupKey,createdAt) SELECT rawKey,? FROM (${MIRROR_MEMBER_KEYS})`,
      [now, channel.groupKey, channel.groupKey],
    );
  } else
    await tx.runAsync(
      `DELETE FROM favorite_groups WHERE groupKey IN (${MIRROR_MEMBER_KEYS})`,
      [channel.groupKey, channel.groupKey],
    );
  await cleanUnreferenced(tx);
  return favorite;
}

/** 保留最近的 100 个逻辑频道。 */
export async function recordRecent(
  tx: SqlExecutor,
  channelId: string,
  now: number,
): Promise<boolean> {
  const channel = await tx.getFirstAsync<{
    id: string;
    groupKey: string;
  }>(
    `SELECT c.id, c.groupKey FROM channels c JOIN sources s ON s.id = c.sourceId
     WHERE c.id = ? AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}`,
    [channelId],
  );
  if (!channel) return false;
  await tx.runAsync(
    `INSERT INTO recent_groups(groupKey,preferredChannelId,lastPlayedAt)
     SELECT rawKey,?,? FROM (${MIRROR_MEMBER_KEYS}) WHERE 1 ON CONFLICT(groupKey) DO UPDATE SET
     preferredChannelId=excluded.preferredChannelId,
     lastPlayedAt=excluded.lastPlayedAt`,
    [channel.id, now, channel.groupKey, channel.groupKey],
  );
  await tx.runAsync(
    `WITH viewed AS (SELECT r.groupKey,COALESCE(m.viewKey,r.groupKey) AS viewKey,r.lastPlayedAt
       FROM recent_groups r LEFT JOIN mirror_groups m ON m.rawKey=r.groupKey),
     kept AS (SELECT viewKey FROM viewed GROUP BY viewKey ORDER BY MAX(lastPlayedAt) DESC,viewKey LIMIT 100)
     DELETE FROM recent_groups WHERE groupKey IN (SELECT groupKey FROM viewed WHERE viewKey NOT IN (SELECT viewKey FROM kept))`,
  );
  return cleanUnreferenced(tx);
}

export async function removeRecent(
  tx: SqlExecutor,
  channelId: string,
): Promise<void> {
  const item = await tx.getFirstAsync<{ groupKey: string }>(
    "SELECT groupKey FROM channels WHERE id=?",
    [channelId],
  );
  if (!item) return;
  await tx.runAsync(
    `DELETE FROM recent_groups WHERE groupKey IN (${MIRROR_MEMBER_KEYS})`,
    [item.groupKey, item.groupKey],
  );
  await cleanUnreferenced(tx);
}

export async function clearRecent(tx: SqlExecutor): Promise<void> {
  await tx.runAsync("DELETE FROM recent_groups");
  await cleanUnreferenced(tx);
}
