import type {
  Channel,
  ChannelCatalogMetadata,
  ChannelQuery,
} from "../domain/types";
import { groupLabel, splitGroups, UNGROUPED } from "../domain/channelLabels";
import {
  normalizeCountries,
  normalizeLanguages,
  type FacetChannel,
} from "../domain/channelFacets";
import type { SqlExecutor } from "./sql";
import {
  AVAILABILITY_FAILURE_TTL_MS,
  isConfirmedUnavailable,
} from "../domain/channelAvailability";
import {
  MIRROR_JOIN,
  VIEW_GROUP_KEY,
  EFFECTIVE_LANGUAGES,
  channelFilter,
  groupOrder,
  mapChannel,
  type RawChannel,
  VISIBLE_CHANNEL,
  channelSelect,
  confirmedUnavailableSql,
} from "./channelSql";

/** 仓库列表方法背后的只读频道查询。 */

/** 匹配筛选条件的频道；未请求备用线路时，每个逻辑频道只返回一行。 */
export async function queryChannels(
  db: SqlExecutor,
  query: ChannelQuery,
  now = Date.now(),
): Promise<Channel[]> {
  const { where, params } = channelFilter(query);
  const representativeOrder =
    query.mode === "recent"
      ? "routeUnavailable, (id = preferredChannelId) DESC, qualityRank IS NULL, qualityRank, sourceCreatedAt, sourceId, sortIndex, id"
      : "routeUnavailable, qualityRank IS NULL, qualityRank, sourceCreatedAt, sourceId, sortIndex, id";
  const order =
    query.mode === "recent"
      ? "lastPlayedAt DESC, id"
      : query.mode === "favorites"
        ? "routeUnavailable, favoriteCreatedAt DESC, id"
        : "routeUnavailable, sourceCreatedAt, sourceId, sortIndex, id";
  let page = "";
  if (query.limit !== undefined || query.offset) {
    page = " LIMIT ? OFFSET ?";
    params.push(query.limit ?? -1, query.offset ?? 0);
  }
  const select = channelSelect(now, query.rawGroups);
  const groupedSql = `WITH candidates AS (${select}${where}), ranked AS (
      SELECT candidates.*, ROW_NUMBER() OVER (
        PARTITION BY viewGroupKey ORDER BY ${representativeOrder}
      ) AS groupRow FROM candidates
    ) SELECT * FROM ranked WHERE groupRow = 1 ORDER BY ${order}${page}`;
  const rows = await db.getAllAsync<RawChannel>(
    query.includeVariants
      ? `${select}${where} ORDER BY ${order}${page}`
      : groupedSql,
    params,
  );
  const channels = rows.map(mapChannel);
  if (query.includeVariants || !channels.length) return channels;
  // Group evidence includes every playable route, even if the chosen row was
  // selected by a source/name/language filter. One unconfirmed backup keeps it selectable.
  const windows = new Map<string, Channel["groupUnavailable"]>();
  const keys = [
    ...new Set(
      channels
        .filter((row) => isConfirmedUnavailable(row, now))
        .map((row) => row.groupKey!)
        .filter(Boolean),
    ),
  ];
  for (let start = 0; start < keys.length; start += 400) {
    const batch = keys.slice(start, start + 400);
    const marks = batch.map(() => "?").join(",");
    const groupKey = query.rawGroups ? "c.groupKey" : VIEW_GROUP_KEY;
    const mirrorMembers = query.rawGroups
      ? ""
      : ` OR c.groupKey IN (
      SELECT rawKey FROM mirror_groups WHERE viewKey IN (${marks})
    )`;
    const groups = await db.getAllAsync<{
      groupKey: string;
      observedAt: number | null;
      expiresAt: number | null;
    }>(
      `SELECT ${groupKey} AS groupKey,
        CASE WHEN SUM(${confirmedUnavailableSql("c", now)}) = COUNT(*) THEN MAX(c.checkedAt) END AS observedAt,
        CASE WHEN SUM(${confirmedUnavailableSql("c", now)}) = COUNT(*) THEN MIN(c.checkedAt) + ${AVAILABILITY_FAILURE_TTL_MS} END AS expiresAt
       FROM channels c JOIN sources s ON s.id = c.sourceId
       ${query.rawGroups ? "" : MIRROR_JOIN}
       WHERE (c.groupKey IN (${marks})${mirrorMembers})
         AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}
       GROUP BY ${groupKey}`,
      query.rawGroups ? batch : [...batch, ...batch],
    );
    for (const group of groups)
      windows.set(
        group.groupKey,
        group.observedAt !== null && group.expiresAt !== null
          ? { observedAt: group.observedAt, expiresAt: group.expiresAt }
          : null,
      );
  }
  return channels.map((row) => ({
    ...row,
    groupUnavailable: windows.get(row.groupKey!) ?? null,
  }));
}

/** 每个只能通过停用来源恢复的收藏频道，选取最早导入且匹配搜索的来源。 */
export async function queryFavoritesFromDisabledSources(
  db: SqlExecutor,
  search?: string,
): Promise<Channel[]> {
  const { where, params } = channelFilter({ includeDisabled: true, search });
  const rows = await db.getAllAsync<RawChannel>(
    `WITH enabled AS (
       SELECT DISTINCT ${VIEW_GROUP_KEY} AS key
       FROM channels c JOIN sources s ON s.id = c.sourceId ${MIRROR_JOIN}
       WHERE c.groupKey IN (SELECT groupKey FROM favorite_groups)
         AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}
     ), ranked AS (
       SELECT c.id, ROW_NUMBER() OVER (PARTITION BY ${VIEW_GROUP_KEY}
         ORDER BY s.createdAt, c.sourceId, c.sortIndex, c.id) AS ordinal
       FROM channels c JOIN sources s ON s.id = c.sourceId ${MIRROR_JOIN}
       ${where} AND s.enabled = 0 AND c.groupKey IN (SELECT groupKey FROM favorite_groups)
         AND ${VIEW_GROUP_KEY} NOT IN (SELECT key FROM enabled)
     ) ${channelSelect()} WHERE c.id IN (SELECT id FROM ranked WHERE ordinal = 1)
       ORDER BY fg.createdAt DESC, c.id`,
    params,
  );
  return rows.map(mapChannel);
}

/** 仍在任一节目单中的频道（包括停用和主动隐藏）都不算下架。 */
export async function queryRemovedFavorites(
  db: SqlExecutor,
  search?: string,
): Promise<Channel[]> {
  const { where, params } = channelFilter({
    mode: "favorites",
    includeInactive: true,
    search,
  });
  const rows = await db.getAllAsync<RawChannel>(
    `WITH present AS (
       SELECT DISTINCT ${VIEW_GROUP_KEY} AS key
       FROM channels c ${MIRROR_JOIN} WHERE c.active = 1
     ), ranked AS (
       SELECT c.id, ROW_NUMBER() OVER (PARTITION BY ${VIEW_GROUP_KEY}
         ORDER BY c.lastSeenRevision DESC, c.id) AS ordinal
       FROM channels c JOIN sources s ON s.id = c.sourceId ${MIRROR_JOIN}
       ${where} AND c.active = 0 AND ${VIEW_GROUP_KEY} NOT IN (SELECT key FROM present)
     ) ${channelSelect()} WHERE c.id IN (SELECT id FROM ranked WHERE ordinal = 1)
       ORDER BY fg.createdAt DESC, c.id`,
    params,
  );
  return rows.map((row) => ({ ...mapChannel(row), removedFromPlaylist: true }));
}

/** 一次读取所有有效线路的分类字段。 */
export async function queryChannelCatalogMetadata(
  db: SqlExecutor,
  query: Pick<
    ChannelQuery,
    "sourceId" | "includeDisabled" | "includeHidden"
  > = {},
): Promise<ChannelCatalogMetadata[]> {
  const { where, params } = channelFilter(query);
  const rows = await db.getAllAsync<
    Omit<ChannelCatalogMetadata, "countries" | "languages"> & {
      countries: string;
      languages: string;
    }
  >(
    `SELECT ${VIEW_GROUP_KEY} AS groupKey, c.sourceId, c.name, c.groupName, c.tvgId,
       c.countries, ${EFFECTIVE_LANGUAGES} AS languages
     FROM channels c JOIN sources s ON s.id = c.sourceId ${MIRROR_JOIN}${where}`,
    params,
  );
  return rows.map((row) => ({
    ...row,
    countries: normalizeCountries(row.countries),
    languages: normalizeLanguages(row.languages),
  }));
}

/** 与 queryChannels 使用相同筛选条件的行数，忽略分页。 */
export async function countChannelRows(
  db: SqlExecutor,
  query: ChannelQuery,
): Promise<number> {
  const { where, params } = channelFilter(query);
  const grouped = !query.includeVariants && !query.rawGroups;
  const count = query.includeVariants
    ? "*"
    : `DISTINCT ${grouped ? VIEW_GROUP_KEY : "c.groupKey"}`;
  const row = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(${count}) AS total
     FROM channels c JOIN sources s ON s.id = c.sourceId ${grouped ? MIRROR_JOIN : ""}${where}`,
    params,
  );
  return row?.total ?? 0;
}

/** 有效备选来源：上次播放的优先，其次是未标注版本的主线路，最后按清晰度从低到高排列。 */
export async function queryChannelSources(
  db: SqlExecutor,
  groupKey: string,
  now = Date.now(),
): Promise<Channel[]> {
  if (!groupKey) return [];
  const rows = await db.getAllAsync<RawChannel>(
    `WITH requested(key) AS (
       SELECT COALESCE((SELECT viewKey FROM mirror_groups WHERE rawKey = ? LIMIT 1), ?)
     ), members(key) AS (
       SELECT key FROM requested UNION SELECT rawKey FROM mirror_groups WHERE viewKey = (SELECT key FROM requested)
     )
     ${channelSelect(now)} WHERE c.groupKey IN (SELECT key FROM members)
       AND ${VIEW_GROUP_KEY} = (SELECT key FROM requested)
       AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}
     ORDER BY ${confirmedUnavailableSql("c", now)},
       c.lastPlayableAt DESC,
       COALESCE(c.id = rg.preferredChannelId, 0) DESC,
       c.qualityRank IS NOT NULL, c.qualityRank,
       s.createdAt, c.sourceId, c.sortIndex, c.id`,
    [groupKey, groupKey],
  );
  return rows.map(mapChannel);
}

/** 一次查询批量读取多个逻辑频道的全部可见线路，避免分类测速串行往返 SQLite。 */
export async function queryChannelSourcesBatch(
  db: SqlExecutor,
  groupKeys: readonly string[],
  now = Date.now(),
): Promise<Map<string, Channel[]>> {
  const uniqueKeys = [...new Set(groupKeys.filter(Boolean))];
  const result = new Map<string, Channel[]>();
  if (!uniqueKeys.length) return result;
  for (let start = 0; start < uniqueKeys.length; start += 200) {
    const batch = uniqueKeys.slice(start, start + 200);
    const values = batch.map(() => "(?)").join(",");
    const aliases = await db.getAllAsync<{ rawKey: string; viewKey: string }>(
      `WITH input(rawKey) AS (VALUES ${values})
       SELECT input.rawKey, COALESCE(mg.viewKey, input.rawKey) AS viewKey
       FROM input LEFT JOIN mirror_groups mg ON mg.rawKey = input.rawKey`,
      batch,
    );
    const rows = await db.getAllAsync<RawChannel>(
      `WITH input(rawKey) AS (VALUES ${values}),
       view_keys(viewKey) AS (
         SELECT DISTINCT COALESCE(mg.viewKey, input.rawKey)
         FROM input LEFT JOIN mirror_groups mg ON mg.rawKey = input.rawKey
       ), members(key) AS (
         SELECT viewKey FROM view_keys
         UNION
         SELECT rawKey FROM mirror_groups WHERE viewKey IN (SELECT viewKey FROM view_keys)
       )
       ${channelSelect(now)} WHERE c.groupKey IN (SELECT key FROM members)
         AND ${VIEW_GROUP_KEY} IN (SELECT viewKey FROM view_keys)
         AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}
       ORDER BY ${confirmedUnavailableSql("c", now)},
         c.lastPlayableAt DESC,
         COALESCE(c.id = rg.preferredChannelId, 0) DESC,
         c.qualityRank IS NOT NULL, c.qualityRank,
         s.createdAt, c.sourceId, c.sortIndex, c.id`,
      batch,
    );
    const byViewKey = new Map<string, Channel[]>();
    for (const row of rows) {
      const mapped = mapChannel(row);
      const key = mapped.groupKey ?? mapped.id;
      const list = byViewKey.get(key);
      if (list) list.push(mapped);
      else byViewKey.set(key, [mapped]);
    }
    for (const { rawKey, viewKey } of aliases) {
      const list = byViewKey.get(viewKey);
      if (list) result.set(rawKey, list);
    }
  }
  return result;
}

/** 有效频道的分组名称，排序后将“未分组”放在最后。 */
export async function queryGroups(
  db: SqlExecutor,
  sourceId?: string,
): Promise<string[]> {
  const rows = await db.getAllAsync<{ groupName: string }>(
    `SELECT DISTINCT c.groupName FROM channels c JOIN sources s ON s.id = c.sourceId
     WHERE c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}${sourceId ? " AND c.sourceId = ?" : ""}`,
    sourceId ? [sourceId] : [],
  );
  const groups = new Set(rows.flatMap((row) => splitGroups(row.groupName)));
  const ungrouped = groups.delete(UNGROUPED);
  const sorted = [...groups].sort((left, right) =>
    groupOrder.compare(groupLabel(left), groupLabel(right)),
  );
  return ungrouped ? [...sorted, UNGROUPED] : sorted;
}

/** 活跃频道的不同维度组合，用于缩小筛选选项。 */
export async function queryFacetRows(
  db: SqlExecutor,
  sourceId?: string,
): Promise<FacetChannel[]> {
  const rows = await db.getAllAsync<{
    countries: string;
    languages: string;
    groupName: string;
  }>(
    `SELECT DISTINCT c.countries, ${EFFECTIVE_LANGUAGES} AS languages, c.groupName
     FROM channels c JOIN sources s ON s.id = c.sourceId
     WHERE c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}${sourceId ? " AND c.sourceId = ?" : ""}`,
    sourceId ? [sourceId] : [],
  );
  return rows.map((row) => ({
    ...row,
    countries: normalizeCountries(row.countries),
    languages: normalizeLanguages(row.languages),
  }));
}
