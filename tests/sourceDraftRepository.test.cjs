const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { SCHEMA_VERSION } = require("../src/data/schema.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const { sourceDraftChannels } = require("../src/features/source/sourceChannelSelection.ts");
const { checkSourceDraft } = require("../src/features/source/sourceDraftCheck.ts");

const firstUrl = "https://example.com/a.m3u8";
const secondUrl = "https://example.com/a-hd.m3u8";
const otherUrl = "https://example.com/b.m3u8";
const body = `#EXTM3U
#EXTINF:-1 tvg-id="A.cn@SD",Alpha
${firstUrl}
#EXTINF:-1 tvg-id="A.cn@HD",Alpha
${secondUrl}
#EXTINF:-1 tvg-id="B.cn",Beta
${otherUrl}`;

async function fixture(context, kind = "url") {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  let hook = () => undefined;
  const adapter = {
    async execAsync(sql) {
      database.exec(sql);
    },
    async runAsync(sql, params = []) {
      await hook(sql, params);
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
  let now = 1_000;
  const repository = new Repository(adapter, {
    makeId: () => `row-${++sequence}`,
    now: () => now,
  });
  await repository.initialize();
  const source = await repository.importSource({
    name: "Original",
    kind,
    location: kind === "file" ? "original.m3u" : "https://example.com/list.m3u",
    ...(kind === "file" ? { content: body } : {}),
    preview: await parseM3U(body),
  });
  const rows = (await repository.getSourceDraftSnapshot(source.id)).channels;
  const edit = (extra = {}) =>
    repository.saveSourceEdit(source.id, {
      name: source.name,
      expectedRevision: source.revision,
      hiddenGroupKeys: [],
      ...extra,
    });
  return {
    repository,
    database,
    adapter,
    source,
    rows,
    edit,
    setNow: (value) => (now = value),
    setHook: (value) => (hook = value),
  };
}

test("draft snapshot includes every raw route and hidden choice without writing source data", async (context) => {
  const { repository, source, rows } = await fixture(context, "file");
  await repository.toggleFavorite(rows[0].id);
  await repository.recordRecent(rows[0].id);
  await repository.saveSourceEdit(source.id, {
    name: source.name,
    expectedRevision: source.revision,
    hiddenGroupKeys: [rows[0].groupKey, "missing-hidden-tombstone"],
  });
  await repository.setSourceEnabled(source.id, false);
  const before = await repository.getSource(source.id);
  const snapshot = await repository.getSourceDraftSnapshot(source.id);
  assert.deepEqual(snapshot.source, before);
  assert.equal(await repository.getSourceContent(source.id), body);
  assert.deepEqual(
    snapshot.channels.map((row) => row.id),
    rows.map((row) => row.id),
  );
  assert.ok(
    snapshot.channels.every((row) => !row.active && !row.sourceEnabled),
  );
  assert.ok(
    snapshot.channels.slice(0, 2).every((row) => !row.visible && row.favorite),
  );
  assert.equal(snapshot.channels[0].lastPlayedAt, 1_000);
  assert.deepEqual(
    snapshot.hiddenGroupKeys,
    [rows[0].groupKey, "missing-hidden-tombstone"].sort(),
  );
  assert.equal(snapshot.source.channelCount, 2);
  assert.equal(snapshot.source.visibleChannelCount, 1);
  assert.deepEqual(await repository.getSource(source.id), before);
  await assert.rejects(repository.getSourceDraftSnapshot("missing"), {
    code: "source_missing",
  });
});

test("schema10 migration preserves old failures without inventing definite evidence or changing library identities", async (context) => {
  const { repository, database, adapter, source, rows } =
    await fixture(context);
  await repository.toggleFavorite(rows[0].id);
  await repository.recordRecent(rows[0].id);
  database
    .prepare(
      "UPDATE channels SET checkStatus='unreachable', checkedAt=900 WHERE streamUrl=?",
    )
    .run(firstUrl);
  database.exec(
    "ALTER TABLE channels DROP COLUMN checkFailureKind; PRAGMA user_version=10;",
  );
  const reopened = new Repository(adapter, { now: () => 1_000 });
  await reopened.initialize();
  assert.equal(
    database.prepare("PRAGMA user_version").get().user_version,
    SCHEMA_VERSION,
  );
  assert.deepEqual(
    (await reopened.getCheckResults([firstUrl])).map((row) => ({ ...row })),
    [
      {
        streamUrl: firstUrl,
        checkStatus: "unreachable",
        checkedAt: 900,
        failureKind: null,
      },
    ],
  );
  assert.deepEqual(
    (await reopened.getSourceDraftSnapshot(source.id)).channels.map(
      (row) => row.id,
    ),
    rows.map((row) => row.id),
  );
  assert.equal((await reopened.listFavorites()).length, 1);
  assert.equal((await reopened.listRecent()).length, 1);
});

test("selection, name and definite URL observations save atomically while untested routes remain unknown", async (context) => {
  const { repository, source, rows, edit } = await fixture(context);
  const saved = await edit({
    name: "Selected",
    hiddenGroupKeys: [rows[0].groupKey],
    checkResults: [
      { streamUrl: firstUrl, ok: false, observedAt: 950 },
      { streamUrl: secondUrl, ok: true, observedAt: 960, languages: ["zho"] },
    ],
  });
  assert.equal(saved.revision, source.revision + 1);
  assert.equal(saved.lastSuccessAt, source.lastSuccessAt);
  assert.equal(saved.visibleChannelCount, 1);
  assert.equal(saved.reachableCount, 1);
  assert.equal(saved.unreachableCount, 1);
  const checks = new Map(
    (await repository.getCheckResults([firstUrl, secondUrl, otherUrl])).map(
      (row) => [row.streamUrl, row],
    ),
  );
  assert.equal(checks.get(firstUrl).failureKind, "definite");
  assert.equal(checks.get(secondUrl).failureKind, null);
  assert.equal(checks.has(otherUrl), false);
  assert.equal(
    (await repository.getChannel(rows[0].id)).checkFailureKind,
    "definite",
  );
  assert.deepEqual((await repository.getChannel(rows[1].id)).languages, ["zh"]);
});

test("stopping a check still saves every replacement route when old routes merge into one channel", async (context) => {
  const { repository, source } = await fixture(context);
  const preview = await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-country="CN",Alpha
https://example.com/new-sd
#EXTINF:-1 tvg-country="CN",Alpha
https://example.com/new-hd`);
  const controller = new AbortController();
  const partial = await checkSourceDraft(sourceDraftChannels(source.id, preview.channels), {
    signal: controller.signal,
    concurrency: 1,
    now: () => 990,
    check: async () => true,
    onObservation: () => controller.abort(),
  });
  assert.equal(partial.stopped, true);
  assert.equal(partial.results.length, 1);

  await repository.refreshSource(source.id, source.revision, preview, {
    checkResults: partial.results,
  });
  const snapshot = await repository.getSourceDraftSnapshot(source.id);
  assert.equal(snapshot.source.channelCount, 1);
  assert.deepEqual(
    snapshot.channels.map(({ streamUrl, checkStatus }) => [streamUrl, checkStatus]),
    [["https://example.com/new-sd", "ok"], ["https://example.com/new-hd", null]],
  );
});

test("file replacement commits content, raw identity, visibility and new URL results together", async (context) => {
  const { repository, source, rows } = await fixture(context, "file");
  await repository.toggleFavorite(rows[0].id);
  await repository.recordRecent(rows[0].id);
  const replacementUrl = "https://example.com/replacement.m3u8";
  const replacement = `#EXTM3U\n#EXTINF:-1 tvg-id="A.cn@SD",Alpha changed\n${replacementUrl}\n#EXTINF:-1 tvg-id="New.cn",New\nhttps://example.com/new.m3u8`;
  const saved = await repository.refreshSource(
    source.id,
    source.revision,
    await parseM3U(replacement),
    {
      name: "Replacement",
      content: replacement,
      location: "replacement.m3u",
      hiddenGroupKeys: [rows[0].groupKey, "old-hidden"],
      checkResults: [{ streamUrl: replacementUrl, ok: false, observedAt: 990 }],
    },
  );
  const snapshot = await repository.getSourceDraftSnapshot(source.id);
  assert.equal(await repository.getSourceContent(source.id), replacement);
  assert.equal(saved.location, "replacement.m3u");
  assert.equal(saved.visibleChannelCount, 1);
  assert.equal(snapshot.channels[0].id, rows[0].id);
  assert.equal(snapshot.channels[0].favorite, true);
  assert.equal(snapshot.channels[0].lastPlayedAt, 1_000);
  assert.equal(snapshot.channels[0].checkFailureKind, "definite");
  assert.equal(snapshot.channels[1].visible, true);
  assert.equal(snapshot.channels[1].checkStatus, null);
  assert.deepEqual(
    snapshot.hiddenGroupKeys,
    [rows[0].groupKey, "old-hidden"].sort(),
  );
});

test("results outside the saved playlist reject both edit and replacement without partial writes", async (context) => {
  const { repository, source, rows, edit } = await fixture(context, "file");
  const before = await repository.getSourceDraftSnapshot(source.id);
  const checkResults = [
    {
      streamUrl: "https://example.com/not-in-draft.m3u8",
      ok: false,
      observedAt: 990,
    },
  ];
  await assert.rejects(
    edit({ name: "Wrong", hiddenGroupKeys: [rows[0].groupKey], checkResults }),
    { code: "invalid_input" },
  );
  const replacement = body.replace(
    firstUrl,
    "https://example.com/changed.m3u8",
  );
  await assert.rejects(
    repository.refreshSource(
      source.id,
      source.revision,
      await parseM3U(replacement),
      {
        name: "Wrong",
        location: "new.m3u",
        content: replacement,
        hiddenGroupKeys: [rows[0].groupKey],
        checkResults: [{ streamUrl: firstUrl, ok: true, observedAt: 990 }],
      },
    ),
    { code: "invalid_input" },
  );
  assert.deepEqual(await repository.getSourceDraftSnapshot(source.id), before);
  assert.equal(await repository.getSourceContent(source.id), body);
});

test("check write failure rolls back every earlier source and result write", async (context) => {
  const { repository, source, rows, edit, setHook } = await fixture(context);
  const before = await repository.getSourceDraftSnapshot(source.id);
  let writes = 0;
  setHook((sql) => {
    if (sql.startsWith("UPDATE channels SET checkStatus") && ++writes === 2)
      throw Error("disk full");
  });
  await assert.rejects(
    edit({
      name: "Not saved",
      hiddenGroupKeys: [rows[0].groupKey],
      checkResults: [
        { streamUrl: firstUrl, ok: false, observedAt: 990 },
        { streamUrl: secondUrl, ok: true, observedAt: 990 },
      ],
    }),
    /disk full/,
  );
  assert.equal(writes, 2);
  assert.deepEqual(await repository.getSourceDraftSnapshot(source.id), before);
  assert.deepEqual(await repository.getCheckResults([firstUrl, secondUrl]), []);
});

test("stale revisions and cancellation during commit cannot persist playlist or result changes", async (context) => {
  const { repository, source, rows, edit, setHook } = await fixture(context);
  await edit({ name: "Current" });
  await assert.rejects(
    edit({
      name: "Stale",
      checkResults: [{ streamUrl: firstUrl, ok: false, observedAt: 990 }],
    }),
    { code: "stale_refresh" },
  );
  const before = await repository.getSourceDraftSnapshot(source.id);
  const token = await repository.beginRefresh(source.id);
  setHook((sql) => {
    if (sql.startsWith("UPDATE channels SET checkStatus"))
      repository.cancelRefresh(source.id);
  });
  await assert.rejects(
    repository.refreshSource(source.id, token.revision, await parseM3U(body), {
      generation: token.generation,
      name: "Canceled",
      hiddenGroupKeys: [rows[0].groupKey],
      checkResults: [{ streamUrl: firstUrl, ok: false, observedAt: 990 }],
    }),
    { code: "stale_refresh" },
  );
  assert.deepEqual(await repository.getSourceDraftSnapshot(source.id), before);
});

test("URL evidence preserves observation order, success priority and definite versus unknown across imports", async (context) => {
  const { repository, source, rows } = await fixture(context);
  const observe = (extra) =>
    repository.saveCheckResults([
      { channelId: rows[0].id, streamUrl: firstUrl, ...extra },
    ]);
  await observe({ ok: false, observedAt: 900 });
  assert.equal(
    (await repository.getCheckResults([firstUrl]))[0].failureKind,
    "unknown",
  );
  let current = await repository.getSource(source.id);
  await repository.saveSourceEdit(source.id, {
    name: current.name,
    expectedRevision: current.revision,
    hiddenGroupKeys: [],
    checkResults: [{ streamUrl: firstUrl, ok: false, observedAt: 900 }],
  });
  await observe({ ok: false, observedAt: 900 });
  assert.equal(
    (await repository.getCheckResults([firstUrl]))[0].failureKind,
    "definite",
  );
  await observe({ ok: true, observedAt: 950 });
  current = await repository.getSource(source.id);
  await repository.saveSourceEdit(source.id, {
    name: current.name,
    expectedRevision: current.revision,
    hiddenGroupKeys: [],
    checkResults: [{ streamUrl: firstUrl, ok: false, observedAt: 940 }],
  });
  assert.equal(
    (await repository.getCheckResults([firstUrl]))[0].checkStatus,
    "ok",
  );
  await observe({ ok: false, observedAt: 950, failureKind: "definite" });
  assert.equal(
    (await repository.getCheckResults([firstUrl]))[0].checkStatus,
    "ok",
  );
  await observe({ ok: false, observedAt: 980, failureKind: "definite" });
  const added = await repository.importSource({
    name: "Same URL",
    kind: "url",
    location: "https://example.com/other.m3u",
    preview: await parseM3U(`#EXTM3U\n#EXTINF:-1,Other identity\n${firstUrl}`),
  });
  const inherited = (await repository.getSourceDraftSnapshot(added.id))
    .channels[0];
  assert.equal(inherited.checkFailureKind, "definite");
  assert.equal(inherited.checkedAt, 980);
});

test("malformed draft results cannot save and queued result objects are copied before callers mutate them", async (context) => {
  const { repository, source, edit, setHook } = await fixture(context);
  for (const result of [
    { streamUrl: firstUrl, ok: "false", observedAt: 990 },
    { streamUrl: firstUrl, ok: false, observedAt: -1 },
    { streamUrl: "http://127.0.0.1/private", ok: false, observedAt: 990 },
    { streamUrl: firstUrl, ok: false, observedAt: 990, languages: [null] },
  ])
    await assert.rejects(edit({ name: "Invalid", checkResults: [result] }));
  assert.equal(
    (await repository.getSource(source.id)).revision,
    source.revision,
  );
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  setHook((sql) => (sql.startsWith("INSERT INTO settings") ? gate : undefined));
  const blocking = repository.setSetting("draft-test", true);
  const result = { streamUrl: firstUrl, ok: false, observedAt: 990 };
  const saving = edit({ checkResults: [result] });
  result.streamUrl = "https://example.com/not-in-draft.m3u8";
  result.ok = true;
  release();
  await blocking;
  await saving;
  assert.equal(
    (await repository.getCheckResults([firstUrl]))[0].failureKind,
    "definite",
  );
});

test("a newer unconfirmed result replaces the old failure on reopen and a late failed probe cannot restore it", async (context) => {
  const { repository, source, rows, edit, setNow } = await fixture(context);
  const saved = await edit({
    checkResults: [firstUrl, secondUrl].map((streamUrl) => ({
      streamUrl,
      observedAt: 999,
      ok: false,
      failureKind: "definite",
    })),
  });
  const {
    isChannelUnavailable,
  } = require("../src/domain/channelAvailability.ts");
  const [failed] = await repository.listChannels({ search: "Alpha" });
  assert.equal(isChannelUnavailable(failed, 1_000), true);
  setNow(1200);
  await repository.saveSourceEdit(source.id, {
    name: source.name,
    expectedRevision: saved.revision,
    hiddenGroupKeys: [],
    checkResults: [
      {
        streamUrl: firstUrl,
        ok: false,
        failureKind: "unknown",
        observedAt: 1100,
      },
    ],
  });
  await repository.saveCheckResults([
    {
      channelId: rows[0].id,
      streamUrl: firstUrl,
      ok: false,
      failureKind: "definite",
      observedAt: 1050,
    },
  ]);
  const [stored] = await repository.getCheckResults([firstUrl]);
  assert.deepEqual(
    { ...stored },
    {
      streamUrl: firstUrl,
      checkStatus: null,
      checkedAt: 1100,
      failureKind: "unknown",
    },
  );
  const [reopened] = await repository.listChannels({ search: "Alpha" });
  assert.equal(isChannelUnavailable(reopened, 1200), false);
});

test("saving source settings preserves hidden channels and rejects stale changes", async (context) => {
  const { repository, source, rows, edit } = await fixture(context);
  const hidden = [rows[0].groupKey];
  const saved = await edit({ hiddenGroupKeys: hidden });
  await repository.saveSourceSettings(
    source.id,
    "  Updated  ",
    saved.revision,
    false,
  );
  const snapshot = await repository.getSourceDraftSnapshot(source.id);
  assert.equal(snapshot.source.name, "Updated");
  assert.equal(snapshot.source.enabled, false);
  assert.equal(snapshot.source.revision, saved.revision + 1);
  assert.deepEqual(snapshot.hiddenGroupKeys, hidden);
  await assert.rejects(
    repository.saveSourceSettings(source.id, "Stale", saved.revision, true),
    { code: "stale_refresh" },
  );
  assert.deepEqual(await repository.getSourceDraftSnapshot(source.id), snapshot);
  await repository.renameSource(source.id, "After", snapshot.source.revision);
  assert.equal((await repository.getSource(source.id)).enabled, false);
});

test("a disabled subscription changes name, URL and enabled state together only on successful replacement", async (context) => {
  const { repository } = await fixture(context);
  const preview = await parseM3U(body);
  const source = await repository.importSource({
    name: "Disabled",
    kind: "url",
    location: "https://example.com/disabled.m3u",
    enabled: false,
    preview,
  });
  assert.equal(source.enabled, false);
  const before = await repository.getSourceDraftSnapshot(source.id);
  const options = {
    name: "New subscription",
    location: "https://example.com/next.m3u",
    enabled: true,
  };
  const replace = (playlist, extra = {}) =>
    repository.refreshSource(source.id, source.revision, playlist, {
      ...options,
      ...extra,
    });
  await assert.rejects(replace({ ...preview, channels: [] }), {
    code: "empty_import",
  });
  await assert.rejects(
    replace(preview, {
      checkResults: [
        { streamUrl: "https://example.com/missing", ok: true, observedAt: 990 },
      ],
    }),
    { code: "invalid_input" },
  );
  assert.deepEqual(await repository.getSourceDraftSnapshot(source.id), before);
  const next = await replace(preview);
  assert.equal(next.enabled, true);
  assert.equal(next.name, options.name);
  assert.equal(next.location, options.location);
  assert.equal(next.revision, source.revision + 1);
});
