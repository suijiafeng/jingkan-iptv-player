import { t } from "../i18n/core";
import { normalizeRemoteUrl } from "../domain/url";
import {
  channelGroupKey,
  isIptvOrgId,
  m3uNameGroupKeys,
  txtChannelGroupKey,
} from "../domain/channelSources";
import { utf8ByteLength } from "../domain/m3u";
import {
  normalizeCountries,
  normalizeLanguages,
} from "../domain/channelFacets";
import type { SqlExecutor, SqlValue } from "./sql";
import { migrateLegacyTxtGroups } from "./txtGroupMigration";
import { migrateLegacyM3uGroups } from "./m3uGroupMigration";
import { rebuildMirrorGroups } from "./mirrorGroups";

export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;
export const BACKUP_STREAM_MAGIC = "JINGKAN BACKUP 2";
// Escaped JSON can be larger than the original 8 MiB playlist content.
export const MAX_BACKUP_LINE_LENGTH = 64 * 1024 * 1024;
const MAX_ROWS = 100_000;
const SOURCE_COLUMNS = [
  "id",
  "name",
  "kind",
  "location",
  "content",
  "createdAt",
  "lastSuccessAt",
  "revision",
  "enabled",
  "defaultLanguage",
] as const;
const GROUP_LANGUAGE_COLUMNS = ["sourceId", "groupName", "language"] as const;
const HIDDEN_GROUP_COLUMNS = ["sourceId", "groupKey"] as const;
const CHANNEL_COLUMNS = [
  "id",
  "sourceId",
  "identityKey",
  "name",
  "groupName",
  "tvgId",
  "logoUrl",
  "streamUrl",
  "sortIndex",
  "active",
  "lastSeenRevision",
  "countries",
  "languages",
  "lookupLanguages",
  "groupKey",
  "qualityLabel",
  "qualityRank",
] as const;
const PREFERENCES = ["mobileWarning"] as const;
/**
 * 这些字段是在版本 1 文件发布后添加的，缺少字段时采用默认值。
 * skipUnreachable 不再是可选设置，始终开启，但仍写入备份，
 * 让旧版应用也能恢复新版备份。
 */
const OPTIONAL_PREFERENCES = { miniPlayer: true } as const;
const LEGACY_PREFERENCES = {
  skipUnreachable: true,
  swipeReverse: false,
} as const;
type BackupRow = Record<string, SqlValue>;
export interface LocalBackup {
  format: "jingkan-backup";
  version: 1;
  /** New exports distinguish deliberately ungrouped M3U rows from legacy TXT rows. */
  txtGroupingVersion?: 1;
  m3uGroupingVersion?: 1;
  createdAt: number;
  sources: BackupRow[];
  channels: BackupRow[];
  favorites: BackupRow[];
  /** 版本 1 文件写入之后才新增此字段；缺少时视为空。 */
  groupLanguages: BackupRow[];
  /** Missing in older v1 backups means all channels are selected. */
  hiddenSourceGroups: BackupRow[];
  preferences: Record<string, boolean>;
}
export type BackupInput = string | AsyncIterable<string>;

const BACKUP_TABLES = [
  {
    key: "sources",
    table: "sources",
    columns: SOURCE_COLUMNS,
    order: "createdAt,id",
    filter: "",
  },
  {
    key: "channels",
    table: "channels",
    columns: CHANNEL_COLUMNS,
    order: "sourceId,sortIndex,id",
    filter:
      " WHERE active = 1 OR groupKey IN (SELECT groupKey FROM favorite_groups)",
  },
  {
    key: "favorites",
    table: "favorite_groups",
    columns: ["groupKey", "createdAt"],
    order: "groupKey",
    filter: "",
  },
  {
    key: "groupLanguages",
    table: "source_group_languages",
    columns: GROUP_LANGUAGE_COLUMNS,
    order: "sourceId,groupName",
    filter: "",
  },
  {
    key: "hiddenSourceGroups",
    table: "source_hidden_groups",
    columns: HIDDEN_GROUP_COLUMNS,
    order: "sourceId,groupKey",
    filter: "",
  },
] as const;

type BackupTable = (typeof BACKUP_TABLES)[number];
type BackupStreamHeader = {
  createdAt: number;
  preferences: Record<string, boolean>;
  counts: Record<BackupTable["key"], number>;
};
export class BackupError extends Error {
  constructor(message = t("backup.error.invalid")) {
    super(message);
  }
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BackupError();
  return value as Record<string, unknown>;
}
function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length > MAX_ROWS) throw new BackupError();
  return value.map(object);
}
function string(value: unknown, empty = false): string {
  if (
    typeof value !== "string" ||
    (!empty && !value.trim()) ||
    value.length > MAX_BACKUP_BYTES
  )
    throw new BackupError();
  return value;
}
function integer(value: unknown, min = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min)
    throw new BackupError();
  return value;
}
/** 一个语言代码或空字符串，与应用实际保存的值完全一致。 */
function language(value: unknown, empty: boolean): string {
  const raw = string(value, true);
  if (!raw && empty) return "";
  const codes = normalizeLanguages(raw);
  if (codes.length !== 1 || codes[0] !== raw) throw new BackupError();
  return raw;
}
function select(
  row: Record<string, unknown>,
  columns: readonly string[],
): BackupRow {
  return Object.fromEntries(
    columns.map((key) => {
      const value = row[key];
      if (
        value !== null &&
        typeof value !== "string" &&
        typeof value !== "number"
      )
        throw new BackupError();
      return [key, value];
    }),
  ) as BackupRow;
}

function createRowValidator(m3uGroupingVersion: unknown) {
  const sourceIds = new Set<string>();
  const channelIds = new Set<string>();
  const identities = new Set<string>();
  const groupKeys = new Set<string>();
  const favoriteKeys = new Set<string>();
  const groupLanguageKeys = new Set<string>();
  const hiddenPairs = new Set<string>();

  return {
    sources(row: Record<string, unknown>) {
      const id = string(row.id);
      if (sourceIds.has(id)) throw new BackupError();
      sourceIds.add(id);
      string(row.name);
      const location = string(row.location);
      if (row.kind === "url") {
        normalizeRemoteUrl(location);
        if (row.content !== null) throw new BackupError();
      } else if (row.kind === "file") string(row.content, true);
      else throw new BackupError();
      integer(row.createdAt);
      integer(row.lastSuccessAt);
      integer(row.revision, 1);
      if (row.enabled !== undefined && row.enabled !== 0 && row.enabled !== 1)
        throw new BackupError();
      const defaultLanguage = language(row.defaultLanguage ?? "", true);
      return select(
        { ...row, enabled: row.enabled ?? 1, defaultLanguage },
        SOURCE_COLUMNS,
      );
    },
    channels(row: Record<string, unknown>) {
      const id = string(row.id),
        sourceId = string(row.sourceId),
        identityKey = string(row.identityKey);
      const identity = JSON.stringify([sourceId, identityKey]);
      if (
        !sourceIds.has(sourceId) ||
        channelIds.has(id) ||
        identities.has(identity)
      )
        throw new BackupError();
      channelIds.add(id);
      identities.add(identity);
      const name = string(row.name);
      const groupName = string(row.groupName, true);
      const tvgId = row.tvgId === null ? null : string(row.tvgId);
      normalizeRemoteUrl(string(row.streamUrl));
      if (
        identityKey !== `url:${row.streamUrl}` &&
        (!tvgId || identityKey !== `id:${tvgId}`)
      )
        throw new BackupError();
      const groupKey = string(row.groupKey);
      const countries = string(row.countries, true);
      const languages = string(row.languages, true);
      if (groupKey !== channelGroupKey(sourceId, identityKey, tvgId)) {
        if (isIptvOrgId(tvgId)) throw new BackupError();
        if (groupKey === txtChannelGroupKey(sourceId, { name, groupName })) {
          if (tvgId || !identityKey.startsWith("url:")) throw new BackupError();
        } else {
          // 合并过的频道在导出时可能只剩一条线路，仍须校验完整的身份键。
          const route = {
            name,
            groupName,
            tvgId,
            identityKey,
            countries: normalizeCountries(countries),
            languages: normalizeLanguages(languages),
          };
          if (
            m3uGroupingVersion !== 1 ||
            !m3uNameGroupKeys(sourceId, [route], new Set([groupKey])).has(
              groupKey,
            )
          )
            throw new BackupError();
        }
      }
      groupKeys.add(groupKey);
      let logoUrl: string | null = null;
      if (row.logoUrl !== null) {
        const logo = string(row.logoUrl, true);
        try {
          logoUrl = normalizeRemoteUrl(logo);
        } catch {
          // 台标是可选信息；旧资料中的相对或不安全地址不应阻断备份。
        }
      }
      string(row.lookupLanguages, true);
      integer(row.sortIndex);
      integer(row.lastSeenRevision, 1);
      if (row.active !== 0 && row.active !== 1) throw new BackupError();
      if (row.qualityLabel !== null) string(row.qualityLabel);
      if (row.qualityRank !== null) integer(row.qualityRank);
      return select({ ...row, logoUrl }, CHANNEL_COLUMNS);
    },
    favorites(row: Record<string, unknown>) {
      const key = string(row.groupKey);
      if (!groupKeys.has(key) || favoriteKeys.has(key)) throw new BackupError();
      favoriteKeys.add(key);
      integer(row.createdAt);
      return select(row, ["groupKey", "createdAt"]);
    },
    groupLanguages(row: Record<string, unknown>) {
      const sourceId = string(row.sourceId),
        groupName = string(row.groupName);
      const key = JSON.stringify([sourceId, groupName]);
      if (
        !sourceIds.has(sourceId) ||
        groupName.includes(";") ||
        groupLanguageKeys.has(key)
      )
        throw new BackupError();
      groupLanguageKeys.add(key);
      language(row.language, false);
      return select(row, GROUP_LANGUAGE_COLUMNS);
    },
    hiddenSourceGroups(row: Record<string, unknown>) {
      const sourceId = string(row.sourceId),
        groupKey = string(row.groupKey);
      const pair = JSON.stringify([sourceId, groupKey]);
      if (!sourceIds.has(sourceId) || hiddenPairs.has(pair))
        throw new BackupError();
      hiddenPairs.add(pair);
      return select(row, HIDDEN_GROUP_COLUMNS);
    },
  };
}

function readPreferences(value: unknown): Record<string, boolean> {
  const preferences: Record<string, boolean> = {};
  const saved = object(value);
  for (const key of PREFERENCES) {
    if (typeof saved[key] !== "boolean") throw new BackupError();
    preferences[key] = saved[key];
  }
  for (const [key, fallback] of Object.entries(OPTIONAL_PREFERENCES)) {
    const value = saved[key] ?? fallback;
    if (typeof value !== "boolean") throw new BackupError();
    preferences[key] = value;
  }
  return preferences;
}

/** 严格限制大小并带版本的本地数据；不从文件执行 SQL 或任意设置。 */
export function parseBackup(text: string): LocalBackup {
  if (text.length > MAX_BACKUP_BYTES || utf8ByteLength(text) > MAX_BACKUP_BYTES)
    throw new BackupError(t("backup.error.tooLarge"));
  try {
    const data = object(JSON.parse(text));
    if (data.format !== "jingkan-backup" || data.version !== 1)
      throw new BackupError(t("backup.error.unsupportedVersion"));
    const validator = createRowValidator(data.m3uGroupingVersion);
    const sources = rows(data.sources).map(validator.sources);
    const channels = rows(data.channels).map(validator.channels);
    const favorites = rows(data.favorites).map(validator.favorites);
    const groupLanguages = rows(data.groupLanguages ?? []).map(
      validator.groupLanguages,
    );
    const hiddenSourceGroups = rows(data.hiddenSourceGroups ?? []).map(
      validator.hiddenSourceGroups,
    );
    const preferences = readPreferences(data.preferences);
    if (
      (data.txtGroupingVersion !== undefined &&
        data.txtGroupingVersion !== 1) ||
      (data.m3uGroupingVersion !== undefined && data.m3uGroupingVersion !== 1)
    )
      throw new BackupError();
    return {
      format: "jingkan-backup",
      version: 1,
      ...(data.m3uGroupingVersion === 1 ? { m3uGroupingVersion: 1 } : {}),
      ...(data.txtGroupingVersion === 1 ? { txtGroupingVersion: 1 } : {}),
      createdAt: integer(data.createdAt),
      sources,
      channels,
      favorites,
      groupLanguages,
      hiddenSourceGroups,
      preferences,
    };
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError();
  }
}

async function readStoredPreferences(tx: SqlExecutor) {
  const preferences: Record<string, boolean> = {};
  for (const key of PREFERENCES) {
    const row = await tx.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key = ?",
      [key],
    );
    preferences[key] = row?.value !== "false";
  }
  for (const [key, fallback] of Object.entries(OPTIONAL_PREFERENCES)) {
    const row = await tx.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key = ?",
      [key],
    );
    preferences[key] = row ? row.value === "true" : fallback;
  }
  Object.assign(preferences, LEGACY_PREFERENCES);
  return preferences;
}

export async function readBackup(
  tx: SqlExecutor,
  now: number,
): Promise<LocalBackup> {
  const preferences = await readStoredPreferences(tx);
  return {
    format: "jingkan-backup",
    version: 1,
    txtGroupingVersion: 1,
    m3uGroupingVersion: 1,
    createdAt: now,
    sources: await tx.getAllAsync<BackupRow>(
      selectBackupRows(BACKUP_TABLES[0]),
    ),
    channels: await tx.getAllAsync<BackupRow>(
      selectBackupRows(BACKUP_TABLES[1]),
    ),
    favorites: await tx.getAllAsync<BackupRow>(
      selectBackupRows(BACKUP_TABLES[2]),
    ),
    groupLanguages: await tx.getAllAsync<BackupRow>(
      selectBackupRows(BACKUP_TABLES[3]),
    ),
    hiddenSourceGroups: await tx.getAllAsync<BackupRow>(
      selectBackupRows(BACKUP_TABLES[4]),
    ),
    preferences,
  };
}

function selectBackupRows(table: BackupTable): string {
  return `SELECT ${table.columns.join(",")} FROM ${table.table}${table.filter} ORDER BY ${table.order}`;
}

function batchSize(table: BackupTable): number {
  return table.key === "sources" ? 1 : Math.floor(900 / table.columns.length);
}

async function resetBackupTables(tx: SqlExecutor) {
  for (const table of [
    "source_hidden_groups",
    "source_group_languages",
    "recent_groups",
    "favorite_groups",
    "channels",
    "sources",
    "settings",
  ])
    await tx.runAsync(`DELETE FROM ${table}`);
}

async function insertBackupRows(
  tx: SqlExecutor,
  table: BackupTable,
  batch: BackupRow[],
) {
  const columns = table.columns;
  await tx.runAsync(
    `INSERT INTO ${table.table}(${columns.join(",")}) VALUES ${batch.map(() => `(${columns.map(() => "?").join(",")})`).join(",")}`,
    batch.flatMap((row) => columns.map((key) => row[key])),
  );
}

async function finishBackupRestore(
  tx: SqlExecutor,
  preferences: Record<string, boolean>,
) {
  await rebuildMirrorGroups(tx);
  for (const key of [...PREFERENCES, ...Object.keys(OPTIONAL_PREFERENCES)])
    await tx.runAsync("INSERT INTO settings(key,value) VALUES(?,?)", [
      key,
      JSON.stringify(preferences[key]),
    ]);
}

/** 调用方持有一个独占事务；失败时回滚整个替换操作。 */
export async function writeBackup(
  tx: SqlExecutor,
  backup: LocalBackup,
): Promise<void> {
  await resetBackupTables(tx);
  for (const table of BACKUP_TABLES) {
    const entries = backup[table.key];
    const size = batchSize(table);
    for (let offset = 0; offset < entries.length; offset += size)
      await insertBackupRows(tx, table, entries.slice(offset, offset + size));
  }
  if (!backup.txtGroupingVersion) await migrateLegacyTxtGroups(tx);
  if (!backup.m3uGroupingVersion) await migrateLegacyM3uGroups(tx);
  await finishBackupRestore(tx, backup.preferences);
}

function parseBackupLine(line: string | undefined): Record<string, unknown> {
  if (!line || line.length > MAX_BACKUP_LINE_LENGTH) throw new BackupError();
  try {
    return object(JSON.parse(line));
  } catch {
    throw new BackupError();
  }
}

export function parseBackupStreamHeader(
  line: string | undefined,
): BackupStreamHeader {
  const header = parseBackupLine(line);
  const rawCounts = object(header.counts);
  const counts = Object.fromEntries(
    BACKUP_TABLES.map(({ key }) => [key, integer(rawCounts[key])]),
  ) as BackupStreamHeader["counts"];
  return {
    createdAt: integer(header.createdAt),
    preferences: readPreferences(header.preferences),
    counts,
  };
}

/** Produce ordered rows from one database snapshot, keeping at most one batch in memory. */
export async function exportBackupStream(
  tx: SqlExecutor,
  createdAt: number,
  write: (chunk: string) => Promise<void>,
): Promise<void> {
  const counts = {} as BackupStreamHeader["counts"];
  for (const { key, table, filter } of BACKUP_TABLES) {
    const result = await tx.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM ${table}${filter}`,
    );
    counts[key] = integer(result?.count);
  }
  const preferences = await readStoredPreferences(tx);
  await write(
    `${BACKUP_STREAM_MAGIC}\n${JSON.stringify({ createdAt, preferences, counts })}\n`,
  );
  const validator = createRowValidator(1);
  for (const table of BACKUP_TABLES) {
    const size = batchSize(table);
    const conditions = table.filter ? `(${table.filter.slice(7)})` : "1";
    let cursor: number | undefined;
    let remaining = counts[table.key];
    while (remaining > 0) {
      const batch: (BackupRow & { backupRowId: number })[] =
        await tx.getAllAsync(
          `SELECT rowid AS backupRowId,${table.columns.join(",")} FROM ${table.table}
         WHERE ${conditions}${cursor === undefined ? "" : " AND rowid > ?"} ORDER BY rowid LIMIT ?`,
          cursor === undefined ? [size] : [cursor, size],
        );
      if (!batch.length || batch.length > remaining) throw new BackupError();
      cursor = batch[batch.length - 1].backupRowId;
      remaining -= batch.length;
      const lines = batch.map((row) =>
        JSON.stringify(validator[table.key](row)),
      );
      if (lines.some((line) => line.length > MAX_BACKUP_LINE_LENGTH))
        throw new BackupError();
      await write(lines.join("\n") + "\n");
    }
  }
}

/** Validate and replace within the caller's transaction, including the final row counts. */
export async function restoreBackupStream(
  tx: SqlExecutor,
  input: AsyncIterable<string>,
) {
  const iterator = input[Symbol.asyncIterator]();
  try {
    const magic = await iterator.next();
    if (magic.done || magic.value !== BACKUP_STREAM_MAGIC)
      throw new BackupError();
    const header = await iterator.next();
    const { counts, preferences } = parseBackupStreamHeader(
      header.done ? undefined : header.value,
    );
    const validator = createRowValidator(1);
    await resetBackupTables(tx);
    for (const table of BACKUP_TABLES) {
      const size = batchSize(table);
      let batch: BackupRow[] = [];
      for (let index = 0; index < counts[table.key]; index++) {
        const line = await iterator.next();
        batch.push(
          validator[table.key](
            parseBackupLine(line.done ? undefined : line.value),
          ),
        );
        if (batch.length === size) {
          await insertBackupRows(tx, table, batch);
          batch = [];
        }
      }
      if (batch.length) await insertBackupRows(tx, table, batch);
    }
    if (!(await iterator.next()).done) throw new BackupError();
    await finishBackupRestore(tx, preferences);
  } finally {
    await iterator.return?.();
  }
}
