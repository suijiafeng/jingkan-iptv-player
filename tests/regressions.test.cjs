const assert = require("node:assert/strict");
const { Buffer } = require("node:buffer");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { parseM3U, requireRefreshPreview } = require("../src/domain/m3u.ts");
const {
  withPrivateNetworkAccess,
} = require("../src/features/source/sourceNetworkAccess.ts");
const {
  isPrivateNetworkAllowed,
  normalizeRemoteUrl,
  setAllowPrivateNetworks,
} = require("../src/domain/url.ts");
const { channelArtworkUrl } = require("../src/domain/channelArtwork.ts");
const {
  BACKUP_STREAM_MAGIC,
  MAX_BACKUP_BYTES,
  parseBackup,
} = require("../src/data/backup.ts");

async function createFixture(context, logoUrl = null) {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  const adapter = {
    async execAsync(sql) {
      database.exec(sql);
    },
    async runAsync(sql, params = []) {
      return database.prepare(sql).run(...params);
    },
    async getFirstAsync(sql, params = []) {
      return database.prepare(sql).get(...params) ?? null;
    },
    async getAllAsync(sql, params = []) {
      return database.prepare(sql).all(...params);
    },
    async withExclusiveTransactionAsync(task) {
      database.exec("BEGIN IMMEDIATE");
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
  const repository = new Repository(adapter, {
    makeId: () => String(++sequence),
  });
  await repository.initialize();
  const playlist = `#EXTM3U\n#EXTINF:-1 tvg-id="Demo.cn"${logoUrl === null ? "" : ` tvg-logo="${logoUrl}"`},Demo\nhttps://example.com/live.m3u8\n`;
  const preview = await parseM3U(playlist);
  await repository.importSource({
    name: "Demo",
    kind: "url",
    location: "https://example.com/list.m3u",
    preview,
  });
  const channel = (await repository.listChannels())[0];
  await repository.toggleFavorite(channel.id);
  return { repository, channel, database };
}

for (const logoUrl of [
  null,
  "/images/logo.png",
  "http://192.168.1.2/logo.png",
  "javascript:alert(1)",
  "https://example.com/logo.png",
]) {
  test(`备份往返保留频道和收藏，兼容台标 ${logoUrl}`, async (context) => {
    const { repository, channel } = await createFixture(context, logoUrl);
    const text = await repository.exportBackup();
    assert.equal(JSON.parse(text).preferences.skipUnreachable, true);
    assert.equal(JSON.parse(text).preferences.swipeReverse, false);
    const expectedLogo = logoUrl?.startsWith("http") ? logoUrl : null;
    assert.equal(JSON.parse(text).channels[0].logoUrl, expectedLogo);
    // 导出只处理快照，不改动设备上的原资料。
    assert.equal((await repository.getChannel(channel.id)).logoUrl, logoUrl);
    await repository.clearAll();
    await repository.restoreBackup(text);
    const restored = (await repository.listFavorites())[0];
    assert.equal(restored.id, channel.id);
    assert.equal(restored.streamUrl, channel.streamUrl);
    assert.equal(restored.logoUrl, expectedLogo);
  });
}

test("旧备份中的无效台标可恢复，非字符串台标仍拒绝", async (context) => {
  const { repository } = await createFixture(context);
  const backup = JSON.parse(await repository.exportBackup());
  backup.channels[0].logoUrl = "/old/logo.png";
  await repository.restoreBackup(JSON.stringify(backup));
  assert.equal((await repository.listFavorites())[0].logoUrl, null);
  backup.channels[0].logoUrl = { uri: "https://example.com/logo.png" };
  assert.throws(() => parseBackup(JSON.stringify(backup)));
});

test("不安全播放地址仍拒绝，恢复失败保留原资料", async (context) => {
  const { repository, channel } = await createFixture(context);
  const before = await repository.exportBackup();
  const backup = JSON.parse(before);
  for (const url of [
    "http://127.0.0.1:22/live.m3u8",
    "http://user:password@192.168.1.1/live",
    "http://239.1.1.1/live",
    "file:///tmp/playlist",
  ]) {
    backup.channels[0].streamUrl = url;
    await assert.rejects(repository.restoreBackup(JSON.stringify(backup)));
  }
  const after = (await repository.listFavorites())[0];
  assert.equal(after.id, channel.id);
  assert.equal(after.streamUrl, channel.streamUrl);
});

test("内网节目单可以离线备份、恢复和再次导出，无需恢复联网权限", async (context) => {
  const { repository } = await createFixture(context);
  const location = "http://192.168.1.20/playlist.m3u";
  const streamUrl = "http://127.0.0.1:8888/demo";
  const logoUrl = "https://nas.lan/logo.png";
  setAllowPrivateNetworks(true);
  try {
    await repository.importSource({
      name: "LAN",
      kind: "url",
      location,
      preview: await parseM3U(
        `#EXTM3U\n#EXTINF:-1 tvg-logo="${logoUrl}",LAN\n${streamUrl}\n`,
      ),
    });
  } finally {
    setAllowPrivateNetworks(false);
  }
  await repository.setSetting("remoteAllowed", true);
  await repository.setSetting("allowPrivateNetworks", true);
  const json = await repository.exportBackup();
  const chunks = [];
  await repository.exportBackupTo(async (chunk) => chunks.push(chunk));
  async function* lines() {
    for (const chunk of chunks) yield* chunk.slice(0, -1).split("\n");
  }
  for (const input of [json, lines()]) {
    await repository.restoreBackup(input);
    assert.equal(await repository.getSetting("remoteAllowed", false), false);
    assert.equal(
      await repository.getSetting("allowPrivateNetworks", false),
      false,
    );
    assert.equal(isPrivateNetworkAllowed(), false);
    assert.equal(
      (await repository.findSourceByUrl(location + "#copy"))?.name,
      "LAN",
    );
    assert.throws(() => normalizeRemoteUrl(streamUrl), {
      privateNetworkBlocked: true,
    });
    assert.equal(channelArtworkUrl(logoUrl), null);
    const saved = JSON.parse(await repository.exportBackup());
    assert.ok(saved.sources.some((source) => source.location === location));
    assert.equal(
      saved.channels.find((row) => row.streamUrl === streamUrl).logoUrl,
      logoUrl,
    );
    assert.equal((await repository.listFavorites()).length, 1);
    await repository.exportBackupTo(async () => {});
  }
});

test("混合节目单被权限过滤后不能覆盖原频道，授权后可复用原文更新", async (context) => {
  const { repository } = await createFixture(context);
  context.after(() => setAllowPrivateNetworks(false));
  const text = [
    "#EXTM3U",
    "#EXTINF:-1,公共",
    "https://example.org/live",
    "#EXTINF:-1,家庭",
    "http://nas.lan/live",
  ].join("\n");
  setAllowPrivateNetworks(true);
  const source = await repository.importSource({
    name: "混合",
    kind: "url",
    location: "https://example.org/list.m3u",
    preview: await parseM3U(text),
  });
  setAllowPrivateNetworks(false);
  const partial = await parseM3U(text);
  assert.equal(partial.channels.length, 1);
  assert.equal(partial.privateNetworkBlocked, true);
  await assert.rejects(
    repository.refreshSource(source.id, source.revision, partial),
    { privateNetworkBlocked: true },
  );
  const parse = () => parseM3U(text).then(requireRefreshPreview);
  const { signal } = new AbortController();
  const denied = await withPrivateNetworkAccess(parse, signal, async () => false);
  assert.equal(denied, undefined);
  const original = await repository.getSource(source.id);
  assert.equal(original.revision, source.revision);
  assert.equal(original.channelCount, 2);

  let prompts = 0;
  const complete = await withPrivateNetworkAccess(parse, signal, async () => {
    prompts++;
    setAllowPrivateNetworks(true);
    return true;
  });
  assert.equal(prompts, 1);
  const updated = await repository.refreshSource(source.id, source.revision, complete);
  assert.equal(updated.channelCount, 2);
  assert.equal(updated.revision, source.revision + 1);
});

test("替换 TXT 时保护同台的内网备线，受限端口不会误触发授权", async () => {
  setAllowPrivateNetworks(false);
  const prefix = "新闻,https://example.org/live#http://nas.lan";
  const partial = await parseM3U(prefix + "/live");
  assert.throws(() => requireRefreshPreview(partial), {
    privateNetworkBlocked: true,
  });
  const invalid = await parseM3U(prefix + ":22/live");
  assert.equal(invalid.issueCounts.unsafe_url, 1);
  assert.equal(requireRefreshPreview(invalid).channels.length, 1);
});

test("流式备份可往返恢复超过 32 MiB 的频道库，截断时保留本机资料", async (context) => {
  const { repository, channel } = await createFixture(context);
  const playlist =
    "#EXTM3U\n" +
    ("#" + "a".repeat(1022) + "\n").repeat(7 * 1024) +
    "#EXTINF:-1,本地频道\nhttps://example.com/additional.m3u8\n";
  const preview = await parseM3U(playlist);
  for (let index = 0; index < 5; index++) {
    await repository.importSource({
      name: `本地来源 ${index}`,
      kind: "file",
      location: `source-${index}.m3u`,
      content: playlist,
      preview,
    });
  }
  const chunks = [];
  await repository.exportBackupTo(async (chunk) => chunks.push(chunk));
  assert.ok(chunks[0].startsWith(BACKUP_STREAM_MAGIC + "\n"));
  assert.ok(
    chunks.reduce((bytes, chunk) => bytes + Buffer.byteLength(chunk), 0) >
      MAX_BACKUP_BYTES,
  );

  const { repository: restored } = await createFixture(context);
  await restored.setSetting("remoteAllowed", true);
  async function* lines(parts) {
    for (const chunk of parts) yield* chunk.slice(0, -1).split("\n");
  }
  await assert.rejects(restored.restoreBackup(lines(chunks.slice(0, -1))));
  assert.equal((await restored.listSources()).length, 1);
  assert.equal(await restored.getSetting("remoteAllowed", false), true);
  assert.equal((await restored.listFavorites())[0].id, channel.id);

  await restored.restoreBackup(lines(chunks));
  const sources = await restored.listSources();
  assert.equal(sources.length, 6);
  for (const source of sources.filter((source) => source.kind === "file")) {
    assert.equal(await restored.getSourceContent(source.id), playlist);
  }
  assert.equal((await restored.listFavorites())[0].id, channel.id);
  assert.equal(await restored.getSetting("remoteAllowed", false), false);
});

for (const streamUrl of [
  "https://example.com/live.m3u8?token=abc$def",
  "https://example.com/live.m3u8?token=abc%24def",
  "https://example.com/live.m3u8?token=abc$def&quality=hd",
  "https://example.com/live.m3u8#token=abc$def",
]) {
  test(`TXT 完整保留认证参数及片段 ${streamUrl}`, async () => {
    const preview = await parseM3U(`Demo,${streamUrl}`);
    assert.equal(preview.channels[0].streamUrl, streamUrl);
  });
}

test("TXT 仍支持无参数线路备注与多地址", async () => {
  const preview = await parseM3U(
    "Demo,https://example.com/a.m3u8$线路一#https://example.com/b.m3u8$线路二",
  );
  assert.deepEqual(
    preview.channels.map((channel) => channel.streamUrl),
    ["https://example.com/a.m3u8", "https://example.com/b.m3u8"],
  );
});

test("TXT 多地址分别保留查询令牌和移除无参数备注", async () => {
  const preview = await parseM3U(
    "Demo,https://example.com/a.m3u8?token=abc$def#https://example.com/b.m3u8$线路二",
  );
  assert.deepEqual(
    preview.channels.map((channel) => channel.streamUrl),
    ["https://example.com/a.m3u8?token=abc$def", "https://example.com/b.m3u8"],
  );
});

test("中英文切换与语言设置不改变备份中的频道和收藏", async (context) => {
  const core = require("../src/i18n/core.ts");
  context.after(() => core.setLanguagePreference("system"));
  const { repository, channel } = await createFixture(context);
  core.setLanguagePreference("zh-Hans");
  const chinese = JSON.parse(await repository.exportBackup());
  await repository.setSetting(core.LANGUAGE_SETTING, "en");
  core.setLanguagePreference("en");
  const english = JSON.parse(await repository.exportBackup());
  assert.deepEqual(english.channels, chinese.channels);
  assert.deepEqual(english.favorites, chinese.favorites);
  assert.deepEqual(english.sources, chinese.sources);
  assert.equal((await repository.listFavorites())[0].id, channel.id);
  await repository.restoreBackup(JSON.stringify(chinese));
  assert.equal((await repository.listFavorites())[0].id, channel.id);
  assert.equal(
    await repository.getSetting(core.LANGUAGE_SETTING, "system"),
    "system",
  );
});

test("删除最近记录仅移除目标频道历史，保留其他记录、频道和收藏", async (context) => {
  const { repository, channel } = await createFixture(context);
  const preview = await parseM3U(
    '#EXTM3U\n#EXTINF:-1 tvg-id="Other.cn",Other\nhttps://example.com/other.m3u8',
  );
  await repository.importSource({
    name: "Other",
    kind: "url",
    location: "https://example.com/other.m3u",
    preview,
  });
  const other = (await repository.listChannels()).find(
    (item) => item.id !== channel.id,
  );
  await repository.recordRecent(channel.id);
  await repository.recordRecent(other.id);
  await repository.removeRecent(channel.id);
  assert.deepEqual(
    (await repository.listRecent()).map((item) => item.id),
    [other.id],
  );
  assert.equal((await repository.listFavorites())[0].id, channel.id);
  assert.equal((await repository.listChannels()).length, 2);
});

test("删除最近记录失败时事务回滚，观看记录与收藏仍保留", async (context) => {
  const { repository, channel, database } = await createFixture(context);
  await repository.recordRecent(channel.id);
  database.exec(
    "CREATE TRIGGER fail_recent_delete BEFORE DELETE ON recent_groups BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END;",
  );
  await assert.rejects(repository.removeRecent(channel.id));
  assert.equal((await repository.listRecent())[0].id, channel.id);
  assert.equal((await repository.listFavorites())[0].id, channel.id);
});

test("频道分类元数据读取全部有效线路并使用生效语言", async (context) => {
  const { repository, channel, database } = await createFixture(context);
  const preview = await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@HD" tvg-country="cn;CN" group-title="News",Demo News
https://example.com/alternative.m3u8
#EXTINF:-1 group-title="News",Local News
https://example.com/local.m3u8
#EXTINF:-1,Uncategorized
https://example.com/uncategorized.m3u8
#EXTINF:-1,Inactive
https://example.com/inactive.m3u8`);
  const alternative = await repository.importSource({
    name: "More",
    kind: "url",
    location: "https://example.com/more.m3u",
    preview,
  });
  await repository.setSourceLanguages(alternative.id, {
    defaultLanguage: "",
    groups: { 新闻: "eng" },
  });
  database.exec("UPDATE channels SET active = 0 WHERE name = 'Inactive'");
  await repository.saveLookedUpLanguages([
    { channelId: channel.id, tvgId: channel.tvgId, languages: ["yue", "yue"] },
  ]);

  const rows = await repository.listChannelCatalogMetadata();
  assert.equal(rows.length, 4);
  const byName = new Map(rows.map((row) => [row.name, row]));
  assert.deepEqual(byName.get("Demo News"), {
    groupKey: channel.groupKey,
    sourceId: alternative.id,
    name: "Demo News",
    groupName: "新闻",
    tvgId: "Demo.cn@HD",
    countries: ["CN"],
    languages: ["en"],
  });
  assert.deepEqual(byName.get("Demo").languages, ["yue"]);
  assert.deepEqual(byName.get("Uncategorized").countries, []);
  assert.deepEqual(byName.get("Uncategorized").languages, []);
  assert.equal(byName.get("Uncategorized").tvgId, null);
  await repository.setSourceEnabled(alternative.id, false);
  assert.deepEqual(
    (await repository.listChannelCatalogMetadata()).map((row) => row.name),
    ["Demo"],
  );
});

test("多分组语言遵循每个频道的分组顺序，显式语言和来源默认语言优先级保持不变", async (context) => {
  const { repository } = await createFixture(context);
  const source = await repository.importSource({
    name: "Ordered languages",
    kind: "url",
    location: "https://example.com/ordered-languages.m3u",
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 group-title="Group B;Group A",B first
https://example.com/b-first.m3u8
#EXTINF:-1 group-title="Group A;Group B",A first
https://example.com/a-first.m3u8
#EXTINF:-1 group-title="Group B;Group A" tvg-language="yue",Declared language
https://example.com/declared-language.m3u8
#EXTINF:-1 group-title="Other group",Source default
https://example.com/source-default.m3u8`),
  });
  await repository.setSourceLanguages(source.id, {
    defaultLanguage: "ja",
    groups: { "Group A": "en", "Group B": "zh" },
  });

  const expected = new Map([
    ["B first", ["zh", "en"]],
    ["A first", ["en", "zh"]],
    ["Declared language", ["yue"]],
    ["Source default", ["ja"]],
  ]);
  const channels = await repository.listChannels({ sourceId: source.id });
  const metadata = await repository.listChannelCatalogMetadata({
    sourceId: source.id,
  });
  for (const rows of [channels, metadata]) {
    assert.equal(rows.length, expected.size);
    for (const row of rows)
      assert.deepEqual(row.languages, expected.get(row.name), row.name);
  }
});

test("跨源规范频道 ID 与高清版本合并，停用来源仍保留备用、收藏和最近观看", async (context) => {
  const { repository, channel } = await createFixture(context);
  await repository.recordRecent(channel.id);
  const before = (await repository.listRecent())[0];
  const alternative = await repository.importSource({
    name: "高清备用来源",
    kind: "url",
    location: "https://example.com/hd-list.m3u",
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@HD",Demo 高清
https://example.com/hd-live.m3u8`),
  });

  const visible = await repository.listChannels();
  assert.equal(visible.length, 1);
  assert.equal(visible[0].groupKey, channel.groupKey);
  assert.equal(visible[0].favorite, true);
  assert.equal(
    (await repository.listChannels({ includeVariants: true })).length,
    2,
  );
  const routes = await repository.listChannelSources(channel.groupKey);
  assert.equal(routes.length, 2);
  assert.equal(new Set(routes.map((row) => row.streamUrl)).size, 2);
  assert.ok(routes.every((row) => row.favorite));
  const backup = routes.find((row) => row.sourceId === alternative.id);
  assert.ok(backup);
  assert.equal(backup.qualityLabel, "高清");
  assert.equal((await repository.listRecent())[0].id, channel.id);

  await repository.setSourceEnabled(channel.sourceId, false);
  assert.deepEqual(
    (await repository.listChannelSources(channel.groupKey)).map(
      (row) => row.id,
    ),
    [backup.id],
  );
  assert.deepEqual(
    (await repository.listChannels()).map((row) => row.id),
    [backup.id],
  );
  assert.deepEqual(
    (await repository.listFavorites()).map((row) => row.id),
    [backup.id],
  );
  const retainedRecent = await repository.listRecent();
  assert.equal(retainedRecent.length, 1);
  assert.equal(retainedRecent[0].id, backup.id);
  assert.equal(retainedRecent[0].lastPlayedAt, before.lastPlayedAt);

  await repository.recordRecent(backup.id);
  await repository.setSourceEnabled(channel.sourceId, true);
  assert.equal((await repository.listChannels()).length, 1);
  assert.equal(
    (await repository.listChannelSources(channel.groupKey)).length,
    2,
  );
  assert.equal((await repository.listFavorites()).length, 1);
  assert.equal((await repository.listRecent())[0].id, backup.id);
});

test("停用播放源仍可预览本源有效频道，代表行去重且排除刷新前旧频道", async (context) => {
  const { repository, channel } = await createFixture(context);
  const lines = `#EXTINF:-1 tvg-id="Demo.cn@SD",Demo SD
https://example.com/demo-sd.m3u8
#EXTINF:-1 tvg-id="Demo.cn@HD" group-title="News",Demo HD
https://example.com/demo-hd.m3u8`;
  const source = await repository.importSource({
    name: "Preview",
    kind: "url",
    location: "https://example.com/preview.m3u",
    preview: await parseM3U(`#EXTM3U
${lines}
#EXTINF:-1,Retired
https://example.com/retired.m3u8`),
  });
  const { id: sourceId, revision } = source;
  const retired = (await repository.listChannels({ sourceId })).find(
    (row) => row.name === "Retired",
  );
  assert.ok(retired);
  await repository.toggleFavorite(retired.id);
  await repository.refreshSource(
    sourceId,
    revision,
    await parseM3U(`#EXTM3U\n${lines}`),
  );
  const current = await repository.listChannels({ sourceId });
  assert.deepEqual(
    current.map((row) => row.name),
    ["Demo SD"],
  );
  assert.equal(current[0].groupKey, channel.groupKey);

  await repository.setSourceEnabled(sourceId, false);
  assert.deepEqual(await repository.listChannels({ sourceId }), []);
  assert.deepEqual(
    await repository.listChannelCatalogMetadata({ sourceId }),
    [],
  );
  const preview = await repository.listChannels({
    sourceId,
    includeDisabled: true,
  });
  assert.deepEqual(
    preview.map((row) => row.name),
    ["Demo SD"],
  );
  assert.equal(preview[0].active, false);
  assert.deepEqual(
    (await repository.listChannels({ sourceId, includeInactive: true }))
      .map((row) => row.name)
      .sort(),
    ["Demo SD", "Retired"],
  );
  const metadata = await repository.listChannelCatalogMetadata({
    sourceId,
    includeDisabled: true,
  });
  assert.deepEqual(
    metadata.map(({ name, groupName }) => [name, groupName]).sort(),
    [
      ["Demo HD", "新闻"],
      ["Demo SD", "未分组"],
    ],
  );
  assert.ok(
    metadata.every(
      (row) => row.sourceId === sourceId && row.groupKey === channel.groupKey,
    ),
  );
});

test("同时添加同址订阅只创建一次，地址路径和查询参数保持区分", async (context) => {
  const { repository } = await createFixture(context);
  const preview = await parseM3U(
    "#EXTM3U\n#EXTINF:-1,示例\nhttps://example.com/live",
  );
  const input = { name: "同名来源", kind: "url", preview };
  const url = "https://example.com/TV?auth=AbC&index=2";
  const imports = await Promise.all([
    repository.importSource({ ...input, location: url }),
    repository.importSource({
      ...input,
      location: "HTTPS://EXAMPLE.COM:443/TV?auth=AbC&index=2#top",
    }),
  ]);
  assert.equal(imports[0].id, imports[1].id);
  assert.deepEqual(
    imports.map((source) => !!source.alreadyExists),
    [false, true],
  );
  const distinct = [
    url.replace("TV", "tv"),
    url.replace("AbC", "abc"),
    url.replace("auth=AbC&index=2", "index=2&auth=AbC"),
  ];
  for (const location of distinct) {
    assert.equal(await repository.findSourceByUrl(location), null);
    assert.notEqual(
      (await repository.importSource({ ...input, location })).id,
      imports[0].id,
    );
  }
  const local = {
    ...input,
    kind: "file",
    location: "same.txt",
    content: "示例,https://example.com/live",
  };
  const first = await repository.importSource(local);
  const second = await repository.importSource(local);
  assert.notEqual(first.id, second.id);
});

test("旧的重复订阅保留各自配置，重复添加定位到已启用的配置，来源改址冲突原子回滚", async (context) => {
  const { repository, database, channel } = await createFixture(context);
  const [original] = await repository.listSources();
  const preview = await parseM3U(
    "#EXTM3U\n#EXTINF:-1,不同频道\nhttps://example.com/other",
  );
  const input = { name: "新的名字", kind: "url", preview };
  const older = await repository.importSource({
    ...input,
    location: "https://example.com/other",
  });
  database
    .prepare("UPDATE sources SET location=? WHERE id=?")
    .run("HTTPS://EXAMPLE.COM:443/list.m3u#legacy", older.id);
  await repository.saveSourceEdit(original.id, {
    name: original.name,
    expectedRevision: original.revision,
    hiddenGroupKeys: [channel.groupKey],
  });
  await repository.setSourceEnabled(original.id, false);
  const {
    groupSourceSubscriptions,
  } = require("../src/domain/sourceSubscriptions.ts");
  const [group] = groupSourceSubscriptions(await repository.listSources());
  assert.equal(group.source.id, older.id);
  assert.deepEqual(
    group.duplicates.map((row) => row.id),
    [original.id],
  );
  const [visibleGroup] = groupSourceSubscriptions(
    await repository.listSources(),
    new Map([
      [original.id, 0],
      [older.id, 1],
    ]),
  );
  assert.equal(visibleGroup.source.id, original.id);
  assert.equal(visibleGroup.duplicates[0].id, older.id);
  const reused = await repository.importSource({
    ...input,
    location: original.location,
  });
  assert.equal(reused.alreadyExists, true);
  assert.equal(reused.id, older.id);
  assert.equal(
    (await repository.findSourceByUrl(original.location)).id,
    older.id,
  );
  await repository.setSourceEnabled(older.id, false);
  const disabled = await repository.importSource({
    ...input,
    location: original.location,
  });
  assert.equal(disabled.id, original.id);
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.name, original.name);
  assert.deepEqual(await repository.getSourceHiddenGroupKeys(disabled.id), [
    channel.groupKey,
  ]);
  assert.equal((await repository.getChannel(channel.id)).favorite, true);

  const third = await repository.importSource({
    ...input,
    location: "https://example.com/new",
  });
  const before = await repository.getSourceDraftSnapshot(third.id);
  await assert.rejects(
    repository.refreshSource(third.id, third.revision, preview, {
      location: original.location,
      name: "不应提交",
    }),
    { code: "duplicate_source_url" },
  );
  assert.deepEqual(await repository.getSourceDraftSnapshot(third.id), before);
  await repository.refreshSource(older.id, older.revision, preview, {
    location: original.location,
  });
  const backup = await repository.exportBackup();
  await repository.restoreBackup(backup);
  assert.equal((await repository.listSources()).length, 3);
  assert.deepEqual(await repository.getSourceHiddenGroupKeys(original.id), [
    channel.groupKey,
  ]);
});

test("两种备份都保留外观和播放偏好，不带回授权或历史记录", async (context) => {
  const { repository, channel } = await createFixture(context);
  const prefs = {
    interfaceLanguage: "fr",
    interfaceTheme: "light",
    miniPlayer: false,
    backgroundPlayback: false,
  };
  for (const [key, value] of Object.entries({
    ...prefs,
    remoteAllowed: true,
    artworkAllowed: true,
  }))
    await repository.setSetting(key, value);
  await repository.recordRecent(channel.id);
  const text = await repository.exportBackup();
  const chunks = [];
  await repository.exportBackupTo(async (chunk) => chunks.push(chunk));
  async function* lines() {
    for (const chunk of chunks) yield* chunk.slice(0, -1).split("\n");
  }
  const data = JSON.parse(text);
  assert.ok(!("remoteAllowed" in data.preferences));
  assert.ok(!("artworkAllowed" in data.preferences));
  data.preferences.remoteAllowed = true;
  data.preferences.artworkAllowed = true;
  for (const input of [JSON.stringify(data), lines()]) {
    await repository.setSetting("remoteAllowed", true);
    await repository.setSetting("artworkAllowed", true);
    await repository.setSetting("interfaceTheme", "dark");
    await repository.restoreBackup(input);
    for (const [key, value] of Object.entries(prefs))
      assert.equal(
        await repository.getSetting(
          key,
          typeof value === "string" ? "" : !value,
        ),
        value,
      );
    assert.equal(await repository.getSetting("remoteAllowed", false), false);
    assert.equal(await repository.getSetting("artworkAllowed", false), false);
    assert.deepEqual(await repository.listRecent(), []);
  }
  data.preferences = { mobileWarning: true };
  await repository.restoreBackup(JSON.stringify(data));
  assert.equal(await repository.getSetting("interfaceTheme", ""), "dark");
  assert.equal(await repository.getSetting("interfaceLanguage", ""), "system");
  assert.equal(await repository.getSetting("backgroundPlayback", false), true);
  for (const bad of [
    { interfaceTheme: "fake" },
    { interfaceLanguage: "xx" },
    { backgroundPlayback: "yes" },
  ]) {
    data.preferences = { mobileWarning: true, ...bad };
    assert.throws(() => parseBackup(JSON.stringify(data)));
  }
});
