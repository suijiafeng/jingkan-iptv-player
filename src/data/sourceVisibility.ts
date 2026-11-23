import { RepositoryError, type SqlExecutor } from "./sql";

const MAX_KEYS = 100_000;

export async function readKnownM3uGroupKeys(
  tx: SqlExecutor,
  sourceId: string,
): Promise<Set<string>> {
  const rows = await tx.getAllAsync<{ groupKey: string }>(
    `SELECT groupKey FROM channels WHERE sourceId = ? AND groupKey GLOB 'm3u:*'
     UNION SELECT groupKey FROM source_hidden_groups WHERE sourceId = ? AND groupKey GLOB 'm3u:*'`,
    [sourceId, sourceId],
  );
  return new Set(rows.map((row) => row.groupKey));
}

export function assertVisibilityKeys(
  keys: readonly string[] | undefined,
): void {
  if (keys === undefined) return;
  if (
    !Array.isArray(keys) ||
    keys.length > MAX_KEYS ||
    keys.some(
      (key) => typeof key !== "string" || !key.trim() || key.length > 65_536,
    )
  )
    throw new RepositoryError("invalid_input");
}

export async function readHiddenGroupKeys(
  tx: SqlExecutor,
  sourceId: string,
): Promise<string[]> {
  const rows = await tx.getAllAsync<{ groupKey: string }>(
    "SELECT groupKey FROM source_hidden_groups WHERE sourceId = ? ORDER BY groupKey",
    [sourceId],
  );
  return rows.map((row) => row.groupKey);
}

/** The caller owns the transaction. Missing channels retain their choice until the source is deleted. */
export async function writeHiddenGroupKeys(
  tx: SqlExecutor,
  sourceId: string,
  keys: readonly string[],
  originalGroupKeys?: readonly string[],
): Promise<void> {
  assertVisibilityKeys(keys);
  assertVisibilityKeys(originalGroupKeys);
  const existing = new Set(await readHiddenGroupKeys(tx, sourceId));
  const next =
    originalGroupKeys === undefined ? new Set(keys) : new Set(existing);
  if (originalGroupKeys !== undefined) {
    const scope = new Set(originalGroupKeys);
    for (const key of scope) next.delete(key);
    for (const key of keys) if (scope.has(key)) next.add(key);
  }
  if (
    existing.size === next.size &&
    [...next].every((key) => existing.has(key))
  )
    return;
  await tx.runAsync("DELETE FROM source_hidden_groups WHERE sourceId = ?", [
    sourceId,
  ]);
  const values = [...next];
  for (let start = 0; start < values.length; start += 450) {
    const batch = values.slice(start, start + 450);
    await tx.runAsync(
      `INSERT INTO source_hidden_groups(sourceId, groupKey) VALUES ${batch.map(() => "(?,?)").join(",")}`,
      batch.flatMap((key) => [sourceId, key]),
    );
  }
}
