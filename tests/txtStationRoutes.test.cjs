const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { test } = require("node:test");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const {
  readPlaybackSelection,
} = require("../src/features/home/playbackQueue.ts");
const { advanceRound } = require("../src/features/player/sourceFailover.ts");

async function fixture(context) {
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
  const repo = new Repository(sql, { makeId: () => String(++id) });
  await repo.initialize();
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
