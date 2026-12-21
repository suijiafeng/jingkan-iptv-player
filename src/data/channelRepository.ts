import { rebuildMirrorGroups } from "./mirrorGroups";
import type {
  Channel,
  ChannelCatalogMetadata,
  ChannelQuery,
  ImportPreview,
  ImportSourceInput,
  RefreshToken,
  Source,
} from "../domain/types";
import { normalizeRemoteUrl } from "../domain/url";
import { requireRefreshPreview } from "../domain/m3u";
import { uniqueStreams } from "../domain/channelSources";
import { subscriptionUrlKey } from "../domain/sourceSubscriptions";
import {
  exportBackupStream,
  parseBackup,
  readBackup,
  restoreBackupStream,
  writeBackup,
  type BackupInput,
} from "./backup";
import {
  buildFacetOptions,
  normalizeLanguages,
  type ChannelFacetOptions,
  type FacetChannel,
} from "../domain/channelFacets";
import { RepositoryError, type SqlDatabase, type SqlExecutor } from "./sql";
import {
  clearRecent,
  recordRecent,
  removeRecent,
  toggleFavorite,
} from "./channelLibrary";
import { migrateSchema } from "./schema";
import {
  queryLanguageLookupTargets,
  querySourceGroups,
  readSourceLanguages,
  writeSourceLanguages,
  type SourceLanguages,
} from "./sourceLanguages";
import {
  copySourceChecks,
  readChecks,
  writeChecks,
  writeSourceChecks,
  type SourceCheckResult,
} from "./availability";
import {
  assertVisibilityKeys,
  readHiddenGroupKeys,
  readKnownM3uGroupKeys,
  writeHiddenGroupKeys,
} from "./sourceVisibility";
import {
  assertContent,
  assertPreview,
  CHANNEL_SELECT,
  VISIBLE_CHANNEL,
  channelSelect,
  cleanUnreferenced,
  mapChannel,
  mapSource,
  sourceSelect,
  upsertChannels,
  type RawChannel,
  type RawSource,
} from "./channelSql";
import {
  countChannelRows,
  queryChannelCatalogMetadata,
  queryChannels,
  queryChannelSources,
  queryChannelSourcesBatch,
  queryFacetRows,
  queryFavoritesFromDisabledSources,
  queryRemovedFavorites,
  queryGroups,
} from "./channelReads";

export interface RefreshOptions {
  enabled?: boolean;
  content?: string;
  location?: string;
  generation?: number;
  name?: string;
  hiddenGroupKeys?: readonly string[];
  originalGroupKeys?: readonly string[];
  /** 与节目单、名称和选择在同一事务中提交检测结果。 */
  checkResults?: readonly SourceCheckResult[];
}
export interface SourceEditOptions {
  name: string;
  expectedRevision: number;
  hiddenGroupKeys: readonly string[];
  /** Only replace choices that were part of this editor's loaded list. */
  originalGroupKeys?: readonly string[];
  checkResults?: readonly SourceCheckResult[];
}
export interface SourceDraftSnapshot {
  source: Source;
  /** 当前清单原始变体，包含隐藏与停用来源，不包含历史失效行。 */
  channels: Channel[];
  /** 包括本次清单中已不存在的历史隐藏选择。 */
  hiddenGroupKeys: string[];
  /** 曾合并过的频道，节目单仅剩一条线路时仍保留原选择。 */
  knownM3uGroupKeys?: string[];
}
export type { SourceCheckResult } from "./availability";
export interface RepositoryOptions {
  now?: () => number;
  makeId?: () => string;
}

function makeId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  // 这些只是本地记录标识符，不是凭证或安全权限。
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const digit = Math.floor(Math.random() * 16);
    return (char === "x" ? digit : (digit & 3) | 8).toString(16);
  });
}

/** 旧备份可能保留大小写、默认端口或片段的不同写法，按规范化请求地址比较。 */
async function findSubscriptionId(
  db: SqlExecutor,
  key: string,
): Promise<string | undefined> {
  const sources = await db.getAllAsync<{ id: string; location: string }>(
    "SELECT id, location FROM sources WHERE kind = 'url' ORDER BY enabled DESC, createdAt, id",
  );
  return sources.find((source) => subscriptionUrlKey(source.location) === key)
    ?.id;
}

/**
 * 唯一的持久数据存储。所有写入串行执行；导入、刷新及每次多行修改
 * 都在一个事务中完成。
 */
export class Repository {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly generations = new Map<string, number>();
  private readonly now: () => number;
  private readonly makeId: () => string;

  constructor(
    private readonly db: SqlDatabase,
    options: RepositoryOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.makeId = options.makeId ?? makeId;
  }

  /** 一个独占事务，排在此前所有写入之后。 */
  private transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return this.serialize(async () => {
      let result!: T;
      await this.db.withExclusiveTransactionAsync(async (tx) => {
        result = await work(tx);
      });
      return result;
    });
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async initialize(): Promise<void> {
    await this.serialize(async () => {
      await this.db.execAsync(
        "PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;",
      );
      await this.db.withExclusiveTransactionAsync(migrateSchema);
    });
  }

  async listSources(): Promise<Source[]> {
    const rows = await this.db.getAllAsync<RawSource>(
      `${sourceSelect(this.now())} ORDER BY s.createdAt, s.id`,
    );
    return rows.map(mapSource);
  }

  async getSource(id: string): Promise<Source | null> {
    const row = await this.db.getFirstAsync<RawSource>(
      `${sourceSelect(this.now())} WHERE s.id = ?`,
      [id],
    );
    return row ? mapSource(row) : null;
  }

  async findSourceByUrl(location: string): Promise<Source | null> {
    const key = subscriptionUrlKey(location);
    if (!key) return null;
    return this.transaction(async (tx) => {
      const id = await findSubscriptionId(tx, key);
      if (!id) return null;
      const row = await tx.getFirstAsync<RawSource>(
        `${sourceSelect(this.now())} WHERE s.id = ?`,
        [id],
      );
      return row ? mapSource(row) : null;
    });
  }

  async getSourceContent(id: string): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ content: string | null }>(
      "SELECT content FROM sources WHERE id = ?",
      [id],
    );
    return row?.content ?? null;
  }

  /** 草稿初始化的完整一致快照；读取不推进 revision，也不写入检测状态。 */
  getSourceDraftSnapshot(sourceId: string): Promise<SourceDraftSnapshot> {
    return this.transaction(async (tx) => {
      const source = await tx.getFirstAsync<RawSource>(
        `${sourceSelect(this.now())} WHERE s.id = ?`,
        [sourceId],
      );
      if (!source) throw new RepositoryError("source_missing");
      const channels = await tx.getAllAsync<RawChannel>(
        `${CHANNEL_SELECT} WHERE c.sourceId = ? AND c.active = 1 ORDER BY c.sortIndex, c.id`,
        [sourceId],
      );
      return {
        source: mapSource(source),
        channels: channels.map(mapChannel),
        hiddenGroupKeys: await readHiddenGroupKeys(tx, sourceId),
        knownM3uGroupKeys: [...(await readKnownM3uGroupKeys(tx, sourceId))],
      };
    });
  }

  listChannels(query: ChannelQuery = {}): Promise<Channel[]> {
    return queryChannels(this.db, query, this.now());
  }

  listChannelCatalogMetadata(
    query: Pick<
      ChannelQuery,
      "sourceId" | "includeDisabled" | "includeHidden"
    > = {},
  ): Promise<ChannelCatalogMetadata[]> {
    return queryChannelCatalogMetadata(this.db, query);
  }

  /** 与 listChannels 使用相同筛选条件的行数，忽略分页。 */
  countChannels(query: ChannelQuery = {}): Promise<number> {
    return countChannelRows(this.db, query);
  }

  /** 按 id 读取单个频道（任意状态），用于不加载整个目录就开始播放。 */
  async getChannel(
    id: string,
    options: Pick<ChannelQuery, "rawGroups"> = {},
  ): Promise<Channel | null> {
    const row = await this.db.getFirstAsync<RawChannel>(
      `${channelSelect(this.now(), options.rawGroups)} WHERE c.id = ?`,
      [id],
    );
    return row ? mapChannel(row) : null;
  }

  /** 有效备选来源：上次播放的优先，其次是未标注版本的主线路，最后按清晰度从低到高排列。 */
  async listChannelSources(
    groupKey: string,
    keepId?: string,
  ): Promise<Channel[]> {
    const rows = await queryChannelSources(this.db, groupKey, this.now());
    return uniqueStreams(rows, keepId);
  }

  async listChannelSourcesBatch(
    groupKeys: readonly string[],
  ): Promise<Map<string, Channel[]>> {
    const grouped = await queryChannelSourcesBatch(
      this.db,
      groupKeys,
      this.now(),
    );
    const deduped = new Map<string, Channel[]>();
    for (const [key, rows] of grouped) deduped.set(key, uniqueStreams(rows));
    return deduped;
  }

  listFavorites(): Promise<Channel[]> {
    return this.listChannels({ mode: "favorites" });
  }

  listFavoritesFromDisabledSources(search?: string): Promise<Channel[]> {
    return queryFavoritesFromDisabledSources(this.db, search);
  }

  async listUnavailableFavorites(search?: string): Promise<Channel[]> {
    const disabled = await this.listFavoritesFromDisabledSources(search);
    const removed = await queryRemovedFavorites(this.db, search);
    return [...disabled, ...removed];
  }

  listRecent(): Promise<Channel[]> {
    return this.listChannels({ mode: "recent" });
  }

  async getSourceHiddenGroupKeys(sourceId: string): Promise<string[]> {
    if (!(await this.getSource(sourceId)))
      throw new RepositoryError("source_missing");
    return readHiddenGroupKeys(this.db, sourceId);
  }

  /** Atomic editor save; changing display preferences does not claim a playlist refresh. */
  async saveSourceEdit(
    sourceId: string,
    options: SourceEditOptions,
  ): Promise<Source> {
    if (
      typeof options.name !== "string" ||
      !options.name.trim() ||
      !Number.isSafeInteger(options.expectedRevision) ||
      options.expectedRevision < 1 ||
      !Array.isArray(options.hiddenGroupKeys)
    )
      throw new RepositoryError("invalid_input");
    assertVisibilityKeys(options.hiddenGroupKeys);
    assertVisibilityKeys(options.originalGroupKeys);
    const checkResults = copySourceChecks(options.checkResults);
    return this.transaction(async (tx) => {
      const source = await tx.getFirstAsync<RawSource>(
        "SELECT * FROM sources WHERE id = ?",
        [sourceId],
      );
      if (!source) throw new RepositoryError("source_missing");
      if (source.revision !== options.expectedRevision)
        throw new RepositoryError("stale_refresh");
      await tx.runAsync(
        "UPDATE sources SET name = ?, revision = revision + 1 WHERE id = ?",
        [options.name.trim(), sourceId],
      );
      await writeHiddenGroupKeys(
        tx,
        sourceId,
        options.hiddenGroupKeys,
        options.originalGroupKeys,
      );
      await writeSourceChecks(tx, sourceId, checkResults, this.now());
      const updated = await tx.getFirstAsync<RawSource>(
        `${sourceSelect(this.now())} WHERE s.id = ?`,
        [sourceId],
      );
      return mapSource(updated!);
    });
  }

  listGroups(sourceId?: string): Promise<string[]> {
    return queryGroups(this.db, sourceId);
  }

  /** 来源中的所有分组，不论来源启用与否，都可设置语言。 */
  listSourceGroups(sourceId: string): Promise<string[]> {
    return querySourceGroups(this.db, sourceId);
  }

  getSourceLanguages(sourceId: string): Promise<SourceLanguages> {
    return readSourceLanguages(this.db, sourceId);
  }

  /** 用户为来源及其分组指定的语言设置，整份替换。 */
  setSourceLanguages(
    sourceId: string,
    languages: SourceLanguages,
  ): Promise<void> {
    return this.transaction((tx) =>
      writeSourceLanguages(tx, sourceId, languages),
    );
  }

  listLanguageLookupTargets(sourceId: string) {
    return queryLanguageLookupTargets(this.db, sourceId);
  }

  async listFacets(sourceId?: string): Promise<ChannelFacetOptions> {
    return buildFacetOptions(await this.listFacetRows(sourceId));
  }

  /** 活跃频道的不同维度组合，用于缩小筛选选项。 */
  listFacetRows(sourceId?: string): Promise<FacetChannel[]> {
    return queryFacetRows(this.db, sourceId);
  }

  async importSource(
    input: ImportSourceInput,
  ): Promise<Source & { alreadyExists?: true }> {
    if (!input.name.trim() || !input.location.trim())
      throw new RepositoryError("invalid_input");
    const location =
      input.kind === "url"
        ? normalizeRemoteUrl(input.location)
        : input.location;
    if (input.kind === "file") {
      if (input.content === undefined)
        throw new RepositoryError("invalid_input");
      assertContent(input.content);
    }
    return this.transaction(async (tx) => {
      const key = input.kind === "url" ? subscriptionUrlKey(location) : null;
      const existingId = key ? await findSubscriptionId(tx, key) : undefined;
      const id = existingId ?? this.makeId();
      if (!existingId) {
        assertPreview(input.preview);
        const now = this.now();
        await tx.runAsync(
          "INSERT INTO sources(id,name,kind,location,content,createdAt,lastSuccessAt,lastErrorCategory,revision,enabled) VALUES(?,?,?,?,?,?,?,NULL,1,?)",
          [
            id,
            input.name.trim(),
            input.kind,
            location,
            input.kind === "file" ? input.content! : null,
            now,
            now,
            input.enabled === false ? 0 : 1,
          ],
        );
        await upsertChannels(tx, id, 1, input.preview, this.makeId);
        await rebuildMirrorGroups(tx);
      }
      const row = await tx.getFirstAsync<RawSource>(
        `${sourceSelect(this.now())} WHERE s.id = ?`,
        [id],
      );
      if (!row) throw new RepositoryError("source_missing");
      const source = mapSource(row);
      return existingId ? { ...source, alreadyExists: true } : source;
    });
  }

  /** 刷新开始、下载之前调用；只有最新令牌可以提交。 */
  async beginRefresh(sourceId: string): Promise<RefreshToken> {
    return this.serialize(async () => {
      const source = await this.getSource(sourceId);
      if (!source) throw new RepositoryError("source_missing");
      const generation = (this.generations.get(sourceId) ?? 0) + 1;
      this.generations.set(sourceId, generation);
      return { sourceId, revision: source.revision, generation };
    });
  }

  cancelRefresh(sourceId: string): void {
    this.generations.set(sourceId, (this.generations.get(sourceId) ?? 0) + 1);
  }

  async refreshSource(
    sourceId: string,
    expectedRevision: number,
    preview: ImportPreview,
    options: RefreshOptions = {},
  ): Promise<Source> {
    assertPreview(requireRefreshPreview(preview));
    if (options.content !== undefined) assertContent(options.content);
    if (
      options.name !== undefined &&
      (typeof options.name !== "string" || !options.name.trim())
    )
      throw new RepositoryError("invalid_input");
    assertVisibilityKeys(options.hiddenGroupKeys);
    assertVisibilityKeys(options.originalGroupKeys);
    const checkResults = copySourceChecks(options.checkResults);
    if (
      options.originalGroupKeys !== undefined &&
      options.hiddenGroupKeys === undefined
    )
      throw new RepositoryError("invalid_input");
    return this.serialize(async () => {
      let result: Source | null = null;
      const checkGeneration = () => {
        if (
          options.generation !== undefined &&
          this.generations.get(sourceId) !== options.generation
        )
          throw new RepositoryError("stale_refresh");
      };
      await this.db.withExclusiveTransactionAsync(async (tx) => {
        checkGeneration();
        const source = await tx.getFirstAsync<RawSource>(
          "SELECT * FROM sources WHERE id = ?",
          [sourceId],
        );
        if (!source) throw new RepositoryError("source_missing");
        if (source.revision !== expectedRevision)
          throw new RepositoryError("stale_refresh");
        const revision = source.revision + 1;
        const location =
          options.location === undefined
            ? source.location
            : source.kind === "url"
              ? normalizeRemoteUrl(options.location)
              : options.location;
        if (source.kind === "url" && options.location !== undefined) {
          const nextKey = subscriptionUrlKey(location);
          if (
            nextKey &&
            nextKey !== subscriptionUrlKey(source.location) &&
            (await findSubscriptionId(tx, nextKey))
          )
            throw new RepositoryError("duplicate_source_url");
        }
        await tx.runAsync("UPDATE channels SET active = 0 WHERE sourceId = ?", [
          sourceId,
        ]);
        await upsertChannels(tx, sourceId, revision, preview, this.makeId);
        await rebuildMirrorGroups(tx);
        await tx.runAsync(
          "UPDATE sources SET revision = ?, lastSuccessAt = ?, lastErrorCategory = NULL, location = ?, content = ?, name = ?, enabled = ? WHERE id = ?",
          [
            revision,
            this.now(),
            location,
            source.kind === "file"
              ? (options.content ?? source.content ?? null)
              : null,
            options.name?.trim() ?? source.name,
            options.enabled === undefined
              ? source.enabled
              : Number(options.enabled),
            sourceId,
          ],
        );
        if (options.hiddenGroupKeys !== undefined)
          await writeHiddenGroupKeys(
            tx,
            sourceId,
            options.hiddenGroupKeys,
            options.originalGroupKeys,
          );
        await cleanUnreferenced(tx);
        await writeSourceChecks(tx, sourceId, checkResults, this.now());
        const row = await tx.getFirstAsync<RawSource>(
          `${sourceSelect(this.now())} WHERE s.id = ?`,
          [sourceId],
        );
        result = row ? mapSource(row) : null;
        checkGeneration();
      });
      return result!;
    });
  }

  /**
   * 填入用户触发的 iptv-org 数据库查询所得语言。
   * 与节目单标注分开保存，仅当频道仍使用查询时的 tvg-id 才生效；
   * 节目单显式标注始终优先。
   */
  async saveLookedUpLanguages(
    updates: { channelId: string; tvgId: string; languages: string[] }[],
  ): Promise<number> {
    let changed = 0;
    await this.transaction(async (tx) => {
      for (const update of updates) {
        const value = normalizeLanguages(update.languages.join(";")).join(";");
        if (!value) continue;
        const result = await tx.runAsync(
          "UPDATE channels SET lookupLanguages = ? WHERE id = ? AND tvgId = ?",
          [value, update.channelId, update.tvgId],
        );
        changed += result.changes;
      }
    });
    return changed;
  }

  /** 结果属于完整的特定 URL；所有相同地址的记录共享状态，刷新后地址已变化的行不受影响。 */
  async saveCheckResults(
    results: {
      channelId: string;
      streamUrl: string;
      ok: boolean;
      observedAt?: number;
      responseMs?: number;
      languages?: string[];
      /** 无此字段的旧版失败调用保持 unknown，不能升级为明确失败。 */
      failureKind?: "definite" | "unknown";
    }[],
  ): Promise<void> {
    if (!results.length) return;
    // 未显式传入观测记录的兼容调用方，仍会捕获
    // 在等待另一项已排队的数据库事务之前，先记录观察时间。
    const receivedAt = this.now();
    const observations = results.map((result) => ({
      ...result,
      observedAt: result.observedAt ?? receivedAt,
    }));
    await this.transaction(async (tx) => {
      await writeChecks(tx, observations, this.now());
    });
  }

  getCheckResults(urls: readonly string[]) {
    return readChecks(this.db, urls);
  }

  async renameSource(
    sourceId: string,
    name: string,
    expectedRevision?: number,
  ): Promise<void> {
    return this.saveSourceSettings(sourceId, name, expectedRevision);
  }

  /** 只改来源属性时不重写频道选择。未操作开关时保留数据库中的当前状态。 */
  async saveSourceSettings(
    sourceId: string,
    name: string,
    expectedRevision: number | undefined,
    enabled?: boolean,
  ): Promise<void> {
    if (!name.trim()) throw new RepositoryError("invalid_input");
    await this.serialize(async () => {
      const result = await this.db.runAsync(
        `UPDATE sources SET name = ?, enabled = COALESCE(?, enabled), revision = revision + 1 WHERE id = ?${expectedRevision === undefined ? "" : " AND revision = ?"}`,
        [
          name.trim(),
          enabled === undefined ? null : Number(enabled),
          sourceId,
          ...(expectedRevision === undefined ? [] : [expectedRevision]),
        ],
      );
      if (!result.changes)
        throw new RepositoryError(
          expectedRevision === undefined ? "source_missing" : "stale_refresh",
        );
    });
  }

  async setSourceEnabled(sourceId: string, enabled: boolean): Promise<void> {
    if (!enabled) this.cancelRefresh(sourceId);
    await this.serialize(async () => {
      const result = await this.db.runAsync(
        "UPDATE sources SET enabled = ? WHERE id = ?",
        [enabled ? 1 : 0, sourceId],
      );
      if (!result.changes) throw new RepositoryError("source_missing");
    });
  }

  async setSourceError(
    sourceId: string,
    category: string,
    expectedRevision?: number,
  ): Promise<void> {
    // 调用方只提供错误类别，绝不传入可能包含 URL 的异常字符串。
    if (!/^[a-z_]{1,40}$/.test(category))
      throw new RepositoryError("invalid_input");
    await this.serialize(async () => {
      await this.db.runAsync(
        `UPDATE sources SET lastErrorCategory = ? WHERE id = ?${expectedRevision === undefined ? "" : " AND revision = ?"}`,
        expectedRevision === undefined
          ? [category, sourceId]
          : [category, sourceId, expectedRevision],
      );
    });
  }

  async deleteSource(sourceId: string): Promise<void> {
    this.cancelRefresh(sourceId);
    await this.transaction(async (tx) => {
      await tx.runAsync("DELETE FROM sources WHERE id = ?", [sourceId]);
      await rebuildMirrorGroups(tx);
      await cleanUnreferenced(tx);
    });
  }

  toggleFavorite(channelId: string): Promise<boolean> {
    return this.transaction((tx) => toggleFavorite(tx, channelId, this.now()));
  }

  /** 仅在当前会话真正开始播放后调用。 */
  async recordRecent(channelId: string): Promise<void> {
    await this.recordRecentWithCleanup(channelId);
  }

  /** Returns whether trimming playback history removed any library rows or references. */
  recordRecentWithCleanup(channelId: string): Promise<boolean> {
    return this.transaction((tx) => recordRecent(tx, channelId, this.now()));
  }

  async rememberPlayableStream(
    id: string,
    streamUrl: string,
    playable = true,
  ): Promise<boolean> {
    return this.serialize(async () => {
      const result = await this.db.runAsync(
        `UPDATE channels AS c SET ${playable ? "lastPlayableAt = ?, lastPlaybackFailureAt = NULL" : "lastPlaybackFailureAt = ?"}
         WHERE c.id = ? AND c.streamUrl = ? AND c.active = 1
           AND EXISTS (SELECT 1 FROM sources s WHERE s.id = c.sourceId AND s.enabled = 1)
           AND ${VISIBLE_CHANNEL}`,
        [this.now(), id, streamUrl],
      );
      return result.changes > 0;
    });
  }

  removeRecent(channelId: string): Promise<void> {
    return this.transaction((tx) => removeRecent(tx, channelId));
  }

  clearRecent(): Promise<void> {
    return this.transaction(clearRecent);
  }

  async getSetting<T>(key: string, fallback: T): Promise<T> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key = ?",
      [key],
    );
    if (!row) return fallback;
    try {
      const value: unknown = JSON.parse(row.value);
      return typeof value === typeof fallback &&
        (value !== null || fallback === null)
        ? (value as T)
        : fallback;
    } catch {
      return fallback;
    }
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    const json = JSON.stringify(value);
    if (!json) throw new RepositoryError("invalid_input");
    await this.serialize(async () => {
      await this.db.runAsync(
        "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [key, json],
      );
    });
  }

  async clearAll(): Promise<void> {
    for (const key of this.generations.keys()) this.cancelRefresh(key);
    await this.serialize(async () => {
      await this.db.withExclusiveTransactionAsync(async (tx) => {
        await tx.runAsync("DELETE FROM sources");
        await tx.runAsync("DELETE FROM favorite_groups");
        await tx.runAsync("DELETE FROM recent_groups");
        await tx.runAsync("DELETE FROM settings");
      });
      // 尽力截断 WAL；secure_delete 会擦除已释放的单元，但不保证物理介质已彻底清除。
      try {
        await this.db.execAsync("PRAGMA wal_checkpoint(TRUNCATE);");
      } catch {
        // 删除已经提交；检查点失败时不能将删除报告为失败。
      }
    });
  }

  /** 一致的离线快照，不包含观看历史和许可。 */
  exportBackup(): Promise<string> {
    return this.serialize(async () => {
      let text = "";
      await this.db.withExclusiveTransactionAsync(async (tx) => {
        const backup = await readBackup(tx, this.now());
        // 输出通过兼容校验后的数据，移除旧资料中无效的可选台标。
        const validated = parseBackup(JSON.stringify(backup));
        text = JSON.stringify({ ...backup, channels: validated.channels });
      });
      return text;
    });
  }

  exportBackupTo(write: (chunk: string) => Promise<void>): Promise<void> {
    return this.serialize(() =>
      this.db.withExclusiveTransactionAsync((tx) =>
        exportBackupStream(tx, this.now(), write),
      ),
    );
  }

  async restoreBackup(input: BackupInput): Promise<void> {
    const backup = typeof input === "string" ? parseBackup(input) : input;
    for (const key of this.generations.keys()) this.cancelRefresh(key);
    return this.serialize(() =>
      this.db.withExclusiveTransactionAsync((tx) =>
        Symbol.asyncIterator in backup
          ? restoreBackupStream(tx, backup)
          : writeBackup(tx, backup),
      ),
    );
  }
}
