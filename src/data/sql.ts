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
        source_missing: t("library.error.sourceDeleted"),
        duplicate_source_url: t("library.error.duplicateUrl"),
        stale_refresh: t("library.error.refreshSuperseded"),
        empty_import: t("library.error.noChannels"),
        invalid_input: t("library.error.incompleteImport"),
        newer_schema: t("library.error.newerDatabase"),
        channel_missing: t("library.error.channelUnavailable"),
      }[code],
    );
    this.name = "RepositoryError";
  }
}
