const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { createTvRepository } = require("../src/features/tv/tvRepository.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const {
  readPlaybackSelection,
} = require("../src/features/home/playbackQueue.ts");
const { advanceRound } = require("../src/features/player/sourceFailover.ts");
const {
  STREAM_RESPONSE_TTL_MS,
} = require("../src/domain/channelAvailability.ts");

async function emptyRepository(context, now) {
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
  let id = 0;
  const repo = new Repository(sql, { makeId: () => String(++id), now });
  await repo.initialize();
  return repo;
}

async function fixture(context, now) {
  const repo = await emptyRepository(context, now);
  const importFile = async (name, content) => {
    const preview = await parseM3U(content);
    const source = await repo.importSource({
      name,
      kind: "file",
      location: name + ".txt",
      preview,
      content,
    });
    return { source, preview };
  };
  const { source: main, preview } = await importFile(
    "主来源",
    `央视频道,#genre#
CCTV1,https://example.com/one
CCTV1,https://example.com/two#https://example.com/three
CCTV1,https://example.com/one
体育,#genre#
CCTV5,https://example.com/sports
CCTV5+,https://example.com/sports-plus
地方,#genre#
CCTV1,https://example.com/regional`,
  );
  const { source: backup } = await importFile(
    "备用来源",
    `央视频道,#genre#
CCTV1,https://example.com/four`,
  );
  return { repo, main, backup, preview };
}

test("手机和电视优先加载已验证的线路，且不受清除观看记录影响", async (context) => {
  const { repo, main } = await fixture(context);
  const [station] = await repo.listChannels({
    sourceId: main.id,
    groupName: "央视频道",
  });
  const tv = createTvRepository(repo);
  const [tvStation] = await tv.listChannels({
    sourceId: main.id,
    groupName: "央视频道",
  });
  const [original, preferred] = await repo.listChannelSources(station.groupKey);
  await tv.listChannelSources(tvStation.groupKey);
  assert.equal(
    await tv.rememberPlayableStream(preferred.id, preferred.streamUrl),
    true,
  );
  await repo.clearRecent();
  assert.equal(
    (await repo.listChannelSources(station.groupKey))[0].id,
    preferred.id,
  );
  assert.equal(
    (await tv.listChannelSources(tvStation.groupKey))[0].id,
    preferred.id,
  );
  assert.equal(
    await repo.rememberPlayableStream(original.id, preferred.streamUrl),
    false,
  );
  await repo.setSourceEnabled(main.id, false);
  assert.equal(
    await repo.rememberPlayableStream(preferred.id, preferred.streamUrl),
    false,
  );
});

test("检测后按最快线路起播和切线，过期后回到已验证线路", async (context) => {
  let now = Date.now();
  context.mock.method(Date, "now", () => now);
  const { repo, main } = await fixture(context, () => now);
  const [station] = await repo.listChannels({
    sourceId: main.id,
    groupName: "央视频道",
  });
  const [slow, medium, fast] = await repo.listChannelSources(station.groupKey);
  const read = () =>
    readPlaybackSelection(
      repo,
      station,
      [station],
      0,
      () => 0,
      () => true,
    );
  await repo.rememberPlayableStream(slow.id, slow.streamUrl);
  await repo.saveCheckResults(
    [slow, medium, fast].map((row, index) => ({
      channelId: row.id,
      streamUrl: row.streamUrl,
      observedAt: now,
      responseMs: [350, 180, 45][index],
      ok: true,
    })),
  );
  assert.deepEqual(
    (await read()).sources.map((row) => row.id),
    [fast.id, medium.id, slow.id],
  );
  assert.equal(
    advanceRound(null, fast, (await read()).sources, "network").next.id,
    medium.id,
  );
  await repo.rememberPlayableStream(fast.id, fast.streamUrl, false);
  assert.equal((await read()).sources[0].id, medium.id);
  now += STREAM_RESPONSE_TTL_MS;
  assert.equal((await read()).sources[0].id, slow.id);
});

test("分类后台测速优先保证多线路比速，且有效期内切换分类不重复触发", () => {
  const {
    isFilterRecentlyCompleted,
    prioritizeAutoCheckCandidates,
    recordCompletedFilter,
  } = require("../src/features/channel/autoCheckPlan.ts");
  const candidates = prioritizeAutoCheckCandidates([
    [{ id: "s1" }],
    [{ id: "m1" }, { id: "m2" }, { id: "m3" }],
    [{ id: "s2" }],
  ]);
  assert.deepEqual(
    candidates.map((item) => item.id),
    ["m1", "m2", "s1", "s2", "m3"],
  );
  const cache = new Map();
  recordCompletedFilter(cache, "cctv", 1000);
  recordCompletedFilter(cache, "satellite", 2000);
  assert.equal(isFilterRecentlyCompleted(cache, "cctv", 3000), true);
  assert.equal(
    isFilterRecentlyCompleted(cache, "cctv", 1000 + STREAM_RESPONSE_TTL_MS),
    false,
  );
});

test("批量读取多频道线路与逐台读取结果完全一致", async (context) => {
  const { repo } = await fixture(context);
  const channels = await repo.listChannels();
  const keys = channels.map((row) => row.groupKey);
  const batched = await repo.listChannelSourcesBatch(keys);
  for (const key of keys) {
    const single = await repo.listChannelSources(key);
    assert.deepEqual(
      (batched.get(key) ?? []).map((row) => row.id),
      single.map((row) => row.id),
    );
  }
});

test("TXT 重复行与行内备用地址在频道页合并，分类、来源和搜索仍按线路筛选", async (context) => {
  const { repo, main, backup, preview } = await fixture(context);
  assert.equal(preview.stats.duplicates, 1);
  assert.equal(main.channelCount, 4);
  assert.equal(main.addressCount, 6);
  const channels = await repo.listChannels();
  assert.deepEqual(channels.map((row) => row.name).sort(), [
    "CCTV1",
    "CCTV1",
    "CCTV1",
    "CCTV5",
    "CCTV5+",
  ]);
  const [mainStation] = await repo.listChannels({
    groupName: "央视频道",
    sourceId: main.id,
  });
  const [backupStation] = await repo.listChannels({
    groupName: "央视频道",
    sourceId: backup.id,
  });
  assert.notEqual(backupStation.groupKey, mainStation.groupKey);
  const [regional] = await repo.listChannels({
    groupName: "地方",
    sourceId: main.id,
  });
  assert.notEqual(regional.groupKey, mainStation.groupKey);
  assert.equal(backupStation.sourceId, backup.id);
  assert.equal(
    await repo.countChannels({ groupName: "综合", sourceId: main.id }),
    0,
  );
  const [sportsPlus] = await repo.listChannels({ search: "5+" });
  assert.equal(sportsPlus.name, "CCTV5+");
  assert.notEqual(
    sportsPlus.groupKey,
    channels.find((row) => row.name === "CCTV5").groupKey,
  );
  assert.equal((await repo.listChannelSources(sportsPlus.groupKey)).length, 1);

  const selection = await readPlaybackSelection(
    repo,
    mainStation,
    channels,
    0,
    () => 0,
    () => true,
  );
  assert.deepEqual(
    selection.queue.map((row) => row.groupKey),
    channels.map((row) => row.groupKey),
  );
  assert.equal(selection.sources.length, 3);
  assert.equal(
    new Set(selection.sources.map((source) => source.streamUrl)).size,
    3,
  );
  const { next } = advanceRound(
    null,
    mainStation,
    selection.sources,
    "network",
  );
  assert.ok(next && next.streamUrl !== mainStation.streamUrl);
  assert.equal(next.groupKey, mainStation.groupKey);

  await repo.toggleFavorite(mainStation.id);
  await repo.saveCheckResults([
    {
      channelId: mainStation.id,
      streamUrl: mainStation.streamUrl,
      ok: false,
      failureKind: "definite",
    },
  ]);
  const favorites = await repo.listFavorites();
  assert.equal(favorites.length, 1);
  assert.equal(favorites[0].groupKey, mainStation.groupKey);
  assert.notEqual(favorites[0].streamUrl, mainStation.streamUrl);
  assert.ok(!favorites[0].groupUnavailable);
});

test("TXT 收藏、隐藏和来源开关都作用于整组线路", async (context) => {
  const { repo, main } = await fixture(context);
  const [station] = await repo.listChannels({
    sourceId: main.id,
    groupName: "央视频道",
  });
  const routes = await repo.listChannelSources(station.groupKey);
  await repo.toggleFavorite(routes[1].id);
  const editVisibility = async (hiddenGroupKeys) => {
    const source = await repo.getSource(main.id);
    await repo.saveSourceEdit(source.id, {
      name: source.name,
      expectedRevision: source.revision,
      hiddenGroupKeys,
    });
  };
  await editVisibility([station.groupKey]);
  assert.deepEqual(await repo.listFavorites(), []);
  assert.deepEqual(await repo.listChannelSources(station.groupKey), []);
  assert.equal(await repo.countChannels({ search: "CCTV1" }), 2);
  await repo.setSourceEnabled(main.id, false);
  assert.deepEqual(await repo.listFavoritesFromDisabledSources(), []);

  await editVisibility([]);
  const recoverable = await repo.listFavoritesFromDisabledSources();
  assert.equal(recoverable.length, 1);
  assert.equal(recoverable[0].groupKey, station.groupKey);
  await repo.setSourceEnabled(recoverable[0].sourceId, true);
  assert.deepEqual(
    (await repo.listFavorites()).map((row) => row.groupKey),
    [station.groupKey],
  );
  assert.equal((await repo.listChannelSources(station.groupKey)).length, 3);
  assert.deepEqual(await repo.listFavoritesFromDisabledSources(), []);
});

const twinTxt =
  "央视频道,#genre#\n示例台,https://media.example.org/a\n示例台,https://media.example.org/b\n生活台,https://media.example.org/c";
const twinM3u =
  '#EXTM3U\n#EXTINF:-1 group-title="央视频道",生活台\nhttps://media.example.org/c\n#EXTINF:-1 group-title="央视频道",示例台\nhttps://media.example.org/b\n#EXTINF:-1 group-title="央视频道",示例台\nhttps://media.example.org/a';
function importTwin(repo, extension, contents) {
  return parseM3U(contents).then((preview) =>
    repo.importSource({
      name: extension,
      kind: "url",
      location: "https://list.example.org/live." + extension,
      preview,
    }),
  );
}

test("两种格式的镜像按频道分页，停用和删除最初收藏的来源后仍可观看", async (context) => {
  const repo = await emptyRepository(context);
  const txt = await importTwin(repo, "txt", twinTxt);
  const [first] = await repo.listChannels({ search: "示例台" });
  await repo.toggleFavorite(first.id);
  await repo.recordRecent(first.id);
  const m3u = await importTwin(repo, "m3u", twinM3u);
  assert.equal((await repo.listSources()).length, 2);
  assert.equal(await repo.countChannels(), 2);
  assert.equal((await repo.listChannels({ limit: 1, offset: 1 })).length, 1);
  assert.equal((await repo.listChannels({ limit: 1, offset: 2 })).length, 0);
  for (const source of [txt, m3u]) {
    const rows = await repo.listChannels({
      sourceId: source.id,
      groupName: "央视频道",
      search: "示例",
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].sourceId, source.id);
    assert.equal(
      (await repo.listChannelSources(rows[0].groupKey, rows[0].id)).length,
      2,
    );
  }
  await repo.setSourceEnabled(txt.id, false);
  for (const rows of [await repo.listFavorites(), await repo.listRecent()]) {
    assert.equal(rows.length, 1);
    assert.equal(rows[0].sourceId, m3u.id);
  }
  assert.equal((await repo.listFavoritesFromDisabledSources()).length, 0);
  await repo.setSourceEnabled(m3u.id, false);
  assert.equal((await repo.listFavorites()).length, 0);
  assert.equal((await repo.listFavoritesFromDisabledSources()).length, 1);
  await repo.setSourceEnabled(m3u.id, true);
  const [playing] = await repo.listFavorites();
  await repo.deleteSource(txt.id);
  const [favorite] = await repo.listFavorites();
  assert.equal(favorite.sourceId, m3u.id);
  const alternatives = await repo.listChannelSources(playing.groupKey);
  assert.equal(alternatives.length, 2);
  assert.ok(alternatives.every((row) => row.sourceId === m3u.id));
  assert.equal((await repo.listRecent())[0].sourceId, m3u.id);
  assert.equal(await repo.toggleFavorite(favorite.id), false);
  assert.equal((await repo.listFavorites()).length, 0);
});

test("镜像频道独立勾选，备份恢复后可从另一个来源取消收藏", async (context) => {
  const repo = await emptyRepository(context);
  const txt = await importTwin(repo, "txt", twinTxt);
  const m3u = await importTwin(repo, "m3u", twinM3u);
  const [txtStation] = await repo.listChannels({
    sourceId: txt.id,
    search: "示例",
  });
  await repo.toggleFavorite(txtStation.id);
  const snapshot = await repo.getSourceDraftSnapshot(txt.id);
  const rawKey = snapshot.channels.find(
    (row) => row.name === "示例台",
  ).groupKey;
  await repo.saveSourceEdit(txt.id, {
    name: txt.name,
    expectedRevision: txt.revision,
    hiddenGroupKeys: [rawKey],
  });
  const backup = await repo.exportBackup();
  await repo.clearAll();
  await repo.restoreBackup(backup);
  assert.deepEqual(await repo.getSourceHiddenGroupKeys(txt.id), [rawKey]);
  assert.equal(
    await repo.countChannels({ sourceId: txt.id, search: "示例" }),
    0,
  );
  assert.equal(
    await repo.countChannels({ sourceId: m3u.id, search: "示例" }),
    1,
  );
  const [remaining] = await repo.listFavorites();
  assert.equal(remaining.sourceId, m3u.id);
  assert.equal(await repo.toggleFavorite(remaining.id), false);
  assert.equal((await repo.listFavorites()).length, 0);
});

test("镜像的一份节目单仅共享部分地址时解组，恢复完整线路后再次合并", async (context) => {
  const repo = await emptyRepository(context);
  await importTwin(repo, "txt", twinTxt);
  let m3u = await importTwin(repo, "m3u", twinM3u);
  const count = () => repo.countChannels({ search: "示例台" });
  assert.equal(await count(), 1);
  const changed = twinM3u.replace(
    "https://media.example.org/b",
    "https://media.example.org/other?token=1",
  );
  m3u = await repo.refreshSource(m3u.id, m3u.revision, await parseM3U(changed));
  assert.equal(await count(), 2);
  await repo.refreshSource(m3u.id, m3u.revision, await parseM3U(twinM3u));
  assert.equal(await count(), 1);
});
