import { compareLabels } from "../i18n/core";
import { M3U_LIMITS, utf8ByteLength } from "../domain/m3u";
import { synchronizeChecks, synchronizeStreamLanguages } from "./availability";
import type {
  Channel,
  ChannelQuery,
  ImportPreview,
  Source,
} from "../domain/types";
import { normalizeRemoteUrl } from "../domain/url";
import { UNGROUPED } from "../domain/channelLabels";
import {
  normalizeCountries,
  normalizeLanguages,
} from "../domain/channelFacets";
import {
  m3uNameGroupKey,
  m3uNameGroupKeys,
  parsedChannelGroupKey,
} from "../domain/channelSources";
import { migrateTxtGroupState } from "./txtGroupMigration";
import { readKnownM3uGroupKeys } from "./sourceVisibility";
import {
  AVAILABILITY_FAILURE_TTL_MS,
  AVAILABILITY_OK_TTL_MS,
} from "../domain/channelAvailability";
import { RepositoryError, type SqlExecutor, type SqlValue } from "./sql";

/** 仓库共用的 SQL 片段、数据行映射及批量写入。 */

export interface RawSource extends Omit<Source, "enabled"> {
  enabled: number;
  content?: string | null;
}
export interface RawChannel extends Omit<
  Channel,
  | "active"
  | "favorite"
  | "countries"
  | "languages"
  | "visible"
  | "sourceEnabled"
> {
  active: number;
  favorite: number;
  countries: string;
  languages: string;
  lookupLanguages?: string;
  effectiveLanguages?: string;
  streamLanguages?: string;
  favoriteCreatedAt?: number | null;
  sourceCreatedAt?: number;
  groupRow?: number;
  viewGroupKey?: string;
  preferredChannelId?: string | null;
  sourceEnabled?: number;
  visible?: number;
  routeUnavailable?: number;
}

/** 只作用于同一来源的原始逻辑组，不改变其它来源的备用线路。 */
export const VISIBLE_CHANNEL = `NOT EXISTS (SELECT 1 FROM source_hidden_groups vh
  WHERE vh.sourceId = c.sourceId AND vh.groupKey = c.groupKey)`;

/** Only trusted aliases and finite clock values are used to construct these fragments. */
export function confirmedUnavailableSql(
  alias: string,
  now = Date.now(),
): string {
  const clock = Math.trunc(Number.isFinite(now) ? now : Date.now());
  return `CASE WHEN ${alias}.checkStatus = 'unreachable' AND ${alias}.checkFailureKind = 'definite'
    AND ${alias}.checkedAt <= ${clock} AND ${alias}.checkedAt > ${clock - AVAILABILITY_FAILURE_TTL_MS}
    THEN 1 ELSE 0 END`;
}

/**
 * 频道展示和筛选使用的语言：节目单标注优先，其次是 iptv-org 查询结果，
 * 再次是可用性检测时媒体流自己声明的音轨语言，然后按节目单分组顺序
 * 使用用户设置的分组语言，最后使用整个来源的默认语言。
 * 查询要求将 channels 表作为 c，与作为 s 的 sources 表连接。
 * 排序引用内层投影，兼容旧 SQLite 对关联子查询 ORDER BY 的名称解析。
 */
export const EFFECTIVE_LANGUAGES = `COALESCE(
  NULLIF(c.languages, ''),
  NULLIF(c.lookupLanguages, ''),
  NULLIF(c.streamLanguages, ''),
  (SELECT group_concat(language, ';') FROM (
    SELECT g.language,
      instr(';' || c.groupName || ';', ';' || g.groupName || ';') AS groupPosition
    FROM source_group_languages g
    WHERE g.sourceId = c.sourceId
      AND instr(';' || c.groupName || ';', ';' || g.groupName || ';') > 0
    ORDER BY groupPosition)),
  NULLIF(s.defaultLanguage, ''),
  '')`;

export const SOURCE_SELECT = `SELECT s.id, s.name, s.kind, s.location, s.createdAt, s.lastSuccessAt,
  s.lastErrorCategory, s.revision, s.enabled,
  (SELECT COUNT(DISTINCT c.groupKey) FROM channels c
    WHERE c.sourceId = s.id AND c.active = 1) AS channelCount,
  (SELECT COUNT(DISTINCT c.groupKey) FROM channels c
    WHERE c.sourceId = s.id AND c.active = 1 AND ${VISIBLE_CHANNEL}) AS visibleChannelCount,
  (SELECT COUNT(DISTINCT c.streamUrl) FROM channels c
    WHERE c.sourceId = s.id AND c.active = 1) AS addressCount,
  (SELECT COUNT(DISTINCT c.groupKey) FROM channels c JOIN favorite_groups f ON f.groupKey = c.groupKey
    WHERE c.sourceId = s.id AND c.active = 1) AS favoriteCount,
  (SELECT COUNT(DISTINCT c.streamUrl) FROM channels c
    WHERE c.sourceId = s.id AND c.active = 1 AND c.checkStatus = 'ok') AS reachableCount,
  (SELECT COUNT(DISTINCT c.streamUrl) FROM channels c
    WHERE c.sourceId = s.id AND c.active = 1 AND c.checkStatus = 'unreachable') AS unreachableCount,
  (SELECT MAX(c.checkedAt) FROM channels c
    WHERE c.sourceId = s.id AND c.active = 1) AS lastCheckedAt
  FROM sources s`;

export function sourceSelect(now = Date.now()): string {
  const clock = Math.trunc(Number.isFinite(now) ? now : Date.now());
  return SOURCE_SELECT.replace(
    "c.checkStatus = 'unreachable'",
    confirmedUnavailableSql("c", clock),
  ).replace(
    "c.checkStatus = 'ok'",
    `c.checkStatus = 'ok' AND c.checkedAt <= ${clock} AND c.checkedAt > ${clock - AVAILABILITY_OK_TTL_MS}`,
  );
}
export const MIRROR_JOIN =
  "LEFT JOIN mirror_groups m ON m.sourceId = c.sourceId AND m.rawKey = c.groupKey";
export const VIEW_GROUP_KEY = "COALESCE(m.viewKey, c.groupKey)";

function channelProjection(extraColumns = "", extraJoins = ""): string {
  return `SELECT c.*${extraColumns}, s.name AS sourceName, s.createdAt AS sourceCreatedAt,
  s.enabled AS sourceEnabled, CASE WHEN ${VISIBLE_CHANNEL} THEN 1 ELSE 0 END AS visible,
  ${EFFECTIVE_LANGUAGES} AS effectiveLanguages,
  CASE WHEN fg.groupKey IS NULL THEN 0 ELSE 1 END AS favorite,
  fg.createdAt AS favoriteCreatedAt, rg.lastPlayedAt, rg.preferredChannelId
  FROM channels c JOIN sources s ON s.id = c.sourceId
  ${extraJoins}
  LEFT JOIN favorite_groups fg ON fg.groupKey = c.groupKey
  LEFT JOIN recent_groups rg ON rg.groupKey = c.groupKey`;
}

export const CHANNEL_SELECT = channelProjection();

export function channelSelect(now = Date.now(), rawGroups = false): string {
  const groupKey = rawGroups ? "c.groupKey" : VIEW_GROUP_KEY;
  return channelProjection(
    `, ${groupKey} AS viewGroupKey, ${confirmedUnavailableSql("c", now)} AS routeUnavailable`,
    rawGroups ? "" : MIRROR_JOIN,
  );
}
// 采用低于 SQLite 旧版 999 个变量限制的保守上限。
const MAX_INSERT_PARAMETERS = 900;
const CHANNEL_BOUND_COLUMNS = [
  "id",
  "sourceId",
  "identityKey",
  "groupKey",
  "name",
  "groupName",
  "tvgId",
  "logoUrl",
  "countries",
  "languages",
  "streamUrl",
  "qualityLabel",
  "qualityRank",
  "sortIndex",
  "lastSeenRevision",
];
// 只创建一个排序器；带区域设置的 localeCompare 会在每次比较时创建新对象，
// 这在 Hermes/Android 上曾使列出分组耗时约 100 ms。
export const groupOrder = { compare: compareLabels };
const CLEAN_UNREFERENCED = [
  `DELETE FROM channels WHERE active = 0
    AND groupKey NOT IN (SELECT groupKey FROM favorite_groups)
    AND groupKey NOT IN (SELECT groupKey FROM recent_groups)`,
  `DELETE FROM favorite_groups WHERE NOT EXISTS (
    SELECT 1 FROM channels c WHERE c.groupKey = favorite_groups.groupKey
  )`,
  `DELETE FROM recent_groups WHERE NOT EXISTS (
    SELECT 1 FROM channels c WHERE c.groupKey = recent_groups.groupKey
  )`,
] as const;

/** 删除没有任何有效频道引用的行及收藏、最近观看状态。 */
export async function cleanUnreferenced(tx: SqlExecutor): Promise<boolean> {
  let removed = false;
  for (const statement of CLEAN_UNREFERENCED) {
    const { changes } = await tx.runAsync(statement);
    removed ||= changes > 0;
  }
  return removed;
}

export function channelFilter(query: ChannelQuery): {
  where: string;
  params: SqlValue[];
} {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (!query.includeInactive) {
    where.push("c.active = 1");
    if (!query.includeDisabled) where.push("s.enabled = 1");
  }
  if (!query.includeHidden) where.push(VISIBLE_CHANNEL);
  if (query.sourceId) {
    where.push("c.sourceId = ?");
    params.push(query.sourceId);
  }
  if (query.groupName !== undefined) {
    if (!query.groupName || query.groupName === UNGROUPED) {
      where.push("(c.groupName = ? OR c.groupName = '')");
      params.push(UNGROUPED);
    } else {
      // groupName 保存以“;”拼接的列表；匹配时必须命中完整成员。
      where.push("(';' || c.groupName || ';') LIKE ? ESCAPE '\\'");
      params.push(`%;${query.groupName.replace(/[\\%_]/g, "\\$&")};%`);
    }
  }
  for (const [column, value] of [
    ["c.countries", query.country],
    [EFFECTIVE_LANGUAGES, query.language],
  ] as const) {
    if (value === undefined) continue;
    if (value === "") where.push(`${column} = ''`);
    else {
      where.push(`(';' || ${column} || ';') LIKE ? ESCAPE '\\'`);
      params.push(`%;${value.replace(/[\\%_]/g, "\\$&")};%`);
    }
  }
  if (query.search?.trim()) {
    where.push("c.name LIKE ? ESCAPE '\\' COLLATE NOCASE");
    params.push(`%${query.search.trim().replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (query.mode === "favorites")
    where.push(
      "EXISTS (SELECT 1 FROM favorite_groups f WHERE f.groupKey = c.groupKey)",
    );
  if (query.mode === "recent")
    where.push(
      "EXISTS (SELECT 1 FROM recent_groups r WHERE r.groupKey = c.groupKey)",
    );
  return {
    where: where.length ? ` WHERE ${where.join(" AND ")}` : "",
    params,
  };
}

export function assertPreview(preview: ImportPreview): void {
  if (!preview.channels.length) throw new RepositoryError("empty_import");
  if (preview.channels.length > M3U_LIMITS.maxEntries)
    throw new RepositoryError("invalid_input");
  const seen = new Set<string>();
  for (const channel of preview.channels) {
    if (!channel.identityKey || !channel.name || seen.has(channel.identityKey))
      throw new RepositoryError("invalid_input");
    normalizeRemoteUrl(channel.streamUrl);
    seen.add(channel.identityKey);
  }
}
export function assertContent(content: string): void {
  if (
    content.length > M3U_LIMITS.maxBytes ||
    utf8ByteLength(content) > M3U_LIMITS.maxBytes
  )
    throw new RepositoryError("invalid_input");
}
export function mapChannel(row: RawChannel): Channel {
  const {
    lookupLanguages,
    effectiveLanguages,
    streamLanguages: _streamLanguages,
    favoriteCreatedAt: _favoriteCreatedAt,
    sourceCreatedAt: _sourceCreatedAt,
    groupRow: _groupRow,
    viewGroupKey,
    preferredChannelId: _preferredChannelId,
    sourceEnabled,
    visible,
    routeUnavailable: _routeUnavailable,
    ...rest
  } = row;
  return {
    ...rest,
    groupKey: viewGroupKey ?? row.groupKey,
    countries: normalizeCountries(row.countries),
    languages: normalizeLanguages(
      effectiveLanguages ?? (row.languages || lookupLanguages),
    ),
    sourceEnabled: sourceEnabled !== 0,
    visible: visible !== 0,
    active: row.active === 1 && sourceEnabled !== 0 && visible !== 0,
    favorite: row.favorite === 1,
  };
}

export function mapSource(row: RawSource): Source {
  return { ...row, enabled: row.enabled === 1 };
}

/**
 * 按稳定身份（可靠的 tvg-id 或完整 URL）插入或更新节目单频道，
 * 分批写入，保持低于 SQLite 的变量数量上限。
 */
export async function upsertChannels(
  tx: SqlExecutor,
  sourceId: string,
  revision: number,
  preview: ImportPreview,
  makeId: () => string,
): Promise<void> {
  const existing = await tx.getAllAsync<{
    id: string;
    identityKey: string;
    groupKey: string;
    name: string;
    groupName: string;
    countries: string;
    languages: string;
  }>(
    "SELECT id, identityKey, groupKey, name, groupName, countries, languages FROM channels WHERE sourceId = ?",
    [sourceId],
  );
  const identities = new Map(existing.map((row) => [row.identityKey, row]));
  const incomingIdentities = new Set(
    preview.channels.map((row) => row.identityKey),
  );
  const retiredByStation = new Map<
    string,
    { id: string; groupKey: string }[]
  >();
  for (const row of existing) {
    if (incomingIdentities.has(row.identityKey)) continue;
    const stationKey = m3uNameGroupKey(sourceId, {
      name: row.name,
      groupName: row.groupName,
      countries: normalizeCountries(row.countries),
      languages: normalizeLanguages(row.languages),
    });
    const list = retiredByStation.get(stationKey);
    if (list) list.push(row);
    else retiredByStation.set(stationKey, [row]);
  }
  const m3uKeys = m3uNameGroupKeys(
    sourceId,
    preview.channels,
    await readKnownM3uGroupKeys(tx, sourceId),
  );
  const existingGroups: { id: string; oldKey: string; newKey: string }[] = [];
  const changedGroups = new Set<string>();
  // 根据绑定列数推导每批容量，避免增加元数据后
  // 悄悄超出 SQLite 的变量限制。
  const batchSize = Math.floor(
    MAX_INSERT_PARAMETERS / CHANNEL_BOUND_COLUMNS.length,
  );
  for (let start = 0; start < preview.channels.length; start += batchSize) {
    const batch = preview.channels.slice(start, start + batchSize);
    const params: SqlValue[] = [];
    batch.forEach((channel, offset) => {
      const previous = identities.get(channel.identityKey);
      const rowId = previous?.id ?? makeId();
      const groupKey = parsedChannelGroupKey(sourceId, channel, m3uKeys);
      if (
        previous &&
        [groupKey, previous.groupKey].some(
          (key) => key.startsWith("txt:") || key.startsWith("m3u:"),
        )
      ) {
        existingGroups.push({
          id: previous.id,
          oldKey: previous.groupKey,
          newKey: groupKey,
        });
        if (previous.groupKey !== groupKey) changedGroups.add(groupKey);
      } else if (!previous && groupKey.startsWith("m3u:")) {
        const retired = retiredByStation.get(groupKey);
        if (retired) {
          retiredByStation.delete(groupKey);
          for (const old of retired) {
            existingGroups.push({
              id: old.id,
              oldKey: old.groupKey,
              newKey: groupKey,
            });
            if (old.groupKey !== groupKey) changedGroups.add(groupKey);
          }
        }
      }
      params.push(
        rowId,
        sourceId,
        channel.identityKey,
        groupKey,
        channel.name,
        channel.groupName,
        channel.tvgId,
        channel.logoUrl,
        normalizeCountries(channel.countries?.join(";")).join(";"),
        normalizeLanguages(channel.languages?.join(";")).join(";"),
        channel.streamUrl,
        channel.qualityLabel ?? null,
        channel.qualityRank ?? null,
        start + offset,
        revision,
      );
    });
    await tx.runAsync(
      `INSERT INTO channels(${CHANNEL_BOUND_COLUMNS.join(",")},active)
      VALUES${batch.map(() => `(${CHANNEL_BOUND_COLUMNS.map(() => "?").join(",")},1)`).join(",")} ON CONFLICT(sourceId, identityKey) DO UPDATE SET
      name=excluded.name,groupKey=excluded.groupKey,groupName=excluded.groupName,tvgId=excluded.tvgId,logoUrl=excluded.logoUrl,
      countries=excluded.countries,languages=excluded.languages,
      lookupLanguages=CASE WHEN channels.tvgId IS excluded.tvgId THEN channels.lookupLanguages ELSE '' END,
      checkStatus=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.checkStatus END,
      checkedAt=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.checkedAt END,
      lastPlayableAt=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.lastPlayableAt END,
      lastPlaybackFailureAt=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.lastPlaybackFailureAt END,
      responseMs=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.responseMs END,
      responseMeasuredAt=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.responseMeasuredAt END,
      checkFailureKind=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.checkFailureKind END,
      streamLanguages=CASE WHEN channels.streamUrl=excluded.streamUrl THEN channels.streamLanguages ELSE '' END,
      streamUrl=excluded.streamUrl,qualityLabel=excluded.qualityLabel,qualityRank=excluded.qualityRank,
      sortIndex=excluded.sortIndex,active=1,lastSeenRevision=excluded.lastSeenRevision`,
      params,
    );
  }
  if (changedGroups.size) {
    await migrateTxtGroupState(
      tx,
      sourceId,
      existingGroups.filter((row) => changedGroups.has(row.newKey)),
    );
  }
  await synchronizeChecks(tx, sourceId);
  await synchronizeStreamLanguages(tx, sourceId);
  // 收藏和最近观看按 groupKey 保存，因此新导入的
  // 备用线路继承该状态，无需复制每条播放地址的数据行。
}
