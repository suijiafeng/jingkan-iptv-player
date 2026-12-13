const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { channelGroupKey } = require("../src/domain/channelSources.ts");
const {
  sourceDraftChannels,
} = require("../src/features/source/sourceChannelSelection.ts");
const {
  checkSourceDraft,
  sourceDraftStatuses,
  SourceDraftCheckCache,
  SOURCE_DRAFT_CACHE_TTL_MS,
  SOURCE_DRAFT_UNKNOWN_TTL_MS,
  SOURCE_DRAFT_STORED_OK_TTL_MS,
  SOURCE_DRAFT_STORED_FAILURE_TTL_MS,
} = require("../src/features/source/sourceDraftCheck.ts");

const good = { ok: true, languages: ["zho"] };
const bad = { ok: false, failureKind: "definite" };
const unknown = { ok: false, failureKind: "unknown" };
const row = (streamUrl, extras = {}) => ({
  identityKey: `url:${streamUrl}`,
  name: streamUrl,
  groupName: "新闻",
  tvgId: null,
  streamUrl,
  ...extras,
});
const group = (groupKey, urls) => ({
  groupKey,
  name: groupKey,
  groupName: "新闻",
  variants: urls.map((url) => row(url)),
});
const signal = () => new AbortController().signal;
const tick = () => new Promise(setImmediate);

test("draft grouping retains raw stored identities and derives preview identities exactly as the repository does", () => {
  const rows = [
    row("hd", { name: "中央", tvgId: "CCTV1.cn@HD" }),
    row("sd", { name: "中央标清", tvgId: "CCTV1.cn@SD" }),
    row("custom", { tvgId: "local", identityKey: "id:local" }),
    row("saved", { groupKey: "saved-raw-key", active: false, visible: false }),
    row("same-name", { name: "中央" }),
  ];
  const channels = sourceDraftChannels("source-one", rows);
  assert.deepEqual(
    channels.map((channel) => channel.groupKey),
    [
      "iptv:cctv1.cn",
      "source:source-one:tvg:local",
      "saved-raw-key",
      "url:same-name",
    ],
  );
  assert.deepEqual(channels[0].variants, rows.slice(0, 2));
  assert.equal(channels[0].name, "中央");
  assert.equal(
    channels[1].groupKey,
    channelGroupKey("source-one", rows[2].identityKey, rows[2].tvgId),
  );
  assert.equal(
    sourceDraftChannels("source-two", [rows[2]])[0].groupKey,
    "source:source-two:tvg:local",
  );
  assert.equal(rows[0].groupKey, undefined);
  assert.equal(rows[3].active, false);
});

test("draft checks deduplicate shared URLs, bound concurrency and require every route to fail definitively", async () => {
  const channels = [
    group("backup", ["bad", "good", "good"]),
    group("shared", ["good"]),
    group("failed", ["bad", "bad-two"]),
    group("uncertain", ["bad", "unknown"]),
    group("legacy-bool", ["false"]),
    group("thrown", ["exception"]),
  ];
  let active = 0;
  let peak = 0;
  const calls = [];
  const updates = [];
  const progress = [];
  const observed = [];
  const summary = await checkSourceDraft(channels, {
    signal: signal(),
    concurrency: 2,
    now: () => 100,
    check: async (url) => {
      calls.push(url);
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      if (url === "exception") throw new Error("network failed");
      return { bad, "bad-two": bad, good, unknown, false: false }[url];
    },
    onResult: (key, status) => updates.push([key, status]),
    onObservation: (result) => observed.push(result),
    onProgress: (done, total) => progress.push([done, total]),
  });
  assert.equal(peak, 2);
  assert.equal(calls.length, 6);
  assert.equal(new Set(calls).size, calls.length);
  assert.deepEqual(Object.fromEntries(summary.statuses), {
    backup: "available",
    shared: "available",
    failed: "unavailable",
    uncertain: "unknown",
    "legacy-bool": "unknown",
    thrown: "unknown",
  });
  assert.equal(
    updates.some(
      ([key, status]) => key === "backup" && status === "unavailable",
    ),
    false,
  );
  assert.equal(observed.length, calls.length);
  assert.deepEqual(
    observed.find((result) => result.streamUrl === "good").languages,
    ["zho"],
  );
  assert.equal(
    observed.find((result) => result.streamUrl === "exception").failureKind,
    "unknown",
  );
  assert.equal(
    observed.find((result) => result.streamUrl === "false").failureKind,
    "unknown",
  );
  assert.deepEqual(progress.at(-1), [6, 6]);
  assert.equal(summary.stopped, false);
});

test("initial display reuses recent persisted evidence without upgrading old unreachable or future timestamps", () => {
  const now = SOURCE_DRAFT_STORED_OK_TTL_MS * 2;
  const channels = [
    group("ok", ["ok"]),
    group("failed", ["bad", "bad-two"]),
    group("legacy", ["legacy"]),
    group("uncertain", ["bad", "legacy"]),
    group("expired", ["old"]),
    group("future", ["future"]),
  ];
  const stored = [
    {
      streamUrl: "ok",
      checkStatus: "ok",
      checkedAt: now - SOURCE_DRAFT_STORED_OK_TTL_MS + 1,
    },
    ...["bad", "bad-two"].map((url) => ({
      streamUrl: url,
      checkStatus: "unreachable",
      failureKind: "definite",
      checkedAt: now - SOURCE_DRAFT_STORED_FAILURE_TTL_MS + 1,
    })),
    { streamUrl: "legacy", checkStatus: "unreachable", checkedAt: now },
    {
      streamUrl: "old",
      checkStatus: "ok",
      checkedAt: now - SOURCE_DRAFT_STORED_OK_TTL_MS,
    },
    { streamUrl: "future", checkStatus: "ok", checkedAt: now + 1 },
  ];
  assert.deepEqual(
    Object.fromEntries(sourceDraftStatuses(channels, stored, now)),
    {
      ok: "available",
      failed: "unavailable",
      legacy: "unknown",
      uncertain: "unknown",
      expired: "unknown",
      future: "unknown",
    },
  );
});

test("active checks recheck older stored results and only briefly reuse unknown URL observations", async () => {
  let now = 10_000_000;
  const cache = new SourceDraftCheckCache();
  const channels = [
    group("old-ok", ["old-ok"]),
    group("fresh", ["fresh"]),
    group("legacy", ["legacy"]),
    group("temporary", ["temporary"]),
  ];
  const stored = [
    { streamUrl: "old-ok", checkStatus: "ok", checkedAt: now - 60 * 60_000 },
    {
      streamUrl: "fresh",
      checkStatus: "unreachable",
      failureKind: "definite",
      checkedAt: now - 1,
    },
    { streamUrl: "legacy", checkStatus: "unreachable", checkedAt: now },
  ];
  const calls = [];
  const run = () =>
    checkSourceDraft(channels, {
      signal: signal(),
      cache,
      stored,
      now: () => now,
      check: async (url) => {
        calls.push(url);
        return url === "temporary" ? unknown : good;
      },
    });
  assert.equal(
    sourceDraftStatuses(channels, stored, now).get("old-ok"),
    "available",
  );
  const first = await run();
  assert.deepEqual(calls, ["old-ok", "legacy", "temporary"]);
  assert.equal(first.statuses.get("fresh"), "unavailable");
  await run();
  assert.equal(calls.length, 3);
  now += SOURCE_DRAFT_UNKNOWN_TTL_MS;
  await run();
  assert.deepEqual(calls, ["old-ok", "legacy", "temporary", "temporary"]);
  now += SOURCE_DRAFT_CACHE_TTL_MS;
  await run();
  assert.equal(calls.filter((url) => url === "fresh").length, 1);
  assert.equal(calls.filter((url) => url === "old-ok").length, 2);
});

test("stopping on a completed observation returns immediately and rejects late non-abortable results", async () => {
  const cache = new SourceDraftCheckCache();
  const controller = new AbortController();
  const pending = new Map();
  const observations = [];
  const scan = checkSourceDraft(
    [group("one", ["good"]), group("two", ["late"])],
    {
      signal: controller.signal,
      cache,
      concurrency: 2,
      now: () => 100,
      check: (url) => new Promise((resolve) => pending.set(url, resolve)),
      onObservation: (result) => {
        observations.push(result);
        controller.abort();
      },
    },
  );
  await tick();
  assert.equal(pending.size, 2);
  pending.get("good")(good);
  const result = await scan;
  assert.equal(result.stopped, true);
  assert.deepEqual(
    result.results.map((entry) => entry.streamUrl),
    ["good"],
  );
  assert.equal(result.statuses.get("one"), "available");
  pending.get("late")(bad);
  await tick();
  assert.equal(observations.length, 1);
  assert.equal(cache.get("late", 100), undefined);
  let calls = 0;
  const retry = await checkSourceDraft([group("two", ["late"])], {
    signal: signal(),
    cache,
    now: () => 100,
    check: async () => {
      calls++;
      return bad;
    },
  });
  assert.equal(calls, 1);
  assert.equal(retry.statuses.get("two"), "unavailable");
});

test("abort before the first request starts performs no probes or callbacks", async () => {
  const controller = new AbortController();
  let calls = 0;
  const scan = checkSourceDraft([group("one", ["url"])], {
    signal: controller.signal,
    check: async () => {
      calls++;
      return good;
    },
    onObservation: () => assert.fail("cancelled observation"),
  });
  controller.abort();
  const result = await scan;
  assert.equal(calls, 0);
  assert.deepEqual(result.results, []);
  assert.equal(result.stopped, true);
});

test("an earlier probe cannot replace newer shared URL success in the page cache", async () => {
  let now = 100;
  let resolveEarlier;
  const cache = new SourceDraftCheckCache();
  const channels = [group("one", ["shared"]), group("two", ["shared"])];
  const earlier = checkSourceDraft(channels, {
    signal: signal(),
    cache,
    now: () => now,
    check: () =>
      new Promise((resolve) => {
        resolveEarlier = resolve;
      }),
  });
  await tick();
  now++;
  await checkSourceDraft(channels, {
    signal: signal(),
    cache,
    now: () => now,
    check: async () => good,
  });
  resolveEarlier(bad);
  const result = await earlier;
  assert.equal(result.statuses.get("one"), "available");
  assert.equal(result.statuses.get("two"), "available");
  assert.equal(cache.get("shared", now).ok, true);
});

test("replacing a preview uses the newest unsaved URL result and does not revive older evidence after an unknown expires", () => {
  const channels = [group("one", ["route"])];
  const stored = [{ streamUrl: "route", checkStatus: "ok", checkedAt: 1_000 }];
  const freshFailure = [{ streamUrl: "route", observedAt: 2_000, ...bad }];
  assert.equal(
    sourceDraftStatuses(channels, stored, 3_000, freshFailure).get("one"),
    "unavailable",
  );
  const newerUnknown = [{ streamUrl: "route", observedAt: 2_100, ...unknown }];
  assert.equal(
    sourceDraftStatuses(channels, stored, 60_000, newerUnknown).get("one"),
    "unknown",
  );
});

test("新链接按地址统计线路，未确认不计入暂不可用", async () => {
  const { summarizeSourceCheck } = require("../src/features/source/sourceDraftCheck.ts");
  const check = await checkSourceDraft(
    [group("one", ["a", "b"]), group("two", ["a", "c"])],
    { signal: signal(), check: async (url) => ({a:good,b:bad,c:unknown})[url] },
  );
  assert.deepEqual(summarizeSourceCheck(check), {
    channels: 2, total: 3, available: 1, unavailable: 1, canReplace: true,
  });
  const failed = await checkSourceDraft([group("one", ["a"])], {
    signal: signal(), check: async () => bad,
  });
  assert.equal(summarizeSourceCheck(failed).canReplace, false);
});

test("停止新链接检测后，部分成功的结果不能替换原来源", async () => {
  const { summarizeSourceCheck } = require("../src/features/source/sourceDraftCheck.ts");
  const controller = new AbortController();
  const check = await checkSourceDraft([group("one", ["a", "b"])], {
    signal: controller.signal,
    concurrency: 1,
    check: async () => good,
    onProgress: (done) => { if (done === 1) controller.abort(); },
  });
  assert.equal(summarizeSourceCheck(check).available, 1);
  assert.equal(summarizeSourceCheck(check).canReplace, false);
});
