const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const {
  createTvRepository,
  getTvSourceRepository,
  loadTvResumeChannel,
  rawTvGroupKey,
  TV_CCTV_STATE_KEY,
} = require("../src/features/tv/tvRepository.ts");
const { tvCctvAlias } = require("../src/features/tv/tvChannelAliases.ts");
const { searchTvChannels } = require("../src/features/tv/tvSearch.ts");
const { TvAvailability } = require("../src/features/tv/tvAvailability.ts");

async function importNamed(
  repository,
  tag,
  { name = "城市新闻", id = tag, country = "", language = "" } = {},
) {
  const source = await repository.importSource({
    name: tag,
    kind: "url",
    location: `https://example.com/${tag}.m3u`,
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="${id}" tvg-country="${country}" tvg-language="${language}",${name}
https://example.com/${tag}.m3u8`),
  });
  return {
    source,
    row: (await repository.listChannels({ sourceId: source.id }))[0],
  };
}

async function fixture(context, now) {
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
    now: now ?? (() => ++sequence),
  });
  await raw.initialize();
  const standard = await raw.importSource({
    name: "标准来源",
    kind: "url",
    location: "https://example.com/standard.m3u",
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="CCTV1.cn@SD" tvg-country="cn" tvg-language="zho" group-title="News",CCTV-1 (720p)
https://example.com/standard-sd.m3u8
#EXTINF:-1 tvg-id="CCTV1.cn@HD" tvg-country="cn" tvg-language="zho",CCTV-1 HD (1080p)
https://example.com/standard-hd.m3u8`),
  });
  const custom = await raw.importSource({
    name: "已核实别名来源",
    kind: "url",
    location: "https://example.com/custom.m3u",
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="CCTV1" group-title="General",CCTV-1 综合
https://example.com/custom.m3u8`),
  });
  const standardRow = (await raw.listChannels({ sourceId: standard.id }))[0];
  const customRow = (await raw.listChannels({ sourceId: custom.id }))[0];
  return {
    raw,
    database,
    standard,
    custom,
    standardRow,
    customRow,
    tv: createTvRepository(raw),
  };
}

test("TV别名合并列表和全部路线，原数据库身份与手机列表不变", async (context) => {
  const { raw, tv, standardRow, customRow } = await fixture(context);
  assert.equal((await raw.listChannels()).length, 2);
  const visible = await tv.listChannels();
  assert.equal(visible.length, 1);
  assert.equal(visible[0].groupKey, "tv:cctv:1");
  assert.equal(await tv.countChannels(), 1);
  const variants = await tv.listChannels({ includeVariants: true });
  assert.equal(variants.length, 3);
  const routes = await tv.listChannelSources(visible[0].groupKey);
  assert.equal(routes.length, 3);
  assert.equal(new Set(routes.map((row) => row.streamUrl)).size, 3);
  assert.ok(routes.every((row) => row.groupKey === visible[0].groupKey));
  assert.equal((await tv.listChannelSources(customRow.groupKey)).length, 3);
  assert.equal(
    rawTvGroupKey(await tv.getChannel(customRow.id)),
    customRow.groupKey,
  );
  assert.equal(
    (await raw.getChannel(standardRow.id)).groupKey,
    standardRow.groupKey,
  );
  assert.equal(
    (await raw.getChannel(customRow.id)).groupKey,
    customRow.groupKey,
  );
  assert.equal((await raw.listChannels()).length, 2);
  assert.ok(
    (await tv.listChannelCatalogMetadata()).every(
      (row) => row.groupKey === "tv:cctv:1",
    ),
  );
  assert.equal(searchTvChannels(variants, "综合").length, 1);
  assert.equal(searchTvChannels(variants, "CCTV1").length, 1);
});

test("启动时按真实线路 ID 恢复，无需扫描频道库且会跳过停用来源", async (context) => {
  const { raw, tv, custom, customRow, database } = await fixture(context);
  const list = raw.listChannels.bind(raw);
  let reads = 0;
  raw.listChannels = (query) => {
    reads++;
    return list(query);
  };
  const saved = { id: customRow.id, groupKey: rawTvGroupKey(customRow) };
  database.prepare(
    "INSERT INTO mirror_groups(sourceId, rawKey, viewKey) VALUES (?, ?, ?)",
  ).run(custom.id, saved.groupKey, "combined");
  assert.equal((await raw.getChannel(customRow.id)).groupKey, "combined");
  assert.equal((await loadTvResumeChannel(tv, saved))?.id, customRow.id);
  assert.equal(reads, 0);
  assert.equal(await loadTvResumeChannel(tv, { ...saved, groupKey: "stale" }), undefined);

  await tv.setSourceEnabled(custom.id, false);
  const readsAfterDisable = reads;
  assert.equal(await loadTvResumeChannel(tv, saved), undefined);
  assert.equal(reads, readsAfterDisable);
});

test("电视写入观看记录和线路状态后复用频道索引，并保留最新线路顺序", async (context) => {
  const { raw, tv, custom, customRow, standardRow } = await fixture(context);
  const listChannels = raw.listChannels.bind(raw);
  let directoryReads = 0;
  raw.listChannels = (query) => {
    if (query?.mode !== "recent") directoryReads++;
    return listChannels(query);
  };

  const key = "tv:cctv:1";
  await tv.listChannelSources(key);
  const initialReads = directoryReads;
  assert.ok(initialReads > 0);

  const [, recentRoutes] = await Promise.all([
    tv.recordRecent(customRow.id),
    tv.listChannelSources(key),
  ]);
  assert.equal(recentRoutes[0].id, customRow.id);
  assert.equal((await tv.listRecent())[0].id, customRow.id);
  assert.equal(directoryReads, initialReads);

  await tv.rememberPlayableStream(standardRow.id, standardRow.streamUrl);
  const [preferred] = await tv.listChannelSources(key);
  assert.equal(preferred.id, standardRow.id);
  assert.ok(preferred.lastPlayableAt > 0);
  await tv.rememberPlayableStream(standardRow.id, standardRow.streamUrl, false);
  assert.ok((await tv.getChannel(standardRow.id)).lastPlaybackFailureAt > 0);
  assert.equal(directoryReads, initialReads);

  await tv.setSourceEnabled(custom.id, false);
  const enabledRoutes = await tv.listChannelSources(key);
  assert.ok(enabledRoutes.every((row) => row.sourceId !== custom.id));
  assert.ok(directoryReads > initialReads);
});

test("记录观看时清理掉失效频道会更新电视索引", async (context) => {
  const { tv, database, customRow, standardRow } = await fixture(context);
  database.prepare("UPDATE channels SET active = 0 WHERE id = ?").run(customRow.id);
  assert.equal((await tv.getChannel(customRow.id)).active, false);

  await tv.recordRecent(standardRow.id);

  assert.equal(await tv.getChannel(customRow.id), null);
});

test("已保存检测只有全部线路失败才隐藏，实际起播优先于较早的检测", async (context) => {
  let now = Date.now() - 1000;
  const { raw, tv } = await fixture(context, () => now);
  const routes = await tv.listChannelSources("tv:cctv:1");
  const bad = routes.map(({ id, streamUrl }) => ({
    channelId: id,
    streamUrl,
    ok: false,
    failureKind: "definite",
  }));
  await tv.saveCheckResults(bad.slice(1));
  assert.equal((await tv.listChannels())[0].groupUnavailable, null);
  await tv.saveCheckResults(bad.slice(0, 1));
  assert.ok((await tv.listChannels())[0].groupUnavailable);

  now++;
  await tv.rememberPlayableStream(routes[0].id, routes[0].streamUrl);
  assert.equal((await tv.listChannels())[0].groupUnavailable, null);
  assert.equal(
    (await createTvRepository(raw).listChannels())[0].groupUnavailable,
    null,
  );

  now++;
  await tv.saveCheckResults(bad.slice(0, 1));
  assert.ok((await tv.listChannels())[0].groupUnavailable);
});

test("只有16个已核实服务可聚合，地区、语言、时移和5/5+均不混并", () => {
  const row = {
    tvgId: "CCTV1",
    name: "CCTV-1 综合",
    countries: [],
    languages: [],
  };
  assert.equal(tvCctvAlias(row), "tv:cctv:1");
  assert.equal(
    tvCctvAlias({ ...row, tvgId: "CCTV1.cn@HD", name: "CCTV-1 HD (1080p)" }),
    "tv:cctv:1",
  );
  assert.equal(
    tvCctvAlias({ ...row, tvgId: "CCTV6.cn@SD", name: "CCTV-6 [Geo-blocked]" }),
    "tv:cctv:6",
  );
  assert.equal(
    tvCctvAlias({ ...row, tvgId: "CCTV9.cn@SD", name: "CCTV-9 (576i)" }),
    "tv:cctv:9",
  );
  for (const patch of [
    { tvgId: "CCTV1.cn@East" },
    { tvgId: "CCTV1.cn@English" },
    { name: "CCTV-1 综合亚洲" },
    { name: "CCTV-1+1" },
    { name: "CCTV-1 综合 English" },
    { countries: ["US"] },
    { languages: ["en"] },
    { languages: ["zh", "en"] },
    { languages: ["yue"] },
    { tvgId: "CCTV5", name: "CCTV-5 体育" },
    { tvgId: "CCTV5Plus.cn", name: "CCTV-5 体育" },
    { tvgId: "CCTV4.cn", name: "CCTV-4 中文国际" },
    { tvgId: null },
    { tvgId: "1" },
    { name: "新闻" },
  ])
    assert.equal(
      tvCctvAlias({ ...row, ...patch }),
      null,
      JSON.stringify(patch),
    );
});

test("已实测的CCTV-16奥林匹克与规范HD版合为一台两路，原分组保留", async (context) => {
  const { raw, tv } = await fixture(context);
  await tv.listChannels();
  for (const [id, name, suffix] of [
    ["CCTV16.cn@HD", "CCTV-16 HD (1080p)", "standard"],
    ["CCTV16", "CCTV-16 奥林匹克", "custom"],
  ]) {
    await tv.importSource({
      name,
      kind: "url",
      location: `https://example.com/cctv16-${suffix}.m3u`,
      preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="${id}",${name}
https://example.com/cctv16-${suffix}.m3u8`),
    });
  }
  const originals = await raw.listChannels({ search: "CCTV-16" });
  assert.equal(originals.length, 2);
  assert.equal(new Set(originals.map((row) => row.groupKey)).size, 2);
  const visible = (await tv.listChannels()).filter(
    (row) => row.groupKey === "tv:cctv:16",
  );
  assert.equal(visible.length, 1);
  const routes = await tv.listChannelSources(visible[0].groupKey);
  assert.equal(routes.length, 2);
  assert.equal(new Set(routes.map((row) => row.streamUrl)).size, 2);
  assert.deepEqual(
    new Set(routes.map((row) => row.id)),
    new Set(originals.map((row) => row.id)),
  );
  for (const row of originals) {
    assert.equal((await raw.getChannel(row.id)).groupKey, row.groupKey);
    assert.equal(rawTvGroupKey(await tv.getChannel(row.id)), row.groupKey);
  }
  assert.equal((await raw.listChannels({ search: "CCTV-16" })).length, 2);
  const variants = await tv.listChannels({ includeVariants: true });
  assert.equal(searchTvChannels(variants, "CCTV16").length, 1);
  assert.equal(searchTvChannels(variants, "奥林匹克").length, 1);
});

test("已确认的5plus三种ID合为一台三路，普通5与其他语言地区版保持独立", async (context) => {
  const { raw, tv } = await fixture(context);
  const originals = [];
  for (const [index, [id, name]] of [
    ["CCTV5Plus.cn@SD", "CCTV-5+ (1080p)"],
    ["CCTV5+", "CCTV-5+ 体育赛事"],
    ["CCTV-5+", "CCTV5+"],
    ["CCTV5", "CCTV-5 体育"],
  ].entries()) {
    const source = await tv.importSource({
      name,
      kind: "url",
      location: `https://example.com/sports-${index}.m3u`,
      preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="${id}",${name}
https://example.com/sports-${index}.m3u8`),
    });
    originals.push((await raw.listChannels({ sourceId: source.id }))[0]);
  }
  assert.equal(new Set(originals.map((row) => row.groupKey)).size, 4);
  const visible = (await tv.listChannels()).filter(
    (row) => row.groupKey === "tv:cctv:5plus",
  );
  assert.equal(visible.length, 1);
  const routes = await tv.listChannelSources("tv:cctv:5plus");
  assert.equal(routes.length, 3);
  assert.equal(new Set(routes.map((row) => row.streamUrl)).size, 3);
  assert.deepEqual(
    new Set(routes.map((row) => row.id)),
    new Set(originals.slice(0, 3).map((row) => row.id)),
  );
  const ordinary = originals[3];
  assert.equal((await tv.getChannel(ordinary.id)).groupKey, ordinary.groupKey);
  assert.equal((await tv.listChannelSources(ordinary.groupKey)).length, 1);
  for (const row of originals) {
    assert.equal((await raw.getChannel(row.id)).groupKey, row.groupKey);
    assert.equal(rawTvGroupKey(await tv.getChannel(row.id)), row.groupKey);
  }
  for (const patch of [
    { languages: ["en"] },
    { languages: ["yue"] },
    { countries: ["US"] },
    { tvgId: "CCTV5Plus.cn@Europe" },
    { name: "CCTV-5+ 体育赛事欧洲" },
    { name: "CCTV-5+1" },
    { name: "CCTV-5 体育" },
  ])
    assert.equal(tvCctvAlias({ ...originals[0], ...patch }), null);
});

test("任一原收藏可继承，取消/恢复为持久TV覆盖且不修改原收藏表", async (context) => {
  const { raw, tv, standardRow, customRow } = await fixture(context);
  await raw.toggleFavorite(customRow.id);
  const original = (await raw.listFavorites()).map((row) => row.id);
  assert.equal((await tv.listFavorites()).length, 1);
  assert.equal(await tv.toggleFavorite(standardRow.id), false);
  assert.equal((await tv.listFavorites()).length, 0);
  assert.equal((await createTvRepository(raw).listFavorites()).length, 0);
  assert.deepEqual(
    (await raw.listFavorites()).map((row) => row.id),
    original,
  );
  assert.equal(await tv.toggleFavorite(customRow.id), true);
  assert.ok(
    (
      await createTvRepository(raw).listChannels({ includeVariants: true })
    ).every((row) => row.favorite),
  );
  assert.deepEqual(
    (await raw.listFavorites()).map((row) => row.id),
    original,
  );
});

test("停用和删除原收藏/历史来源后，备用与旧续播身份仍可恢复", async (context) => {
  const { raw, tv, custom, customRow } = await fixture(context);
  await raw.toggleFavorite(customRow.id);
  await raw.recordRecent(customRow.id);
  const before = (await raw.listRecent())[0];
  assert.equal((await tv.listRecent())[0].id, customRow.id);
  await tv.setSourceEnabled(custom.id, false);
  assert.equal((await tv.listChannelSources("tv:cctv:1")).length, 2);
  assert.equal((await tv.listFavorites()).length, 1);
  assert.equal((await tv.listRecent())[0].lastPlayedAt, before.lastPlayedAt);
  const preview = await tv.listChannels({
    sourceId: custom.id,
    includeDisabled: true,
  });
  assert.equal(preview.length, 1);
  assert.equal(preview[0].active, false);
  await tv.deleteSource(custom.id);
  const reopened = createTvRepository(raw);
  assert.equal((await reopened.listFavorites()).length, 1);
  assert.equal(
    (await reopened.listRecent())[0].lastPlayedAt,
    before.lastPlayedAt,
  );
  const restoredRoutes = await reopened.listChannelSources(customRow.groupKey);
  assert.equal(restoredRoutes.length, 2);
  assert.ok(
    restoredRoutes.every((row) => row.active && row.id !== customRow.id),
  );
  await reopened.recordRecent(restoredRoutes[1].id);
  assert.equal((await reopened.listRecent())[0].id, restoredRoutes[1].id);
});

test("源刷新引入不同语言后不沿用旧别名映射或旧线路缓存", async (context) => {
  const { tv, custom, customRow } = await fixture(context);
  assert.equal((await tv.listChannels()).length, 1);
  await tv.refreshSource(
    custom.id,
    custom.revision,
    await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="CCTV1" tvg-language="eng",CCTV-1 综合
https://example.com/foreign.m3u8`),
  );
  assert.equal((await tv.listChannels()).length, 2);
  assert.equal((await tv.listChannelSources("tv:cctv:1")).length, 2);
  const foreign = await tv.listChannelSources(customRow.groupKey);
  assert.equal(foreign.length, 1);
  assert.equal(foreign[0].groupKey, customRow.groupKey);
});

test("原规范ID组内存在不同语言的行时，不将整组牵入TV别名", async (context) => {
  const { tv, standardRow } = await fixture(context);
  await tv.importSource({
    name: "有冲突的源元数据",
    kind: "url",
    location: "https://example.com/conflicting.m3u",
    preview: await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="CCTV1.cn" tvg-language="eng",CCTV-1
https://example.com/conflicting.m3u8`),
  });
  const channels = await tv.listChannels();
  assert.equal(channels.length, 2);
  assert.equal(
    (await tv.getChannel(standardRow.id)).groupKey,
    standardRow.groupKey,
  );
  assert.equal((await tv.listChannelSources("tv:cctv:1")).length, 1);
});

test("别名备用有一路可用时不隐藏整台，停用该来源后重新检查剩余全部线路", async (context) => {
  const { tv, custom, customRow } = await fixture(context);
  const availability = new TvAvailability();
  const checked = [];
  const scan = async () =>
    availability.scan({
      channels: await tv.listChannels(),
      signal: new AbortController().signal,
      listSources: (key) => tv.listChannelSources(key),
      probe: async (url) => {
        checked.push(url);
        return url === customRow.streamUrl
          ? { ok: true }
          : { ok: false, failureKind: "definite" };
      },
    });
  await scan();
  assert.equal(availability.unavailable().size, 0);
  assert.ok(checked.includes(customRow.streamUrl));
  await tv.setSourceEnabled(custom.id, false);
  availability.clear(); // Parent invalidates its probe cache on sourceRevision.
  checked.length = 0;
  await scan();
  assert.deepEqual([...availability.unavailable().keys()], ["tv:cctv:1"]);
  assert.equal(checked.length, 2);
  assert.ok(!checked.includes(customRow.streamUrl));
});

test("TV覆盖保存失败时不改变收藏，也不继续停用原来源", async (context) => {
  const { raw, tv, database, custom, customRow } = await fixture(context);
  await raw.toggleFavorite(customRow.id);
  assert.equal((await tv.listFavorites()).length, 1);
  database.exec(`CREATE TRIGGER fail_tv_state BEFORE INSERT ON settings
    WHEN NEW.key = '${TV_CCTV_STATE_KEY}'
    BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END;`);
  await assert.rejects(tv.toggleFavorite(customRow.id));
  assert.equal((await tv.listFavorites()).length, 1);
  await assert.rejects(tv.setSourceEnabled(custom.id, false));
  assert.equal((await raw.getSource(custom.id)).enabled, true);
  assert.equal((await raw.listFavorites()).length, 1);
});

test("并行读取的旧快照不能覆盖后完成的来源停用", async (context) => {
  const { raw, tv, custom } = await fixture(context);
  const list = raw.listChannels.bind(raw);
  let release;
  let began;
  const started = new Promise((resolve) => {
    began = resolve;
  });
  let first = true;
  raw.listChannels = async (query) => {
    const rows = await list(query);
    if (first && query.includeVariants && query.includeInactive) {
      first = false;
      began();
      await new Promise((resolve) => {
        release = resolve;
      });
    }
    return rows;
  };
  const oldRead = tv.listChannels({ includeVariants: true });
  await started;
  await tv.setSourceEnabled(custom.id, false);
  release();
  assert.ok((await oldRead).every((row) => row.sourceId !== custom.id));
  assert.equal((await tv.listChannelSources("tv:cctv:1")).length, 2);
});

test("普通同名不同ID统一列表搜索分类与多线路，规范空白大小写但保留原身份", async (context) => {
  const { raw, tv } = await fixture(context);
  const first = await importNamed(tv, "ordinary-a", {
    name: " Ｃｉｔｙ   Ｎｅｗｓ ",
    id: "CityNews.cn",
    language: "zho",
  });
  const second = await importNamed(tv, "ordinary-b", {
    name: "city news",
    id: "local-news",
  });
  const originals = await raw.listChannels({ sourceId: first.source.id });
  originals.push(...(await raw.listChannels({ sourceId: second.source.id })));
  assert.equal(new Set(originals.map((row) => row.groupKey)).size, 2);
  const merged = await tv.getChannel(first.row.id);
  assert.ok(merged.groupKey.startsWith("tv:name:"));
  assert.equal((await tv.getChannel(second.row.id)).groupKey, merged.groupKey);
  assert.equal(
    (await tv.listChannels()).filter((row) => row.groupKey === merged.groupKey)
      .length,
    1,
  );
  const routes = await tv.listChannelSources(merged.groupKey);
  assert.deepEqual(
    new Set(routes.map((row) => row.id)),
    new Set(originals.map((row) => row.id)),
  );
  assert.equal(new Set(routes.map((row) => row.streamUrl)).size, 2);
  assert.equal(
    searchTvChannels(
      await tv.listChannels({ includeVariants: true }),
      "city news",
    ).length,
    1,
  );
  assert.ok(
    (await tv.listChannelCatalogMetadata({ sourceId: second.source.id })).every(
      (row) => row.groupKey === merged.groupKey,
    ),
  );
  for (const row of originals) {
    assert.equal((await raw.getChannel(row.id)).groupKey, row.groupKey);
    assert.equal(rawTvGroupKey(await tv.getChannel(row.id)), row.groupKey);
  }
});

test("同名合并收藏重启继承，启停删源保留备用历史，单例取消后再合并不复活收藏", async (context) => {
  const { raw } = await fixture(context);
  const first = await importNamed(raw, "name-state-a", {
    country: "CN",
    language: "zho",
  });
  const second = await importNamed(raw, "name-state-b");
  await raw.toggleFavorite(first.row.id);
  await raw.recordRecent(first.row.id);
  const rawFavorites = (await raw.listFavorites()).map((row) => row.id);
  const rawRecent = (await raw.listRecent())[0];
  let tv = createTvRepository(raw);
  const key = (await tv.getChannel(first.row.id)).groupKey;
  assert.equal((await tv.listFavorites()).length, 1);
  assert.equal(await tv.toggleFavorite(second.row.id), false);
  tv = createTvRepository(raw);
  assert.equal((await tv.listFavorites()).length, 0);
  assert.deepEqual(
    (await raw.listFavorites()).map((row) => row.id),
    rawFavorites,
  );
  assert.equal(await tv.toggleFavorite(second.row.id), true);
  await tv.setSourceEnabled(first.source.id, false);
  assert.deepEqual(
    (await tv.listChannelSources(key)).map((row) => row.id),
    [second.row.id],
  );
  assert.equal((await tv.listFavorites()).length, 1);
  await tv.setSourceEnabled(first.source.id, true);
  assert.equal((await tv.listChannelSources(key)).length, 2);
  await tv.deleteSource(first.source.id);
  tv = createTvRepository(raw);
  assert.equal((await tv.listFavorites()).length, 1);
  assert.equal((await tv.listRecent())[0].lastPlayedAt, rawRecent.lastPlayedAt);
  assert.deepEqual(
    (await tv.listChannelSources(first.row.groupKey)).map((row) => row.id),
    [second.row.id],
  );
  assert.deepEqual(
    (await tv.listChannelSources(key)).map((row) => row.id),
    [second.row.id],
  );
  assert.equal(await tv.toggleFavorite(second.row.id), false);
  await importNamed(tv, "name-state-c", { country: "CN", language: "zho" });
  tv = createTvRepository(raw);
  assert.equal((await tv.listFavorites()).length, 0);
  assert.equal((await raw.getChannel(second.row.id)).favorite, false);
  assert.equal(
    (await tv.listChannelSources((await tv.getChannel(second.row.id)).groupKey))
      .length,
    2,
  );
  await tv.clearRecent();
  assert.equal((await createTvRepository(raw).listRecent()).length, 0);
});

test("明确国家和语言版本分开，缺少metadata不桥接，单一可信组可接收未知线路", async (context) => {
  const { tv } = await fixture(context);
  const cn1 = await importNamed(tv, "region-cn-1", {
    country: "CN",
    language: "zho",
  });
  const cn2 = await importNamed(tv, "region-cn-2", {
    country: "CN",
    language: "zho",
  });
  const us = await importNamed(tv, "region-us", {
    country: "US",
    language: "eng",
  });
  const cantonese = await importNamed(tv, "region-yue", {
    country: "CN",
    language: "yue",
  });
  const unknown = await importNamed(tv, "region-unknown");
  const cnKey = (await tv.getChannel(cn1.row.id)).groupKey;
  assert.equal((await tv.getChannel(cn2.row.id)).groupKey, cnKey);
  assert.equal((await tv.listChannelSources(cnKey)).length, 2);
  const distinct = await Promise.all(
    [cn1, us, cantonese, unknown].map(
      async ({ row }) => (await tv.getChannel(row.id)).groupKey,
    ),
  );
  assert.equal(new Set(distinct).size, 4);
  const known = await importNamed(tv, "single-known", {
    name: "唯一新闻",
    country: "CN",
    language: "zho",
  });
  const missing = await importNamed(tv, "single-unknown", { name: "唯一新闻" });
  assert.equal(
    (await tv.getChannel(known.row.id)).groupKey,
    (await tv.getChannel(missing.row.id)).groupKey,
  );
});

test("同名保护明确feed后缀与CCTV4地区，名称保留加号、质量、地区及时移标记", async (context) => {
  const { tv } = await fixture(context);
  const versions = [];
  for (const [index, name] of [
    "新闻",
    "新闻+",
    "新闻+1",
    "新闻 亚洲",
    "新闻 HD",
    "新闻HD",
  ].entries())
    versions.push(await importNamed(tv, `literal-${index}`, { name }));
  for (const [index, id] of [
    "World.cn@East",
    "World.cn@West",
    "World.cn",
    "CCTV4Asia.cn",
    "CCTV4Europe.cn",
    "CCTV4America.cn",
    "CCTV4",
  ].entries())
    versions.push(
      await importNamed(tv, `feed-${index}`, {
        id,
        name: "统一名称",
        country: "CN",
      }),
    );
  const keys = await Promise.all(
    versions.map(async ({ row }) => (await tv.getChannel(row.id)).groupKey),
  );
  // Two unqualified IDs with exactly the same name may merge; all explicit feeds stay separate.
  assert.equal(new Set(keys.slice(0, 6)).size, 6);
  assert.notEqual(keys[6], keys[7]);
  assert.notEqual(keys[6], keys[8]);
  assert.equal(new Set(keys.slice(9, 12)).size, 3);
  assert.ok(keys.slice(9, 12).every((key) => key !== keys[12]));
  const ordinarySports = await importNamed(tv, "literal-five", {
    id: "CCTV5",
    name: "CCTV-5 体育",
  });
  const mislabeledPlus = await importNamed(tv, "literal-fiveplus", {
    id: "CCTV5Plus.cn",
    name: "CCTV-5 体育",
  });
  assert.notEqual(
    (await tv.getChannel(ordinarySports.row.id)).groupKey,
    (await tv.getChannel(mislabeledPlus.row.id)).groupKey,
  );
});

test("同名组刷新引入地域冲突即拆分，保留收藏但旧删除来源不借新地区续播", async (context) => {
  const { raw, tv } = await fixture(context);
  const first = await importNamed(tv, "changed-a", {
    country: "CN",
    language: "zho",
  });
  const second = await importNamed(tv, "changed-b");
  await tv.toggleFavorite(first.row.id);
  await tv.recordRecent(first.row.id);
  const key = (await tv.getChannel(first.row.id)).groupKey;
  await tv.refreshSource(
    second.source.id,
    second.source.revision,
    await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="changed-b" tvg-country="US" tvg-language="eng",城市新闻
https://example.com/changed-b.m3u8`),
  );
  assert.notEqual(
    (await tv.getChannel(first.row.id)).groupKey,
    (await tv.getChannel(second.row.id)).groupKey,
  );
  assert.equal((await tv.listFavorites()).length, 2);
  assert.equal((await raw.listFavorites()).length, 0);
  await tv.deleteSource(first.source.id);
  const reopened = createTvRepository(raw);
  assert.equal(
    (await reopened.listChannelSources(first.row.groupKey)).length,
    0,
  );
  assert.equal((await reopened.listChannelSources(key)).length, 0);
  assert.equal((await reopened.getChannel(second.row.id)).favorite, true);
});

test("没有收藏或播放历史的同名聚合不将整份名单复制进设置", async (context) => {
  const { raw, tv } = await fixture(context);
  const first = await importNamed(tv, "no-state-a");
  await importNamed(tv, "no-state-b");
  await tv.setSourceEnabled(first.source.id, false);
  assert.equal(await raw.getSetting(TV_CCTV_STATE_KEY, null), null);
});

test("普通ID完全同名线路可加入唯一已核实CCTV服务而保持原TV键，冲突版本仍独立", async (context) => {
  const { raw, tv, standardRow } = await fixture(context);
  const ordinary = await importNamed(tv, "same-cctv-name", {
    name: "CCTV-1 (720p)",
    country: "CN",
    language: "zho",
  });
  const unknown = await importNamed(tv, "same-cctv-unknown", {
    name: "CCTV-1 (720p)",
  });
  assert.equal((await tv.getChannel(ordinary.row.id)).groupKey, "tv:cctv:1");
  assert.equal((await tv.getChannel(unknown.row.id)).groupKey, "tv:cctv:1");
  assert.equal((await tv.listChannelSources("tv:cctv:1")).length, 5);
  const foreign = await importNamed(tv, "same-cctv-foreign", {
    name: "CCTV-1 (720p)",
    country: "US",
    language: "eng",
  });
  assert.equal((await tv.getChannel(standardRow.id)).groupKey, "tv:cctv:1");
  assert.equal((await tv.getChannel(ordinary.row.id)).groupKey, "tv:cctv:1");
  assert.notEqual((await tv.getChannel(foreign.row.id)).groupKey, "tv:cctv:1");
  assert.notEqual((await tv.getChannel(unknown.row.id)).groupKey, "tv:cctv:1");
  assert.equal((await tv.listChannelSources("tv:cctv:1")).length, 4);
  const foreignCustom = await importNamed(tv, "same-custom-cctv-foreign", {
    name: "CCTV-1 综合",
    country: "US",
    language: "eng",
  });
  assert.notEqual(
    (await tv.getChannel(foreignCustom.row.id)).groupKey,
    "tv:cctv:1",
  );
  assert.equal(
    (await raw.getChannel(standardRow.id)).groupKey,
    standardRow.groupKey,
  );
});

test("旧CCTV收藏覆盖可读取，语言使其退出合并后取消，再恢复合并不能复活收藏", async (context) => {
  const { raw } = await fixture(context);
  const channel = await importNamed(raw, "cctv-member-state", {
    id: "CCTV16.cn",
    name: "CCTV-16 奥林匹克",
  });
  await raw.setSetting(TV_CCTV_STATE_KEY, {
    favorites: { "tv:cctv:16": true },
    recents: {},
    aliases: {},
  });
  let tv = createTvRepository(raw);
  assert.equal((await tv.getChannel(channel.row.id)).favorite, true);
  await tv.setSourceLanguages(channel.source.id, {
    defaultLanguage: "en",
    groups: {},
  });
  assert.equal(
    (await tv.getChannel(channel.row.id)).groupKey,
    channel.row.groupKey,
  );
  assert.equal(await tv.toggleFavorite(channel.row.id), false);
  await tv.setSourceLanguages(channel.source.id, {
    defaultLanguage: "zh",
    groups: {},
  });
  tv = createTvRepository(raw);
  const restored = await tv.getChannel(channel.row.id);
  assert.equal(restored.groupKey, "tv:cctv:16");
  assert.equal(restored.favorite, false);
  assert.equal((await raw.getChannel(channel.row.id)).favorite, false);
  assert.equal((await tv.listFavorites()).length, 0);
});

test("TV来源管理读取原始组，保存单源勾选后正确失效电视聚合缓存", async (context) => {
  const { raw, tv, custom, customRow } = await fixture(context);
  const management = getTvSourceRepository(tv);
  assert.equal((await tv.listChannelSources("tv:cctv:1")).length, 3);
  const snapshot = await management.getSourceDraftSnapshot(custom.id);
  assert.equal(snapshot.channels.length, 1);
  assert.equal(snapshot.channels[0].groupKey, customRow.groupKey);
  assert.notEqual(snapshot.channels[0].groupKey, "tv:cctv:1");
  await management.saveSourceEdit(custom.id, {
    name: custom.name,
    expectedRevision: custom.revision,
    hiddenGroupKeys: [customRow.groupKey],
    originalGroupKeys: [customRow.groupKey],
  });
  assert.deepEqual(await raw.getSourceHiddenGroupKeys(custom.id), [
    customRow.groupKey,
  ]);
  const remaining = await tv.listChannelSources("tv:cctv:1");
  assert.equal(remaining.length, 2);
  assert.ok(remaining.every((row) => row.sourceId !== custom.id));
  assert.equal((await tv.listChannels()).length, 1);
  const reopened = await management.getSourceDraftSnapshot(custom.id);
  assert.equal(reopened.channels[0].groupKey, customRow.groupKey);
  assert.equal(reopened.channels[0].visible, false);
});

test("TV source management groups saved aliases, counts unique local routes and preserves mixed visibility", () => {
  const {
    tvSourceChoices,
    tvSourceChoiceState,
  } = require("../src/features/tv/tvSourceChoices.ts");
  const local = {
    sourceId: "local",
    tvgId: null,
    name: "新闻频道",
    groupName: "新闻",
  };
  const route = (groupKey, streamUrl) => ({ ...local, groupKey, streamUrl });
  const first = route("source:first", "https://example.com/one.ts");
  const second = route("source:second", "https://example.com/two.ts");
  const draft = [first, second].map((row) => ({ ...row, variants: [row] }));
  const projected = [first, second, { ...second, sourceId: "other" }].map(
    (row) => ({
      ...row,
      rawGroupKey: row.groupKey,
      groupKey: "tv:name:verified",
    }),
  );
  const [channel] = tvSourceChoices("local", draft, projected);
  assert.deepEqual(channel.rawKeys, [first.groupKey, second.groupKey]);
  assert.deepEqual(
    tvSourceChoiceState(
      channel,
      new Set([first.groupKey]),
      new Map([
        [first.groupKey, "unavailable"],
        [second.groupKey, "available"],
      ]),
    ),
    { checked: "mixed", selected: 1, status: "available", lines: 2 },
  );
  const changed = { ...second, countries: ["US"] };
  assert.equal(
    tvSourceChoices(
      "local",
      draft.slice(0, 1).concat({
        ...changed,
        variants: [changed],
      }),
      projected,
    ).length,
    2,
  );
});
