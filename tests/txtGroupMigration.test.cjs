const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const { parseBackup } = require("../src/data/backup.ts");
const { createTvRepository } = require("../src/features/tv/tvRepository.ts");

async function fixture(context) {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  const adapter = {
    execAsync: (sql) => database.exec(sql),
    runAsync: (sql, params = []) => database.prepare(sql).run(...params),
    getFirstAsync: (sql, params = []) =>
      database.prepare(sql).get(...params) ?? null,
    getAllAsync: (sql, params = []) => database.prepare(sql).all(...params),
    async withExclusiveTransactionAsync(task) {
      database.exec("BEGIN");
      try {
        await task(adapter);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  let sequence = 0;
  const repo = new Repository(adapter, {
    makeId: () => String(++sequence),
    now: () => ++sequence,
  });
  await repo.initialize();
  // Import the sample, then reconstruct the stored identities from v11.
  const routes = [
    ["甲", "a"],
    ["甲", "a2"],
    ["乙", "b"],
    ["乙", "b2"],
  ];
  const preview = await parseM3U(
    "#EXTM3U\n" +
      routes
        .map(
          ([name, address]) =>
            `#EXTINF:-1 group-title="本地",${name}\nhttps://example.com/${address}`,
        )
        .join("\n"),
  );
  const source = await repo.importSource({
    kind: "url",
    name: "源一",
    location: "https://example.com/channels.TXT?auth=ok",
    preview,
  });
  database
    .prepare("UPDATE channels SET groupKey = identityKey WHERE sourceId = ?")
    .run(source.id);
  const rows = (await repo.getSourceDraftSnapshot(source.id)).channels;
  return { database, repo, source, rows, preview };
}

for (const [format, version] of [
  ["TXT", 11],
  ["M3U", 12],
]) {
  test(`电视上按名称合并的收藏在 ${format} 升级后仍可取消和恢复`, async (context) => {
    const { database, repo, source, rows } = await fixture(context);
    database
      .prepare("UPDATE sources SET location = ? WHERE id = ?")
      .run(`https://example.com/live.${format}`, source.id);
    const before = createTvRepository(repo);
    await before.toggleFavorite(rows[0].id);
    assert.equal((await before.listFavorites()).length, 1);
    assert.equal((await repo.listFavorites()).length, 0);
    database.exec(`PRAGMA user_version = ${version}`);
    await repo.initialize();
    const after = createTvRepository(repo);
    const [favorite] = await after.listFavorites();
    assert.equal(favorite.name, "甲");
    assert.equal((await after.listChannelSources(favorite.groupKey)).length, 2);
    assert.equal(await after.toggleFavorite(favorite.id), false);
    assert.equal((await createTvRepository(repo).listFavorites()).length, 0);
    assert.equal(await after.toggleFavorite(favorite.id), true);
    assert.equal((await createTvRepository(repo).listFavorites()).length, 1);
  });
}

test("v11 TXT upgrade merges favorites and latest viewing while preserving shared URL state and partial choices", async (context) => {
  const { database, repo, source, rows, preview } = await fixture(context);
  const other = await repo.importSource({
    kind: "url",
    name: "M3U",
    location: "https://example.com/second",
    preview,
  });
  database
    .prepare("UPDATE channels SET groupKey = identityKey WHERE sourceId = ?")
    .run(other.id);
  await repo.toggleFavorite(rows[0].id);
  await repo.toggleFavorite(rows[1].id);
  await repo.recordRecent(rows[0].id);
  await repo.recordRecent(rows[1].id);
  await repo.saveSourceEdit(source.id, {
    expectedRevision: source.revision,
    name: source.name,
    hiddenGroupKeys: [
      rows[0].groupKey,
      rows[2].groupKey,
      rows[3].groupKey,
      "missing",
    ],
  });
  database.exec("PRAGMA user_version = 11");
  await repo.initialize();
  const merged = (await repo.getSourceDraftSnapshot(source.id)).channels;
  assert.deepEqual(
    merged.map((row) => row.id),
    rows.map((row) => row.id),
  );
  assert.equal(merged[0].groupKey, merged[1].groupKey);
  assert.notEqual(merged[0].groupKey, rows[0].groupKey);
  assert.deepEqual(
    new Set(await repo.getSourceHiddenGroupKeys(source.id)),
    new Set(["missing", merged[2].groupKey]),
  );
  const favorites = await repo.listFavorites();
  assert.deepEqual(
    new Set(favorites.map((row) => row.groupKey)),
    new Set([merged[0].groupKey, rows[0].groupKey, rows[1].groupKey]),
  );
  const recent = await repo.listRecent();
  assert.deepEqual(
    recent.map((row) => row.id),
    [rows[1].id],
  );
  assert.equal(
    (await repo.getSourceDraftSnapshot(other.id)).channels[0].groupKey,
    rows[0].groupKey,
  );
});

test("restoring an old backup merges legacy TXT keys, rejects forged keys, and preserves intentional M3U grouping on subsequent exports", async (context) => {
  const { repo, source, rows } = await fixture(context);
  await repo.toggleFavorite(rows[1].id);
  await repo.saveSourceEdit(source.id, {
    expectedRevision: source.revision,
    name: source.name,
    hiddenGroupKeys: [rows[2].groupKey, rows[3].groupKey],
  });
  const backup = JSON.parse(await repo.exportBackup());
  await repo.restoreBackup(JSON.stringify(backup));
  assert.equal((await repo.listChannels()).length, 2); // 两条可见 M3U 线路。
  delete backup.txtGroupingVersion;
  await repo.restoreBackup(JSON.stringify(backup));
  const [favorite] = await repo.listFavorites();
  assert.equal((await repo.listChannels()).length, 1);
  assert.equal((await repo.listChannelSources(favorite.groupKey)).length, 2);
  const grouped = JSON.parse(await repo.exportBackup());
  await repo.restoreBackup(JSON.stringify(grouped));
  assert.equal((await repo.listFavorites())[0].groupKey, favorite.groupKey);
  grouped.channels[0].groupKey = grouped.channels[2].groupKey;
  assert.throws(() => parseBackup(JSON.stringify(grouped)));
});

test("legacy local content decides format and mixed M3U metadata prevents a filename-only conversion", async (context) => {
  const { repo, database, preview } = await fixture(context);
  const options = {
    name: "本地",
    kind: "file",
    location: "stations.data",
    preview,
  };
  const text = "本地,#genre#\n甲,https://example.com/a\n";
  const localTxt = await repo.importSource({ ...options, content: text });
  const localM3u = await repo.importSource({
    ...options,
    location: "actually.txt",
    content: "#EXTM3U\n#EXTINF:-1,甲\nhttps://example.com/a",
  });
  const mixed = await repo.importSource({
    kind: "url",
    name: "Mixed",
    location: "https://example.com/mixed.txt",
    preview: await parseM3U(
      '#EXTM3U\n#EXTINF:-1,甲\nhttps://example.com/a\n#EXTINF:-1 tvg-id="A.cn",甲\nhttps://example.com/b',
    ),
  });
  database.exec(
    "UPDATE channels SET groupKey = identityKey WHERE tvgId IS NULL;",
  );
  database.exec("PRAGMA user_version = 11");
  await repo.initialize();
  assert.equal((await repo.getSource(localTxt.id)).channelCount, 2);
  assert.equal((await repo.getSource(localM3u.id)).channelCount, 2);
  const firstM3u = (await repo.getSourceDraftSnapshot(localM3u.id)).channels[0];
  assert.match(firstM3u.groupKey, /^m3u:/);
  assert.equal((await repo.getSource(mixed.id)).channelCount, 2);
});

test("first TXT refresh of an extensionless legacy source keeps hidden choices, favorites and the most recent route", async (context) => {
  const { repo, database, source, rows } = await fixture(context);
  database
    .prepare("UPDATE sources SET location = ? WHERE id = ?")
    .run("https://example.com/live", source.id);
  await repo.toggleFavorite(rows[1].id);
  await repo.recordRecent(rows[1].id);
  const edited = await repo.saveSourceEdit(source.id, {
    expectedRevision: source.revision,
    name: source.name,
    hiddenGroupKeys: [rows[0].groupKey, rows[1].groupKey, rows[2].groupKey],
  });
  database.exec("PRAGMA user_version = 11");
  await repo.initialize();
  assert.equal((await repo.getChannel(rows[0].id)).groupKey, rows[0].groupKey);
  const text = [
    "本地,#genre#",
    ...rows.map((row) => `${row.name},${row.streamUrl}`),
  ].join("\n");
  const refreshed = await repo.refreshSource(
    source.id,
    edited.revision,
    await parseM3U(text),
  );
  const updated = await repo.getChannel(rows[1].id);
  assert.notEqual(updated.groupKey, rows[1].groupKey);
  assert.deepEqual(await repo.getSourceHiddenGroupKeys(source.id), [
    updated.groupKey,
  ]);
  assert.deepEqual(
    (await repo.listChannels()).map((row) => row.name),
    ["乙"],
  );
  await repo.saveSourceEdit(source.id, {
    expectedRevision: refreshed.revision,
    name: source.name,
    hiddenGroupKeys: [],
  });
  assert.deepEqual(
    (await repo.listFavorites()).map((row) => row.groupKey),
    [updated.groupKey],
  );
  assert.deepEqual(
    (await repo.listRecent()).map((row) => row.id),
    [updated.id],
  );
});

test("v12 M3U 升级保留线路 ID、收藏与最近观看，合并展示选择", async (context) => {
  const { database, repo, source, rows } = await fixture(context);
  database
    .prepare("UPDATE sources SET location = ? WHERE id = ?")
    .run("https://example.com/playlist.M3U8?key=test", source.id);
  await repo.toggleFavorite(rows[0].id);
  await repo.toggleFavorite(rows[1].id);
  await repo.recordRecent(rows[0].id);
  await repo.recordRecent(rows[1].id);
  await repo.saveSourceEdit(source.id, {
    name: source.name,
    expectedRevision: source.revision,
    hiddenGroupKeys: [
      rows[0].groupKey,
      rows[2].groupKey,
      rows[3].groupKey,
      "missing",
    ],
  });
  database.exec("PRAGMA user_version=12");
  await repo.initialize();
  const grouped = (await repo.getSourceDraftSnapshot(source.id)).channels;
  assert.deepEqual(
    grouped.map((row) => row.id),
    rows.map((row) => row.id),
  );
  assert.equal(grouped[0].groupKey, grouped[1].groupKey);
  assert.match(grouped[0].groupKey, /^m3u:/);
  assert.deepEqual(
    new Set(await repo.getSourceHiddenGroupKeys(source.id)),
    new Set([grouped[2].groupKey, "missing"]),
  );
  assert.deepEqual(
    (await repo.listChannels()).map((row) => row.name),
    ["甲"],
  );
  assert.deepEqual(
    (await repo.listFavorites()).map((row) => row.groupKey),
    [grouped[0].groupKey],
  );
  assert.deepEqual(
    (await repo.listRecent()).map((row) => row.id),
    [rows[1].id],
  );
  await repo.initialize();
  assert.equal((await repo.listChannelSources(grouped[0].groupKey)).length, 2);
});

test("旧 M3U 备份恢复收藏并重新导出，只剩单线路的新版备份保留合并身份", async (context) => {
  const { database, repo, source, rows } = await fixture(context);
  database
    .prepare("UPDATE sources SET location = ? WHERE id = ?")
    .run("https://example.com/archive.m3u", source.id);
  await repo.toggleFavorite(rows[1].id);
  const v12 = JSON.parse(await repo.exportBackup());
  delete v12.m3uGroupingVersion;
  await repo.restoreBackup(JSON.stringify(v12));
  const [station] = await repo.listFavorites();
  assert.equal((await repo.listChannelSources(station.groupKey)).length, 2);
  const newest = JSON.parse(await repo.exportBackup());
  assert.equal(newest.m3uGroupingVersion, 1);
  newest.channels = newest.channels.filter((row) => row.id !== rows[0].id);
  await repo.restoreBackup(JSON.stringify(newest));
  const [retained] = await repo.listFavorites();
  assert.equal(retained.groupKey, station.groupKey);
  assert.equal(retained.id, rows[1].id);
  for (const changes of [
    { sourceId: "forged" },
    { name: "别台" },
    { groupName: "不同分类" },
    { countries: "JP" },
    { languages: "ja" },
    { tvgId: "Other.cn" },
  ]) {
    const forged = structuredClone(newest);
    Object.assign(forged.channels[0], changes);
    assert.throws(() => parseBackup(JSON.stringify(forged)));
  }
  assert.throws(() =>
    parseBackup(JSON.stringify({ ...newest, m3uGroupingVersion: 2 })),
  );
});

test("扩展名未知的来源通过 M3U 元数据判别，升级只下架更新时间日期行", async (context) => {
  const { database, repo, rows } = await fixture(context);
  database.exec("UPDATE sources SET location = 'https://example.com/list';");
  database
    .prepare("UPDATE channels SET logoUrl=? WHERE id=?")
    .run("https://example.com/logo.png", rows[0].id);
  database
    .prepare("UPDATE channels SET groupName='更新时间', name=? WHERE id=?")
    .run("2026-11-23 19:30:00", rows[2].id);
  database
    .prepare("UPDATE channels SET groupName='更新时间', name=? WHERE id=?")
    .run("新闻", rows[3].id);
  database.exec("PRAGMA user_version=12");
  await repo.initialize();
  assert.equal((await repo.getChannel(rows[2].id)).active, false);
  assert.equal((await repo.getChannel(rows[3].id)).active, true);
  assert.deepEqual(
    (await repo.listChannels()).map((row) => row.name),
    ["甲", "新闻"],
  );
});
