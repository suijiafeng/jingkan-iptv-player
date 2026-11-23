import { t } from "../i18n/core";
/** 仓库所需的 SQLite 接口，便于在 Node 中运行测试。 */
export type SqlValue = string | number | null;
export interface SqlExecutor {
  execAsync(sql: string): Promise<void>;
  runAsync(
    sql: string,
    params?: SqlValue[],
  ): Promise<{ changes: number; lastInsertRowId: number }>;
  getFirstAsync<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
}
export interface SqlDatabase extends SqlExecutor {
  withExclusiveTransactionAsync(
    task: (tx: SqlExecutor) => Promise<void>,
  ): Promise<void>;
}

export class RepositoryError extends Error {
  constructor(
    public readonly code:
      | "source_missing"
      | "duplicate_source_url"
      | "stale_refresh"
      | "empty_import"
      | "invalid_input"
      | "newer_schema"
      | "channel_missing",
  ) {
    super(
      {
        source_missing: t("来源已删除。"),
        duplicate_source_url: t("此订阅地址已用于其他来源。"),
        stale_refresh: t("本次刷新已被新的刷新取代，请重新刷新。"),
        empty_import: t("没有有效频道，原数据保持不变。"),
        invalid_input: t("导入内容不完整，请重新导入。"),
        newer_schema: t("本地数据由更新版本创建，请更新应用。"),
        channel_missing: t("频道已不可用。"),
      }[code],
    );
    this.name = "RepositoryError";
  }
}
