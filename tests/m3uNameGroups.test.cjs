const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { parseM3U } = require("../src/domain/m3u.ts");
const {
  m3uNameGroupKey,
  m3uNameGroupKeys,
  parsedChannelGroupKey,
} = require("../src/domain/channelSources.ts");
const {
  sourceDraftChannels,
  refreshDraftVisibility,
} = require("../src/features/source/sourceChannelSelection.ts");

test("无 ID 的 M3U 同名频道匹配同一来源、分组、国家和语言，保留节目版本", async () => {
  const common =
    'group-title="Sports;News" tvg-country="CN;US" tvg-language="en;zh"';
  const entries = [
    [common, "Station", "one"],
    [
      'group-title="News;Sports" tvg-country="US;CN" tvg-language="zh;en"',
      "ＳＴＡＴＩＯＮ",
      "two",
    ],
    [
      'group-title="Sports" tvg-country="CN;US" tvg-language="en;zh"',
      "Station",
      "other-group",
    ],
    [
      'group-title="Sports;News" tvg-country="US" tvg-language="en;zh"',
      "Station",
      "other-country",
    ],
    [
      'group-title="Sports;News" tvg-country="CN;US" tvg-language="en"',
      "Station",
      "other-language",
    ],
    [common, "Station +1", "timeshift"],
    [common, "Station+", "plus"],
    [common, "Station 4K", "4k"],
    [common, "Station Europe", "europe"],
    [common + ' tvg-id="Station.cn"', "Station", "with-id"],
    [common, "", "unknown-one"],
    [common, "", "unknown-two"],
  ];
  const { channels: rows } = await parseM3U(
    "#EXTM3U\n" +
      entries
        .map(
          ([attributes, name, path]) =>
            `#EXTINF:-1 ${attributes},${name}\nhttps://example.com/${path}`,
        )
        .join("\n"),
  );
  const selected = m3uNameGroupKeys("A", rows);
  assert.deepEqual([...selected], [m3uNameGroupKey("A", rows[0])]);
  assert.notEqual(m3uNameGroupKey("A", rows[0]), m3uNameGroupKey("B", rows[0]));
  assert.equal(
    parsedChannelGroupKey("A", rows[9], selected),
    "iptv:station.cn",
  );
  const draft = sourceDraftChannels("A", rows);
  assert.equal(draft.length, 11);
  assert.equal(draft[0].variants.length, 2);
  assert.ok(draft.slice(1).every(({ variants }) => variants.length === 1));
  assert.equal(m3uNameGroupKeys("A", [rows[0], rows[0]]).size, 0);
  assert.equal(
    m3uNameGroupKeys("A", [rows[0], { ...rows[1], fromTxt: true }]).size,
    0,
  );
});

test("M3U 单例按 URL 跨来源匹配，已合并的频道刷新后剩一条新线路仍继承选择", async () => {
  const { channels: rows } = await parseM3U(`#EXTM3U
#EXTINF:-1 group-title="News",台一
https://example.com/one
#EXTINF:-1 group-title="News",台一
https://example.com/two`);
  const single = sourceDraftChannels("A", rows.slice(0, 1));
  assert.equal(single[0].groupKey, rows[0].identityKey);
  assert.equal(
    sourceDraftChannels("B", rows.slice(0, 1))[0].groupKey,
    single[0].groupKey,
  );
  const multi = sourceDraftChannels("A", rows);
  assert.deepEqual(
    refreshDraftVisibility(single, multi, new Set([single[0].groupKey])),
    new Set([multi[0].groupKey]),
  );
  const replacement = {
    ...rows[0],
    identityKey: "url:https://example.com/new",
    streamUrl: "https://example.com/new",
  };
  const returning = sourceDraftChannels(
    "A",
    [replacement],
    new Set([multi[0].groupKey]),
  );
  assert.equal(returning[0].groupKey, multi[0].groupKey);
  assert.deepEqual(
    refreshDraftVisibility(multi, returning, new Set([multi[0].groupKey])),
    new Set([multi[0].groupKey]),
  );
});

test("M3U 和 TXT 的紧凑更新时间不会占用下一频道的地址", async () => {
  const url = "https://example.com/live";
  for (const text of [
    `#EXTM3U\n#EXTINF:-1 group-title="更新时间",20261123 08:30\n${url}\n#EXTINF:-1 group-title="新闻",真实频道\n${url}`,
    `更新时间,#genre#\n20261123 08:30,${url}\n新闻,#genre#\n真实频道,${url}`,
  ]) {
    const preview = await parseM3U(text);
    assert.equal(preview.stats.total, 1);
    assert.equal(preview.stats.duplicates, 0);
    assert.deepEqual(
      preview.channels.map((row) => row.name),
      ["真实频道"],
    );
  }
});

test("M3U 一行的多个线路逐条验证，保留签名、媒体片段和有效备用地址", async () => {
  const signed = "https://first.example.org/a?$token=v$1&sig=ab";
  const second = "https://second.example.org/b";
  const lines = [
    signed + "#" + second + "#,rtmp://old.example.org/s",
    second + "#",
    second + "#t=2",
  ];
  const preview = await parseM3U(
    "#EXTM3U\n" + lines.map((line) => "#EXTINF:-1,节目\n" + line).join("\n"),
  );
  assert.deepEqual(
    preview.channels.map((row) => row.streamUrl),
    [signed, second, second + "#t=2"],
  );
  assert.equal(preview.stats.duplicates, 1);
  assert.equal(preview.issueCounts.unsupported_protocol, 1);
});

test("TXT 和 M3U 均容忍绝对地址前多出的逗号，并保留地址中的逗号", async () => {
  const target = "https://media.example.org/show,1?ids=a,b";
  for (const text of [
    "#EXTM3U\n#EXTINF:-1,节目\n," + target,
    "节目,, " + target,
  ]) {
    for (const options of [
      {},
      { baseUrl: "https://lists.example.org/live.txt" },
    ]) {
      const preview = await parseM3U(text, options);
      assert.equal(preview.channels[0].streamUrl, target);
    }
  }
  const relative = await parseM3U("#EXTM3U\n#EXTINF:-1,节目\n,part.m3u8", {
    baseUrl: "https://lists.example.org/list.m3u",
  });
  assert.equal(
    relative.channels[0].streamUrl,
    "https://lists.example.org/,part.m3u8",
  );
});

test("非规范 tvg-id 的多线路按同源同分类同名归并，不串并共用脏 ID 的不同频道", async (context) => {
  const { DatabaseSync } = require("node:sqlite");
  const { Repository } = require("../src/data/channelRepository.ts");
  const db = new DatabaseSync(":memory:");
  context.after(() => db.close());
  const sql = {
    execAsync: async (query) => db.exec(query),
    runAsync: async (query, args = []) => db.prepare(query).run(...args),
    getFirstAsync: async (query, args = []) =>
      db.prepare(query).get(...args) ?? null,
    getAllAsync: async (query, args = []) => db.prepare(query).all(...args),
    async withExclusiveTransactionAsync(operation) {
      db.exec("BEGIN IMMEDIATE");
      try {
        await operation(sql);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  let seq = 0;
  const repo = new Repository(sql, {
    makeId: () => String(++seq),
    now: () => ++seq,
  });
  await repo.initialize();

  const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="CCTV-1" group-title="央视频道" tvg-country="CN",CCTV1
https://example.com/cctv1-a.m3u8
#EXTINF:-1 tvg-id="CCTV-1" group-title="央视频道" tvg-country="CN",CCTV1
https://example.com/cctv1-b.m3u8
#EXTINF:-1 tvg-id="1" group-title="电影剧场",浙江钱江
https://example.com/zjqj-a.m3u8
#EXTINF:-1 tvg-id="1" group-title="电影剧场",浙江钱江
https://example.com/zjqj-b.m3u8
#EXTINF:-1 tvg-id="1" group-title="电影剧场",电影_丧尸片
https://example.com/zombie-a.m3u8
#EXTINF:-1 tvg-id="1" group-title="电影剧场",电影_刘德华
https://example.com/ldh-a.m3u8
#EXTINF:-1 tvg-id="Local@East" group-title="地方",地方台
https://example.com/east.m3u8
#EXTINF:-1 tvg-id="Local@West" group-title="地方",地方台
https://example.com/west.m3u8`;

  const preview = await parseM3U(m3u);
  const draft = sourceDraftChannels("src-1", preview.channels);
  assert.equal(draft.length, 6);

  const source = await repo.importSource({
    name: "聚合 M3U",
    kind: "file",
    location: "playlist.m3u",
    preview,
    content: m3u,
  });
  assert.equal(source.channelCount, 6);
  assert.equal(source.addressCount, 8);

  const channels = await repo.listChannels({ sourceId: source.id });
  assert.equal(channels.length, 6);
  const cctv1 = channels.find((row) => row.name === "CCTV1");
  const zjqj = channels.find((row) => row.name === "浙江钱江");
  const zombie = channels.find((row) => row.name === "电影_丧尸片");
  assert.equal((await repo.listChannelSources(cctv1.groupKey)).length, 2);
  assert.equal((await repo.listChannelSources(zjqj.groupKey)).length, 2);
  assert.equal((await repo.listChannelSources(zombie.groupKey)).length, 1);
  assert.notEqual(zjqj.groupKey, zombie.groupKey);

  // 收藏与备份恢复后，刷新为单条非规范 tvg-id 线路仍保持原归并身份，再扩回多线路也不丢状态
  await repo.toggleFavorite(cctv1.id);
  await repo.recordRecent(cctv1.id);
  const exported = await repo.exportBackup();
  await repo.clearAll();
  await repo.restoreBackup(exported);
  assert.equal((await repo.listFavorites()).length, 1);
  await repo.recordRecent((await repo.listFavorites())[0].id);

  const singleM3u = `#EXTM3U
#EXTINF:-1 tvg-id="CCTV-1" group-title="央视频道" tvg-country="CN",CCTV1
https://example.com/cctv1-new.m3u8`;
  const currentSource = await repo.getSource(source.id);
  const afterSingle = await repo.refreshSource(
    source.id,
    currentSource.revision,
    await parseM3U(singleM3u),
    { content: singleM3u },
  );
  assert.equal((await repo.listFavorites())[0].groupKey, cctv1.groupKey);
  assert.equal((await repo.listRecent())[0].groupKey, cctv1.groupKey);
  const reExported = await repo.exportBackup();
  await repo.restoreBackup(reExported);
  assert.equal((await repo.listFavorites())[0].groupKey, cctv1.groupKey);

  // 模拟从单线路非规范 tvg-id 首次扩容为多线路，继承收藏、最近观看和隐藏状态
  const singleInitM3u = `#EXTM3U
#EXTINF:-1 tvg-id="CCTV-3" group-title="央视频道" tvg-country="CN",CCTV3
https://example.com/cctv3-1.m3u8
#EXTINF:-1 tvg-id="CCTV-5" group-title="央视频道",CCTV5
https://example.com/cctv5-1.m3u8`;
  const s2 = await repo.importSource({
    name: "扩容测试",
    kind: "file",
    location: "expand.m3u",
    preview: await parseM3U(singleInitM3u),
    content: singleInitM3u,
  });
  const [c3, c5] = await repo.listChannels({ sourceId: s2.id });
  await repo.toggleFavorite(c3.id);
  await repo.recordRecent(c3.id);
  const s2Edited = await repo.saveSourceEdit(s2.id, {
    name: s2.name,
    expectedRevision: s2.revision,
    hiddenGroupKeys: [c5.groupKey],
  });
  const expandedM3u = `#EXTM3U
#EXTINF:-1 tvg-id="CCTV-3" group-title="央视频道" tvg-country="CN",CCTV3
https://example.com/cctv3-1.m3u8
#EXTINF:-1 tvg-id="CCTV-3" group-title="央视频道" tvg-country="CN",CCTV3
https://example.com/cctv3-2.m3u8
#EXTINF:-1 tvg-id="CCTV-5" group-title="央视频道",CCTV5
https://example.com/cctv5-1.m3u8
#EXTINF:-1 tvg-id="CCTV-5" group-title="央视频道",CCTV5
https://example.com/cctv5-2.m3u8`;
  await repo.refreshSource(
    s2.id,
    s2Edited.revision,
    await parseM3U(expandedM3u),
    { content: expandedM3u },
  );
  const visibleS2 = await repo.listChannels({ sourceId: s2.id });
  assert.deepEqual(
    visibleS2.map((row) => row.name),
    ["CCTV3"],
  );
  assert.equal(visibleS2[0].favorite, true);
  assert.equal(
    (await repo.listChannelSources(visibleS2[0].groupKey)).length,
    2,
  );

  // 验证 v16 旧库中散落的带非规范 tvg-id 的 url:* 行在升级到 v17 后自动合并
  db.prepare(
    "UPDATE channels SET groupKey = identityKey WHERE sourceId = ?",
  ).run(afterSingle.id);
  await repo.refreshSource(
    afterSingle.id,
    afterSingle.revision,
    await parseM3U(m3u),
    { content: m3u },
  );
  db.prepare(
    "UPDATE channels SET groupKey = identityKey WHERE sourceId = ? AND name = 'CCTV1'",
  ).run(afterSingle.id);
  db.exec("PRAGMA user_version = 16");
  await repo.initialize();
  const migratedCctv1 = (
    await repo.listChannels({ sourceId: afterSingle.id })
  ).filter((row) => row.name === "CCTV1");
  assert.equal(migratedCctv1.length, 1);
  assert.equal(
    (await repo.listChannelSources(migratedCctv1[0].groupKey)).length,
    2,
  );
});
