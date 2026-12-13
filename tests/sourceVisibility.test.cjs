const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { SCHEMA_VERSION } = require("../src/data/schema.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const { parseBackup } = require("../src/data/backup.ts");
const { createTvRepository } = require("../src/features/tv/tvRepository.ts");

async function fixture(context) {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  let failHiddenWrite = false;
  const sql = {
    async execAsync(text) {
      database.exec(text);
    },
    async runAsync(text, params = []) {
      if (failHiddenWrite && text.includes("INSERT INTO source_hidden_groups"))
        throw Error("disk write failed");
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
  const add = async (name, body) =>
    raw.importSource({
      name,
      kind: "url",
      location: `https://example.com/${name}.m3u`,
      preview: await parseM3U(`#EXTM3U\n${body}`),
    });
  const first = await add(
    "first",
    `#EXTINF:-1 tvg-id="Demo.cn@SD" tvg-country="CN" tvg-language="zho" group-title="Only first",Demo
https://example.com/a-sd.m3u8
#EXTINF:-1 tvg-id="Demo.cn@HD" tvg-country="CN" tvg-language="zho" group-title="Only first",Demo
https://example.com/a-hd.m3u8
#EXTINF:-1 tvg-id="Other.jp" tvg-country="JP" tvg-language="jpn" group-title="Other group",Other
https://example.com/other.m3u8`,
  );
  const second = await add(
    "second",
    `#EXTINF:-1 tvg-id="Demo.cn@FHD" tvg-country="CN" tvg-language="zho" group-title="Second group",Demo
https://example.com/b.m3u8`,
  );
  const channels = await raw.listChannels({ includeVariants: true });
  const demo = channels.find(
    (row) => row.sourceId === first.id && row.name === "Demo",
  );
  const other = channels.find((row) => row.name === "Other");
  const hide = async (repo, sourceId, hidden, originals) => {
    const source = await repo.getSource(sourceId);
    return repo.saveSourceEdit(sourceId, {
      name: source.name,
      expectedRevision: source.revision,
      hiddenGroupKeys: hidden,
      originalGroupKeys: originals,
    });
  };
  return {
    raw,
    database,
    sql,
    first,
    second,
    demo,
    other,
    channels,
    add,
    hide,
    failWrites: (value) => {
      failHiddenWrite = value;
    },
  };
}

test("schema9 upgrades with every existing choice visible and library identities intact", async (context) => {
  const { raw, database, sql, demo, channels } = await fixture(context);
  await raw.toggleFavorite(demo.id);
  await raw.recordRecent(demo.id);
  database.exec("DROP TABLE source_hidden_groups; PRAGMA user_version=9;");
  const reopened = new Repository(sql);
  await reopened.initialize();
  assert.equal(
    database.prepare("PRAGMA user_version").get().user_version,
    SCHEMA_VERSION,
  );
  const after = await reopened.listChannels({ includeVariants: true });
  assert.deepEqual(
    after.map((row) => [row.id, row.groupKey]),
    channels.map((row) => [row.id, row.groupKey]),
  );
  assert.ok(
    after.every((row) => row.visible && row.sourceEnabled && row.active),
  );
  assert.equal((await reopened.listFavorites()).length, 1);
  assert.equal((await reopened.listRecent()).length, 1);
});

test("one source choice hides every local line without hiding another source or changing source totals", async (context) => {
  const { raw, database, first, second, demo, hide } = await fixture(context);
  const saved = await hide(raw, first.id, [demo.groupKey]);
  assert.equal(saved.channelCount, 2);
  assert.equal(saved.addressCount, 3);
  assert.equal((await raw.getSource(second.id)).channelCount, 1);
  const routes = await raw.listChannelSources(demo.groupKey);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].sourceId, second.id);
  assert.equal((await raw.listChannels({ sourceId: first.id })).length, 1);
  const choices = await raw.listChannels({
    sourceId: first.id,
    includeHidden: true,
    includeDisabled: true,
  });
  assert.equal(choices.length, 2);
  const hidden = choices.find((row) => row.name === "Demo");
  assert.equal(hidden.visible, false);
  assert.equal(hidden.active, false);
  assert.equal(hidden.sourceEnabled, true);
  assert.equal((await raw.getChannel(demo.id)).active, false);
  assert.equal(
    database
      .prepare("SELECT COUNT(*) AS count FROM channels WHERE active=1")
      .get().count,
    4,
  );
  assert.deepEqual(await raw.listGroups(first.id), ["Other group"]);
  assert.ok(
    (await raw.listFacetRows(first.id)).every(
      (row) => row.countries.join() === "JP",
    ),
  );
  assert.equal(
    (await raw.listChannelCatalogMetadata({ sourceId: first.id })).length,
    1,
  );
  assert.equal(
    (
      await raw.listChannelCatalogMetadata({
        sourceId: first.id,
        includeHidden: true,
      })
    ).length,
    3,
  );
});

test("all hidden groups disappear from viewing but reselecting restores favorite and recent records", async (context) => {
  const { raw, database, first, second, demo, hide } = await fixture(context);
  await raw.toggleFavorite(demo.id);
  await raw.recordRecent(demo.id);
  const playedAt = (await raw.listRecent())[0].lastPlayedAt;
  await hide(raw, first.id, [demo.groupKey]);
  await hide(raw, second.id, [demo.groupKey]);
  assert.equal((await raw.listChannels({ search: "Demo" })).length, 0);
  assert.equal(await raw.countChannels({ search: "Demo" }), 0);
  assert.equal((await raw.listFavorites()).length, 0);
  assert.equal((await raw.listRecent()).length, 0);
  assert.equal((await raw.listChannelSources(demo.groupKey)).length, 0);
  assert.equal(
    database.prepare("SELECT COUNT(*) AS count FROM favorite_groups").get()
      .count,
    1,
  );
  assert.equal(
    database.prepare("SELECT COUNT(*) AS count FROM recent_groups").get().count,
    1,
  );
  await hide(raw, first.id, []);
  assert.equal((await raw.listFavorites())[0].groupKey, demo.groupKey);
  assert.equal((await raw.listRecent())[0].lastPlayedAt, playedAt);
  assert.equal((await raw.listChannelSources(demo.groupKey)).length, 2);
});

test("disabled-source favorites choose one source per channel and respect search without masking enabled backups", async (context) => {
  const { raw, first, second, demo } = await fixture(context);
  await raw.refreshSource(
    second.id,
    second.revision,
    await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@FHD",Backup
https://example.com/b.m3u8`),
  );
  await raw.toggleFavorite(demo.id);
  await raw.setSourceEnabled(first.id, false);
  const [backup] = await raw.listFavorites();
  assert.equal(backup.sourceId, second.id);
  await raw.saveCheckResults([
    {
      channelId: backup.id,
      streamUrl: backup.streamUrl,
      ok: false,
      failureKind: "definite",
    },
  ]);
  assert.deepEqual(await raw.listFavoritesFromDisabledSources(), []);
  assert.deepEqual(await raw.listFavoritesFromDisabledSources("Demo"), []);

  await raw.setSourceEnabled(second.id, false);
  assert.deepEqual(await raw.listFavorites(), []);
  const disabled = await raw.listFavoritesFromDisabledSources();
  assert.equal(disabled.length, 1);
  assert.equal(disabled[0].groupKey, demo.groupKey);
  assert.equal(disabled[0].sourceId, first.id);
  assert.equal(disabled[0].sourceName, first.name);
  assert.equal(disabled[0].active, false);
  assert.equal(disabled[0].favorite, true);
  assert.deepEqual(
    (await raw.listFavoritesFromDisabledSources(" BACKUP ")).map(
      (channel) => channel.id,
    ),
    [backup.id],
  );
  assert.deepEqual(await raw.listFavoritesFromDisabledSources("%"), []);

  await raw.setSourceEnabled(first.id, true);
  assert.equal((await raw.listFavorites())[0].groupKey, demo.groupKey);
  assert.deepEqual(await raw.listFavoritesFromDisabledSources(), []);
});

test("hidden or removed routes cannot restore a favorite or mask a disabled source that can", async (context) => {
  const { raw, first, second, demo, hide } = await fixture(context);
  await raw.toggleFavorite(demo.id);
  await hide(raw, second.id, [demo.groupKey]);
  await raw.setSourceEnabled(first.id, false);
  assert.deepEqual(
    (await raw.listFavoritesFromDisabledSources()).map(
      (channel) => channel.sourceId,
    ),
    [first.id],
  );
  await hide(raw, first.id, [demo.groupKey]);
  assert.deepEqual(await raw.listFavoritesFromDisabledSources(), []);
  await raw.setSourceEnabled(second.id, false);
  const source = await hide(raw, first.id, []);
  await raw.refreshSource(
    first.id,
    source.revision,
    await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Other.jp",Other
https://example.com/other.m3u8`),
  );
  assert.deepEqual(await raw.listFavoritesFromDisabledSources(), []);
  await hide(raw, second.id, []);
  await raw.setSourceEnabled(first.id, true);
  assert.deepEqual(
    (await raw.listFavoritesFromDisabledSources()).map(
      (channel) => channel.sourceId,
    ),
    [second.id],
  );
});

test("refresh keeps missing hidden choices and new identities default selected", async (context) => {
  const { raw, first, demo, other, hide } = await fixture(context);
  await hide(raw, first.id, [demo.groupKey]);
  let source = await raw.getSource(first.id);
  source = await raw.refreshSource(
    first.id,
    source.revision,
    await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Other.jp",Other
https://example.com/other.m3u8
#EXTINF:-1 tvg-id="New.cn",New
https://example.com/new.m3u8`),
  );
  assert.deepEqual(await raw.getSourceHiddenGroupKeys(first.id), [
    demo.groupKey,
  ]);
  const shown = await raw.listChannels({ sourceId: first.id });
  assert.deepEqual(
    shown.map((row) => row.name),
    ["Other", "New"],
  );
  await hide(
    raw,
    first.id,
    [],
    [
      other.groupKey,
      ...shown.filter((row) => row.name === "New").map((row) => row.groupKey),
    ],
  );
  assert.deepEqual(await raw.getSourceHiddenGroupKeys(first.id), [
    demo.groupKey,
  ]);
  source = await raw.getSource(first.id);
  await raw.refreshSource(
    first.id,
    source.revision,
    await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@SD",Demo
https://example.com/returned.m3u8
#EXTINF:-1 tvg-id="New.cn",New
https://example.com/new.m3u8`),
  );
  assert.deepEqual(
    (await raw.listChannels({ sourceId: first.id })).map((row) => row.name),
    ["New"],
  );
});

test("editor increments revision without changing success time and stale edits cannot partially save", async (context) => {
  const { raw, first, demo } = await fixture(context);
  const updated = await raw.saveSourceEdit(first.id, {
    name: " renamed ",
    expectedRevision: first.revision,
    hiddenGroupKeys: [demo.groupKey],
  });
  assert.equal(updated.name, "renamed");
  assert.equal(updated.revision, first.revision + 1);
  assert.equal(updated.lastSuccessAt, first.lastSuccessAt);
  await assert.rejects(
    raw.saveSourceEdit(first.id, {
      name: "stale",
      expectedRevision: first.revision,
      hiddenGroupKeys: [],
    }),
    { code: "stale_refresh" },
  );
  assert.equal((await raw.getSource(first.id)).name, "renamed");
  assert.deepEqual(await raw.getSourceHiddenGroupKeys(first.id), [
    demo.groupKey,
  ]);
});

test("name, relink, playlist and visibility roll back together on any write failure", async (context) => {
  const { raw, first, demo, channels, failWrites } = await fixture(context);
  failWrites(true);
  await assert.rejects(
    raw.saveSourceEdit(first.id, {
      name: "not saved",
      expectedRevision: first.revision,
      hiddenGroupKeys: [demo.groupKey],
    }),
  );
  assert.deepEqual(await raw.getSource(first.id), first);
  await assert.rejects(
    raw.refreshSource(
      first.id,
      first.revision,
      await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@SD",Demo changed
https://example.com/replacement.m3u8`),
      {
        name: "new name",
        location: "https://example.com/relinked.m3u",
        hiddenGroupKeys: [demo.groupKey],
      },
    ),
  );
  assert.deepEqual(await raw.getSource(first.id), first);
  assert.deepEqual(
    (await raw.listChannels({ includeVariants: true })).map((row) => [
      row.id,
      row.streamUrl,
    ]),
    channels.map((row) => [row.id, row.streamUrl]),
  );
  assert.deepEqual(await raw.getSourceHiddenGroupKeys(first.id), []);
  failWrites(false);
  const saved = await raw.refreshSource(
    first.id,
    first.revision,
    await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@SD",Demo changed
https://example.com/replacement.m3u8`),
    {
      name: "new name",
      location: "https://example.com/relinked.m3u",
      hiddenGroupKeys: [demo.groupKey],
    },
  );
  assert.equal(saved.name, "new name");
  assert.equal(saved.location, "https://example.com/relinked.m3u");
  assert.equal((await raw.listChannels({ sourceId: first.id })).length, 0);
});

test("backup preserves hidden tombstones and source isolation; old backups default to all selected", async (context) => {
  const { raw, first, second, demo, hide } = await fixture(context);
  await raw.toggleFavorite(demo.id);
  await hide(raw, first.id, [demo.groupKey, "old-missing-group"]);
  const backup = JSON.parse(await raw.exportBackup());
  assert.equal(backup.hiddenSourceGroups.length, 2);
  await raw.clearAll();
  await raw.restoreBackup(JSON.stringify(backup));
  assert.deepEqual(
    await raw.getSourceHiddenGroupKeys(first.id),
    [demo.groupKey, "old-missing-group"].sort(),
  );
  assert.equal(
    (await raw.listChannelSources(demo.groupKey))[0].sourceId,
    second.id,
  );
  assert.equal((await raw.listFavorites()).length, 1);
  const invalid = structuredClone(backup);
  invalid.hiddenSourceGroups.push({
    sourceId: "missing",
    groupKey: demo.groupKey,
  });
  assert.throws(() => parseBackup(JSON.stringify(invalid)));
  delete backup.hiddenSourceGroups;
  await raw.restoreBackup(JSON.stringify(backup));
  assert.deepEqual(await raw.getSourceHiddenGroupKeys(first.id), []);
  assert.equal((await raw.listChannelSources(demo.groupKey)).length, 3);
  await hide(raw, first.id, [demo.groupKey]);
  await raw.deleteSource(first.id);
  assert.equal(
    JSON.parse(await raw.exportBackup()).hiddenSourceGroups.length,
    0,
  );
});

test("disabled source management includes hidden rows while normal reads and history recording stay filtered", async (context) => {
  const { raw, first, demo, hide } = await fixture(context);
  await hide(raw, first.id, [demo.groupKey]);
  await raw.setSourceEnabled(first.id, false);
  assert.equal(
    (await raw.listChannels({ sourceId: first.id, includeHidden: true }))
      .length,
    0,
  );
  const choices = await raw.listChannels({
    sourceId: first.id,
    includeHidden: true,
    includeDisabled: true,
  });
  assert.equal(choices.length, 2);
  assert.ok(choices.every((row) => !row.active && !row.sourceEnabled));
  assert.equal(choices.find((row) => row.name === "Demo").visible, false);
  await raw.recordRecent(demo.id);
  assert.equal((await raw.listRecent()).length, 0);
});

test("TV projection keeps hidden identity and library state but only offers visible routes, with cache invalidated on edit", async (context) => {
  const { raw, add, hide } = await fixture(context);
  const first = await add(
    "city-a",
    '#EXTINF:-1 tvg-id="CityNews.cn" tvg-language="zho",City News\nhttps://example.com/city-a.m3u8',
  );
  const second = await add(
    "city-b",
    '#EXTINF:-1 tvg-id="custom-city" tvg-language="zho",City News\nhttps://example.com/city-b.m3u8',
  );
  const row = (await raw.listChannels({ sourceId: first.id }))[0];
  await raw.toggleFavorite(row.id);
  await raw.recordRecent(row.id);
  const tv = createTvRepository(raw);
  const original = (await tv.listChannels()).find(
    (row) => row.name === "City News",
  );
  assert.ok(original.groupKey.startsWith("tv:name:"));
  await hide(tv, first.id, [row.groupKey]);
  const remaining = (await tv.listChannels()).find(
    (row) => row.name === "City News",
  );
  assert.equal(remaining.groupKey, original.groupKey);
  assert.equal(remaining.sourceId, second.id);
  assert.equal((await tv.listChannelSources(original.groupKey)).length, 1);
  const secondRaw = (await raw.listChannels({ sourceId: second.id }))[0];
  await hide(tv, second.id, [secondRaw.groupKey]);
  assert.ok(!(await tv.listChannels()).some((row) => row.name === "City News"));
  assert.ok(
    !(await tv.listFavorites()).some((row) => row.name === "City News"),
  );
  assert.equal((await tv.listChannelSources(original.groupKey)).length, 0);
  assert.equal((await tv.getChannel(row.id)).active, false);
  const editorRows = await tv.listChannels({
    sourceId: first.id,
    includeHidden: true,
    includeDisabled: true,
  });
  assert.equal(editorRows.length, 1);
  assert.equal(editorRows[0].visible, false);
  await hide(tv, first.id, []);
  assert.equal(
    (await tv.listFavorites()).find((row) => row.name === "City News").groupKey,
    original.groupKey,
  );
  assert.ok((await tv.listRecent()).some((row) => row.name === "City News"));
  assert.equal(
    (await tv.listChannelSources(original.groupKey))[0].sourceId,
    first.id,
  );
});

test("收藏仅在所有来源都移除频道后显示下架，仍可取消收藏", async (context) => {
  const { raw, first, second, other, demo, hide } = await fixture(context);
  await raw.toggleFavorite(other.id);
  await raw.toggleFavorite(demo.id);
  const playlist = await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="New.us",New
https://example.com/new.m3u8`);
  await raw.refreshSource(first.id, first.revision, playlist);
  const [removed] = await raw.listUnavailableFavorites();
  assert.equal(removed.id, other.id);
  assert.equal(removed.active, false);
  assert.equal(removed.removedFromPlaylist, true);
  assert.equal((await raw.listUnavailableFavorites()).length, 1);
  assert.equal((await raw.listFavorites())[0].sourceId, second.id);
  await raw.setSourceEnabled(second.id, false);
  const [disabled] = await raw.listUnavailableFavorites("Demo");
  assert.equal(disabled.sourceId, second.id);
  assert.ok(!disabled.removedFromPlaylist);
  await hide(raw, second.id, [demo.groupKey]);
  assert.deepEqual(await raw.listUnavailableFavorites("Demo"), []);
  await raw.toggleFavorite(removed.id);
  assert.deepEqual(await raw.listUnavailableFavorites(), []);
  await hide(raw, second.id, []);
  await raw.setSourceEnabled(second.id, true);
  assert.equal((await raw.listFavorites())[0].name, "Demo");
});

test("仅改名保留选择和节目单，旧版本不能覆盖新名称", async (context) => {
  const { raw, first, demo, hide } = await fixture(context);
  const previous = await hide(raw, first.id, [demo.groupKey]);
  await raw.renameSource(first.id, "  News  ", previous.revision);
  await assert.rejects(raw.renameSource(first.id, "Late", previous.revision), {
    code: "stale_refresh",
  });
  const snapshot = await raw.getSourceDraftSnapshot(first.id);
  assert.equal(snapshot.source.name, "News");
  assert.equal(snapshot.source.location, first.location);
  assert.equal(snapshot.source.lastSuccessAt, first.lastSuccessAt);
  assert.deepEqual([...snapshot.hiddenGroupKeys], [demo.groupKey]);
  assert.equal(snapshot.channels.length, 3);
});

test("节目单变化按频道统计，线路变化不计入新增和下架", async (context) => {
  const {
    readSourceSelection,
    draftWithPreview,
    playlistChanges,
    writeSourceSelection,
  } = require("../src/features/source/sourceSelectionDraft.ts");
  const { raw, first, demo, hide } = await fixture(context);
  const source = await hide(raw, first.id, [demo.groupKey]);
  const selection = await readSourceSelection(raw, source);
  const playlist = await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@HD",Demo
https://example.com/demo-new.m3u8
#EXTINF:-1 tvg-id="New.us@SD",New
https://example.com/new.m3u8
#EXTINF:-1 tvg-id="New.us@HD",New
https://example.com/new-hd.m3u8`);
  const draft = draftWithPreview(source, selection, {
    playlist,
    location: first.location,
  });
  const delta = playlistChanges(selection.channels, draft.channels);
  assert.deepEqual(delta, {
    before: 2,
    after: 2,
    removed: 1,
    added: new Set([draft.channels.find((row) => row.name === "New").groupKey]),
  });
  const saved = await writeSourceSelection(raw, source, source.name, draft, []);
  assert.equal(saved.visibleChannelCount, 1);
  assert.equal((await raw.listChannels({ sourceId: first.id }))[0].name, "New");
});
