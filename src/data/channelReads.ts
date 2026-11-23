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
  CHANNEL_SELECT,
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
  const select = channelSelect(now);
  const groupedSql = `WITH candidates AS (${select}${where}), ranked AS (
      SELECT candidates.*, ROW_NUMBER() OVER (
        PARTITION BY groupKey ORDER BY ${representativeOrder}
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
    const groups = await db.getAllAsync<{
      groupKey: string;
      observedAt: number | null;
      expiresAt: number | null;
    }>(
      `SELECT c.groupKey,
        CASE WHEN SUM(${confirmedUnavailableSql("c", now)}) = COUNT(*) THEN MAX(c.checkedAt) END AS observedAt,
        CASE WHEN SUM(${confirmedUnavailableSql("c", now)}) = COUNT(*) THEN MIN(c.checkedAt) + ${AVAILABILITY_FAILURE_TTL_MS} END AS expiresAt
       FROM channels c JOIN sources s ON s.id = c.sourceId
       WHERE c.groupKey IN (${batch.map(() => "?").join(",")})
         AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}
       GROUP BY c.groupKey`,
      batch,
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
    `${CHANNEL_SELECT} WHERE c.id IN (
       SELECT (
         SELECT c.id FROM channels c JOIN sources s ON s.id = c.sourceId
         ${where} AND c.groupKey = f.groupKey AND s.enabled = 0
         ORDER BY s.createdAt, c.sourceId, c.sortIndex, c.id LIMIT 1
       ) FROM favorite_groups f
       WHERE NOT EXISTS (
         SELECT 1 FROM channels c JOIN sources s ON s.id = c.sourceId
         WHERE c.groupKey = f.groupKey AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}
       )
     ) ORDER BY fg.createdAt DESC, c.id`,
    params,
  );
  return rows.map(mapChannel);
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
    `SELECT c.groupKey, c.sourceId, c.name, c.groupName, c.tvgId,
       c.countries, ${EFFECTIVE_LANGUAGES} AS languages
     FROM channels c JOIN sources s ON s.id = c.sourceId${where}`,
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
  const row = await db.getFirstAsync<{ total: number }>(
    `SELECT COUNT(${query.includeVariants ? "*" : "DISTINCT c.groupKey"}) AS total
     FROM channels c JOIN sources s ON s.id = c.sourceId${where}`,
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
    `${CHANNEL_SELECT} WHERE c.groupKey = ? AND c.active = 1 AND s.enabled = 1 AND ${VISIBLE_CHANNEL}
     ORDER BY ${confirmedUnavailableSql("c", now)},
       COALESCE(c.id = rg.preferredChannelId, 0) DESC,
       c.qualityRank IS NOT NULL, c.qualityRank,
       s.createdAt, c.sourceId, c.sortIndex, c.id`,
    [groupKey],
  );
  return rows.map(mapChannel);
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
