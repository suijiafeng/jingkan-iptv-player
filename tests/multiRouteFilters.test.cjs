const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const { createTvRepository } = require("../src/features/tv/tvRepository.ts");
const {
  reconcilePlaybackQueue,
  readPlaybackSelection,
} = require("../src/features/home/playbackQueue.ts");

async function fixture(context) {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  const sql = {
    async execAsync(text) {
      database.exec(text);
    },
    async runAsync(text, params = []) {
      return database.prepare(text).run(...params);
    },
    async getFirstAsync(text, params = []) {
      return database.prepare(text).get(...params) ?? null;
    },
    async getAllAsync(text, params = []) {
      return database.prepare(text).all(...params);
    },
    async withExclusiveTransactionAsync(task) {
      database.exec("BEGIN IMMEDIATE");
      try {
        await task(sql);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  let sequence = 0;
  const raw = new Repository(sql, {
    makeId: () => String(++sequence),
    now: () => ++sequence,
  });
  await raw.initialize();
  const primary = await raw.importSource({
    name: "主来源",
    kind: "url",
    location: "https://example.com/primary.m3u",
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="ExampleNews.cn@SD" tvg-country="cn" tvg-language="zho" group-title="News;General",综合主线
https://example.com/main.m3u8
#EXTINF:-1 tvg-id="ExampleSports.cn" tvg-country="cn" tvg-language="zho" group-title="Sports",体育
https://example.com/sports.m3u8`),
  });
  const backup = await raw.importSource({
    name: "备用来源",
    kind: "url",
    location: "https://example.com/backup.m3u",
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="ExampleNews.cn@HD" tvg-country="hk" tvg-language="yue" group-title="Movies",粤语备用专名
https://example.com/backup.m3u8`),
  });
  return { raw, tv: createTvRepository(raw), primary, backup };
}

test("旧地区偏好和界面语言不会限制手机端的频道搜索", async (context) => {
  const { raw } = await fixture(context);
  const core = require("../src/i18n/core.ts");
  const original = core.getLanguageSnapshot().preference;
  context.after(() => core.setLanguagePreference(original));
  await raw.setSetting("countryPreference", { mode: "manual", countryCode: "CN" });
  for (const locale of ["zh-Hans", "en"]) {
    core.setLanguagePreference(locale);
    const matches = await raw.listChannels({ mode: "all", search: "备用专名" });
    assert.deepEqual(matches.map((row) => row.name), ["粤语备用专名"]);
  }
});

for (const platform of ["raw", "tv"]) {
  test(`${platform}: 多线路先筛选再合并，备用元数据可搜索且不跨线路拼接条件`, async (context) => {
    const fixtureData = await fixture(context);
    const repo = fixtureData[platform];
    assert.equal(await repo.countChannels(), 2);
    const main = (await repo.listChannels({ search: "综合主线" }))[0];
    const alternate = (await repo.listChannels({ search: "备用专名" }))[0];
    assert.equal(main.groupKey, alternate.groupKey);
    assert.notEqual(main.id, alternate.id);
    for (const query of [
      { groupName: "电影" },
      { language: "yue" },
      { country: "HK" },
      { sourceId: fixtureData.backup.id },
      { groupName: "电影", language: "yue", country: "HK", search: "专名" },
    ]) {
      const rows = await repo.listChannels(query);
      assert.equal(rows.length, 1, JSON.stringify(query));
      assert.equal(rows[0].id, alternate.id);
      assert.equal(await repo.countChannels(query), 1);
    }
    assert.equal(
      await repo.countChannels({ groupName: "电影", language: "zh" }),
      0,
    );
    assert.equal(
      await repo.countChannels({ groupName: "新闻", country: "HK" }),
      0,
    );
    assert.equal(await repo.countChannels({ groupName: "Movie" }), 0);
    const catalog = await repo.listChannelCatalogMetadata();
    assert.equal(
      catalog.filter((row) => row.groupKey === main.groupKey).length,
      2,
    );
    assert.equal((await repo.listChannelSources(main.groupKey)).length, 2);
  });

  test(`${platform}: 收藏、最近观看、分页和计数都按逻辑频道一致处理`, async (context) => {
    const { [platform]: repo } = await fixture(context);
    const alternate = (await repo.listChannels({ search: "备用专名" }))[0];
    await repo.toggleFavorite(alternate.id);
    await repo.recordRecent(alternate.id);
    for (const mode of ["favorites", "recent"]) {
      assert.equal(await repo.countChannels({ mode }), 1);
      assert.equal((await repo.listChannels({ mode })).length, 1);
      const rows = await repo.listChannels({ mode, groupName: "新闻" });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].name, "综合主线");
    }
    const first = await repo.listChannels({ limit: 1, offset: 0 });
    const second = await repo.listChannels({ limit: 1, offset: 1 });
    assert.equal(
      new Set([...first, ...second].map((row) => row.groupKey)).size,
      2,
    );
    assert.equal((await repo.listChannels({ limit: 1, offset: 2 })).length, 0);
    assert.equal(await repo.countChannels({ limit: 1, offset: 1 }), 2);
  });
}

test("来源选择变更后，旧播放队列剔除隐藏频道并保留可用备用和原顺序", () => {
  const old = [
    { id: "first-old", groupKey: "first", active: true },
    { id: "hidden", groupKey: "hidden", active: true },
    { id: "last", groupKey: "last", active: true },
  ];
  const result = reconcilePlaybackQueue(old, [
    { id: "last", groupKey: "last", active: true },
    { id: "first-backup", groupKey: "first", active: true },
    { id: "hidden", groupKey: "hidden", active: false },
    { id: "new", groupKey: "new", active: true },
  ]);
  assert.deepEqual(
    result.map((row) => row.id),
    ["first-backup", "last"],
  );
  assert.deepEqual(reconcilePlaybackQueue(old, []), []);
});

test("点播读到旧代表行后被隐藏，重新读取只能播放可见备用；全部隐藏则停止", async (context) => {
  const { raw, primary, backup } = await fixture(context);
  const queue = await raw.listChannels();
  const target = queue.find((row) => row.name === "综合主线");
  let version = 0;
  let changed = false;
  const repository = {
    getChannel: async (id) => {
      const old = await raw.getChannel(id);
      if (!changed) {
        changed = true;
        await raw.saveSourceEdit(primary.id, {
          name: primary.name,
          expectedRevision: primary.revision,
          hiddenGroupKeys: [target.groupKey],
        });
        version++;
      }
      return old;
    },
    listChannelSources: (key) => raw.listChannelSources(key),
    listChannels: () => raw.listChannels(),
  };
  const result = await readPlaybackSelection(
    repository,
    target,
    queue,
    0,
    () => version,
    () => true,
  );
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].sourceId, backup.id);
  assert.ok(result.queue.every((row) => row.id !== target.id));
  await raw.saveSourceEdit(backup.id, {
    name: backup.name,
    expectedRevision: backup.revision,
    hiddenGroupKeys: [target.groupKey],
  });
  version++;
  const hidden = await readPlaybackSelection(
    raw,
    target,
    queue,
    0,
    () => version,
    () => true,
  );
  assert.equal(hidden.sources.length, 0);
  assert.ok(hidden.queue.every((row) => row.groupKey !== target.groupKey));
});

test("较新的点播请求出现时不应用旧读取，数据库错误交由界面提示", async (context) => {
  const { raw } = await fixture(context);
  const queue = await raw.listChannels();
  const target = queue[0];
  let wanted = true;
  const stale = await readPlaybackSelection(
    {
      getChannel: async (id) => {
        wanted = false;
        return raw.getChannel(id);
      },
      listChannelSources: () => {
        throw Error("must not read stale routes");
      },
      listChannels: () => {
        throw Error("must not read stale queue");
      },
    },
    target,
    queue,
    0,
    () => 0,
    () => wanted,
  );
  assert.equal(stale, null);
  await assert.rejects(
    readPlaybackSelection(
      {
        getChannel: () => Promise.reject(Error("database unavailable")),
      },
      target,
      queue,
      0,
      () => 0,
      () => true,
    ),
    /database unavailable/,
  );
});

test("a filtered channel remains available to switch to when an alternate outside the filter is unconfirmed", async (context) => {
  const { raw, primary } = await fixture(context);
  const {
    isChannelUnavailable,
  } = require("../src/domain/channelAvailability.ts");
  const [main] = await raw.listChannels({ search: "综合主线" });
  const [backup] = await raw.listChannels({ search: "粤语备用专名" });
  await raw.saveCheckResults([
    {
      channelId: main.id,
      streamUrl: main.streamUrl,
      ok: false,
      failureKind: "definite",
    },
  ]);
  const query = { sourceId: primary.id, search: "综合主线" };
  const [stillSelectable] = await raw.listChannels(query);
  assert.equal(stillSelectable.checkFailureKind, "definite");
  assert.equal(stillSelectable.groupUnavailable, null);
  assert.equal(
    isChannelUnavailable(stillSelectable, stillSelectable.checkedAt),
    false,
  );
  await raw.saveCheckResults([
    {
      channelId: backup.id,
      streamUrl: backup.streamUrl,
      ok: false,
      failureKind: "definite",
    },
  ]);
  const [failed] = await raw.listChannels(query);
  assert.equal(
    isChannelUnavailable(failed, failed.groupUnavailable.observedAt),
    true,
  );
  assert.equal(
    isChannelUnavailable(failed, failed.groupUnavailable.expiresAt),
    false,
  );
});
