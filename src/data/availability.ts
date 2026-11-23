import { normalizeLanguages } from "../domain/channelFacets";
import { normalizeRemoteUrl } from "../domain/url";
import { RepositoryError, type SqlExecutor } from "./sql";

/** 草稿提交的线路观测，包含明确成功、明确失败和未确认。 */
export interface SourceCheckResult {
  streamUrl: string;
  ok: boolean;
  observedAt: number;
  languages?: string[];
  /** 省略时保持旧草稿 false=明确失败；unknown 会替换旧证据。 */
  failureKind?: "definite" | "unknown";
}

export interface StoredCheck {
  streamUrl: string;
  checkStatus: "ok" | "unreachable" | null;
  checkedAt: number;
  failureKind?: "definite" | "unknown" | null;
  responseMs?: number | null;
  responseMeasuredAt?: number | null;
}

/** 在入队前验证并复制，防止调用方在等待事务时改动草稿结果。 */
export function copySourceChecks(
  results: readonly SourceCheckResult[] | undefined,
): SourceCheckResult[] {
  if (results === undefined) return [];
  if (!Array.isArray(results) || results.length > 100_000)
    throw new RepositoryError("invalid_input");
  return results.map((result) => {
    if (
      !result ||
      typeof result.streamUrl !== "string" ||
      typeof result.ok !== "boolean" ||
      !Number.isSafeInteger(result.observedAt) ||
      result.observedAt < 0 ||
      (result.failureKind !== undefined &&
        result.failureKind !== "definite" &&
        result.failureKind !== "unknown") ||
      (result.languages !== undefined &&
        (!Array.isArray(result.languages) ||
          result.languages.length > 100 ||
          result.languages.some(
            (language: unknown) =>
              typeof language !== "string" || language.length > 256,
          )))
    )
      throw new RepositoryError("invalid_input");
    normalizeRemoteUrl(result.streamUrl);
    return {
      streamUrl: result.streamUrl,
      ok: result.ok,
      observedAt: result.observedAt,
      ...(result.failureKind ? { failureKind: result.failureKind } : {}),
      ...(result.languages ? { languages: [...result.languages] } : {}),
    };
  });
}

/** 核对本次已保存清单，再与来源修改在同一事务中提交 URL 证据。 */
export async function writeSourceChecks(
  db: SqlExecutor,
  sourceId: string,
  results: readonly SourceCheckResult[],
  now: number,
): Promise<void> {
  if (!results.length) return;
  const urls = new Set(
    (
      await db.getAllAsync<{ streamUrl: string }>(
        "SELECT DISTINCT streamUrl FROM channels WHERE sourceId = ? AND active = 1",
        [sourceId],
      )
    ).map((row) => row.streamUrl),
  );
  if (results.some((result) => !urls.has(result.streamUrl)))
    throw new RepositoryError("invalid_input");
  await writeChecks(
    db,
    results.map((result) => ({
      ...result,
      failureKind: result.failureKind ?? "definite",
    })),
    now,
  );
}

/** 检测对象按完整地址识别，而不是频道名称或逻辑分组。 */
export async function readChecks(
  db: SqlExecutor,
  urls: readonly string[],
): Promise<StoredCheck[]> {
  const unique = [...new Set(urls)];
  const results: StoredCheck[] = [];
  for (let start = 0; start < unique.length; start += 400) {
    const batch = unique.slice(start, start + 400);
    results.push(
      ...(await db.getAllAsync<StoredCheck>(
        `SELECT streamUrl, checkStatus, checkedAt, checkFailureKind AS failureKind, responseMs, responseMeasuredAt FROM (
        SELECT streamUrl, checkStatus, checkedAt, checkFailureKind, responseMs, responseMeasuredAt,
          ROW_NUMBER() OVER (PARTITION BY streamUrl ORDER BY checkedAt DESC, (checkStatus = 'ok') DESC, (checkFailureKind = 'definite') DESC, id) AS rank
        FROM channels WHERE streamUrl IN (${batch.map(() => "?").join(",")})
          AND checkedAt IS NOT NULL
      ) WHERE rank = 1`,
        batch,
      )),
    );
  }
  return results.map(({ responseMs, responseMeasuredAt, ...entry }) =>
    responseMs != null && responseMeasuredAt != null
      ? { ...entry, responseMs, responseMeasuredAt }
      : entry,
  );
}

/** 迁移及新导入的频道继承其 URL 最近已知的检测结果。 */
export async function synchronizeChecks(
  db: SqlExecutor,
  sourceId?: string,
  includeFailureKind = true,
): Promise<void> {
  await db.runAsync(
    `UPDATE channels AS c SET (checkStatus, checkedAt${includeFailureKind ? ", checkFailureKind" : ""}) = (
      SELECT known.checkStatus, known.checkedAt${includeFailureKind ? ", known.checkFailureKind" : ""} FROM channels known
      WHERE known.streamUrl = c.streamUrl AND known.checkedAt IS NOT NULL
      ORDER BY known.checkedAt DESC, (known.checkStatus = 'ok') DESC${includeFailureKind ? ", (known.checkFailureKind = 'definite') DESC" : ""}, known.id LIMIT 1
    ) WHERE ${sourceId === undefined ? "" : "c.sourceId = ? AND "}EXISTS (
      SELECT 1 FROM channels known WHERE known.streamUrl = c.streamUrl
        AND known.checkedAt IS NOT NULL
    )`,
    sourceId === undefined ? [] : [sourceId],
  );
}

/** 新导入的记录也继承同地址其它记录已经识别到的音轨语言。此操作独立于 synchronizeChecks，后者还会在音轨列尚不存在的旧版本迁移中运行。 */
export async function synchronizeStreamLanguages(
  db: SqlExecutor,
  sourceId: string,
): Promise<void> {
  await db.runAsync(
    `UPDATE channels AS c SET streamLanguages = (
      SELECT known.streamLanguages FROM channels known
      WHERE known.streamUrl = c.streamUrl AND known.streamLanguages <> ''
      ORDER BY known.checkedAt DESC, known.id LIMIT 1
    ) WHERE c.sourceId = ? AND c.streamLanguages = '' AND EXISTS (
      SELECT 1 FROM channels known
      WHERE known.streamUrl = c.streamUrl AND known.streamLanguages <> ''
    )`,
    [sourceId],
  );
}

/** 按观察发生的顺序记录地址可达性，而非按保存顺序。同一时间戳下，无论哪次保存先到，成功结果优先。只有检测读取过主清单时，才替换已保存的音轨语言；否则保留上次已知的语言。 */
export async function writeChecks(
  db: SqlExecutor,
  results: readonly {
    streamUrl: string;
    ok: boolean;
    observedAt: number;
    responseMs?: number;
    languages?: string[];
    failureKind?: "definite" | "unknown";
  }[],
  now: number,
): Promise<void> {
  for (const result of results) {
    // 时钟回拨会使来自旧时钟、仍在途中的观测结果
    // 无法确定；丢弃这些结果，等待新的明确检测重新观测。
    if (!Number.isFinite(result.observedAt) || result.observedAt > now)
      continue;
    const failureKind = result.ok ? null : (result.failureKind ?? "unknown");
    const status = result.ok
      ? "ok"
      : failureKind === "definite"
        ? "unreachable"
        : null;
    const measured =
      result.ok &&
      typeof result.responseMs === "number" &&
      Number.isSafeInteger(result.responseMs) &&
      result.responseMs >= 0;
    const timing = measured || failureKind === "definite";
    await db.runAsync(
      `UPDATE channels SET checkStatus = ?, checkedAt = ?, checkFailureKind = ?${result.languages ? ", streamLanguages = ?" : ""}${timing ? ", responseMs = ?, responseMeasuredAt = ?" : ""}
      WHERE streamUrl = ? AND (
        checkedAt IS NULL OR checkedAt > ? OR checkedAt < ? OR
        (checkedAt = ? AND (
          ? = 'ok' OR
          (checkStatus IS NOT 'ok' AND (checkFailureKind IS NOT 'definite' OR ? = 'definite'))
        ))
      )`,
      [
        status,
        result.observedAt,
        failureKind,
        ...(result.languages
          ? [normalizeLanguages(result.languages.join(";")).join(";")]
          : []),
        ...(timing
          ? [
              measured ? result.responseMs! : null,
              measured ? result.observedAt : null,
            ]
          : []),
        result.streamUrl,
        // 保存在未来的时间戳也属于原先的时钟；
        // 回拨后产生的新观测可以覆盖它。
        now,
        result.observedAt,
        result.observedAt,
        status,
        failureKind,
      ],
    );
  }
}
