import { m3uNameGroupKey, streamAddressKey } from "../domain/channelSources";
import { splitPlaylistRoutes } from "../domain/txtPlaylist";
import type { SqlExecutor } from "./sql";

interface Route {
  sourceId: string;
  rawKey: string;
  name: string;
  groupName: string;
  countries: string;
  languages: string;
  tvgId: string | null;
  streamUrl: string;
}
interface Member {
  sourceId: string;
  rawKey: string;
  station: string;
  urls: Set<string>;
  countries: Set<string>;
  languages: Set<string>;
  ids: Set<string>;
}
interface Alias {
  sourceId: string;
  rawKey: string;
  viewKey: string;
}

export const MIRROR_SCHEMA = `
  CREATE TABLE IF NOT EXISTS mirror_groups (
    sourceId TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    rawKey TEXT NOT NULL, viewKey TEXT NOT NULL, PRIMARY KEY(sourceId,rawKey)
  );
  CREATE INDEX IF NOT EXISTS mirror_view ON mirror_groups(viewKey,rawKey);
  CREATE INDEX IF NOT EXISTS mirror_raw ON mirror_groups(rawKey,viewKey);
`;

function addCodes(values: Set<string>, raw: string) {
  if (raw) values.add(raw.toLowerCase().split(";").sort().join(";"));
}

const PLACEHOLDER =
  /^(?:未命名频道|未命名|unnamed channel|untitled|unknown)?$/iu;

/** 全部线路的集合必须相等。占位名称、互相冲突的声明与跨不同节目共用的原始键不能作为证据。 */
function matchMirrors(routes: Route[], previous: Alias[]): Alias[] {
  const members = new Map<string, Member>();
  const oldKeys = new Map(previous.map((row) => [row.rawKey, row.viewKey]));
  for (const row of routes) {
    const id = JSON.stringify([row.sourceId, row.rawKey]);
    const station = PLACEHOLDER.test(row.name.normalize("NFKC").trim())
      ? ""
      : m3uNameGroupKey("", { name: row.name, groupName: row.groupName });
    let member = members.get(id);
    if (!member) {
      member = {
        sourceId: row.sourceId,
        rawKey: row.rawKey,
        station,
        urls: new Set(),
        countries: new Set(),
        languages: new Set(),
        ids: new Set(),
      };
      members.set(id, member);
    }
    if (member.station !== station) member.station = "";
    for (const url of splitPlaylistRoutes(row.streamUrl))
      member.urls.add(streamAddressKey(url));
    addCodes(member.countries, row.countries);
    addCodes(member.languages, row.languages);
    if (row.tvgId) member.ids.add(row.tvgId);
  }
  const buckets = new Map<string, Member[]>();
  const signatureByRaw = new Map<string, string>();
  for (const member of members.values()) {
    const signature = JSON.stringify([member.station, [...member.urls].sort()]);
    const existing = signatureByRaw.get(member.rawKey);
    signatureByRaw.set(
      member.rawKey,
      existing === undefined || existing === signature ? signature : "",
    );
    if (!member.station) continue;
    const bucket = buckets.get(signature);
    if (bucket) bucket.push(member);
    else buckets.set(signature, [member]);
  }
  const result: Alias[] = [];
  const claimed = new Set<string>();
  for (const [signature, candidates] of buckets) {
    const eligible = candidates.filter(
      (member) => signatureByRaw.get(member.rawKey) === signature,
    );
    if (
      !eligible.length ||
      new Set(eligible.map((row) => row.sourceId)).size !== eligible.length
    )
      continue;
    if (
      (["countries", "languages", "ids"] as const).some((field) => {
        const distinct = new Set<string>();
        for (const member of eligible)
          for (const value of member[field]) distinct.add(value);
        return distinct.size > 1;
      })
    )
      continue;
    const keys = new Set(eligible.map((row) => row.rawKey));
    const old = eligible
      .map((row) => oldKeys.get(row.rawKey))
      .find(
        (key) =>
          key &&
          !claimed.has(key) &&
          (keys.has(key) || !signatureByRaw.has(key)),
      );
    if (keys.size < 2 && (!old || keys.has(old))) continue;
    const viewKey = old ?? eligible[0].rawKey;
    claimed.add(viewKey);
    for (const { sourceId, rawKey } of eligible)
      result.push({ sourceId, rawKey, viewKey });
  }
  return result;
}

/** 调用方持有来源目录变更事务。来源启停及单独勾选只控制可见性，不改变镜像关系。 */
export async function rebuildMirrorGroups(tx: SqlExecutor): Promise<void> {
  const previous = await tx.getAllAsync<Alias>(
    "SELECT sourceId,rawKey,viewKey FROM mirror_groups",
  );
  if (
    !previous.length &&
    !(await tx.getFirstAsync("SELECT 1 FROM sources LIMIT 1 OFFSET 1"))
  )
    return;
  const routes =
    await tx.getAllAsync<Route>(`SELECT c.sourceId,c.groupKey AS rawKey,c.name,c.groupName,c.countries,c.languages,c.tvgId,c.streamUrl
    FROM channels c JOIN sources s ON s.id=c.sourceId WHERE c.active=1 ORDER BY s.createdAt,s.id,c.sortIndex,c.id`);
  const matches = matchMirrors(routes, previous);
  await tx.runAsync("DELETE FROM mirror_groups");
  for (let index = 0; index < matches.length; index += 300) {
    const batch = matches.slice(index, index + 300);
    await tx.runAsync(
      `INSERT INTO mirror_groups(sourceId,rawKey,viewKey) VALUES ${batch.map(() => "(?,?,?)").join(",")}`,
      batch.flatMap(({ sourceId, rawKey, viewKey }) => [
        sourceId,
        rawKey,
        viewKey,
      ]),
    );
  }
  if (!matches.length) return;
  await tx.execAsync(`
    WITH fav AS (SELECT m.viewKey, MAX(f.createdAt) AS at FROM mirror_groups m
      JOIN favorite_groups f ON f.groupKey=m.rawKey GROUP BY m.viewKey)
    INSERT INTO favorite_groups(groupKey,createdAt) SELECT DISTINCT m.rawKey,fav.at FROM mirror_groups m
      JOIN fav ON fav.viewKey=m.viewKey WHERE 1
      ON CONFLICT(groupKey) DO UPDATE SET createdAt=excluded.createdAt;
    WITH history AS (SELECT m.viewKey,r.lastPlayedAt,r.preferredChannelId,
      ROW_NUMBER() OVER(PARTITION BY m.viewKey ORDER BY r.lastPlayedAt DESC,r.preferredChannelId DESC,r.groupKey) AS position
      FROM mirror_groups m JOIN recent_groups r ON r.groupKey=m.rawKey)
    INSERT INTO recent_groups(groupKey,preferredChannelId,lastPlayedAt)
      SELECT DISTINCT m.rawKey,h.preferredChannelId,h.lastPlayedAt FROM mirror_groups m
      JOIN history h ON h.viewKey=m.viewKey AND h.position=1 WHERE 1
      ON CONFLICT(groupKey) DO UPDATE SET preferredChannelId=excluded.preferredChannelId,lastPlayedAt=excluded.lastPlayedAt;
  `);
}

/** rawKey 在同一镜像中只对应一个展示键。同一事务内同步收藏和历史。 */
export const MIRROR_MEMBER_KEYS = `SELECT ? AS rawKey UNION
  SELECT rawKey FROM mirror_groups WHERE viewKey=(SELECT viewKey FROM mirror_groups WHERE rawKey=? LIMIT 1)`;
