const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  TvAvailability,
  TV_AVAILABILITY_TTL_MS,
  TV_AVAILABLE_TTL_MS,
  TV_UNKNOWN_PROBE_BACKOFF_MS,
  TV_AVAILABILITY_SETTLE_MS,
  TV_AVAILABILITY_RECHECK_MS,
} = require("../src/features/tv/tvAvailability.ts");

const unavailable = { ok: false, failureKind: "definite" };
const unknown = { ok: false, failureKind: "unknown" };
const available = { ok: true };

test("分类测速继续检测同频道的备用线路并复用计时缓存", async () => {
  const availability = new TvAvailability();
  const urls = ["primary", "backup"];
  const stations = urls.map((url) => channel("station", url));
  const calls = [];
  const scan = () =>
    availability.scan({
      channels: [stations[0]],
      signal: new AbortController().signal,
      measureResponse: true,
      listSources: async () => stations,
      probe: async (url) => {
        calls.push(url);
        return available;
      },
    });
  await scan();
  await scan();
  assert.deepEqual(calls, urls);
  for (const url of urls)
    assert.equal(typeof availability.routeEvidence(url).responseMs, "number");
});
const channel = (groupKey, streamUrl) => ({ groupKey, streamUrl });

test("频道列表只采用有效的整台检测结果，起播或到期后恢复", (context) => {
  context.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100 });
  const availability = new TvAvailability();
  const recovered = {
    ...channel("recovered", "recovered-url"),
    groupUnavailable: { observedAt: 95, expiresAt: 201 },
  };
  const unsubscribe = availability.subscribe(() => {});
  context.after(unsubscribe);
  availability.setSavedChannels([
    recovered,
    {
      ...channel("expiring", "expiring-url"),
      groupUnavailable: { observedAt: 99, expiresAt: 110 },
    },
    {
      ...channel("untested-backup", "bad-primary"),
      checkStatus: "unreachable",
      checkFailureKind: "definite",
      checkedAt: 99,
      groupUnavailable: null,
    },
  ]);
  assert.deepEqual([...availability.getUnavailableKeys()], [
    "recovered",
    "expiring",
  ]);
  availability.reportPlayback(recovered, false);
  assert.equal(availability.getUnavailableKeys().has("recovered"), true);
  availability.recordPlaybackSuccess(recovered);
  assert.deepEqual([...availability.getUnavailableKeys()], ["expiring"]);
  context.mock.timers.tick(11);
  assert.equal(availability.getUnavailableKeys().size, 0);
});

test("按 URL 跨分类复用，只有所有线路明确失败才标记频道", async () => {
  let now = 0;
  const availability = new TvAvailability(() => now);
  const sources = {
    dead: [channel("dead", "bad")],
    alternate: [channel("alternate", "bad"), channel("alternate", "good")],
    uncertain: [channel("uncertain", "bad"), channel("uncertain", "unknown")],
  };
  const calls = [];
  const scan = (names) =>
    availability.scan({
      channels: names.map((key) => sources[key][0]),
      signal: new AbortController().signal,
      listSources: async (key) => sources[key],
      probe: async (url) => {
        calls.push(url);
        return { bad: unavailable, good: available, unknown }[url];
      },
      onResult() {},
    });
  await scan(["dead", "alternate"]);
  await scan(["uncertain", "dead"]);
  assert.deepEqual(calls, ["bad", "good", "unknown"]);
  assert.deepEqual([...availability.unavailable().keys()], ["dead"]);
  now += TV_UNKNOWN_PROBE_BACKOFF_MS;
  await scan(["uncertain"]);
  assert.deepEqual(calls, ["bad", "good", "unknown", "unknown"]);
  now = TV_AVAILABILITY_TTL_MS;
  assert.equal(availability.unavailable().size, 0);
  await scan(["dead"]);
  assert.equal(calls.at(-1), "bad");
  availability.clear();
  assert.equal(availability.unavailable().size, 0);
});

test("取消的探测不写缓存，下一轮限制两路并发且继续检测", async () => {
  const availability = new TvAvailability();
  const abort = new AbortController();
  const channels = [
    channel("one", "one"),
    channel("two", "two"),
    channel("three", "three"),
  ];
  const pending = [];
  const calls = [];
  const results = [];
  const listSources = async (key) =>
    channels.filter((entry) => entry.groupKey === key);
  const first = availability.scan({
    channels,
    signal: abort.signal,
    listSources,
    probe: (url) =>
      new Promise((resolve) => {
        calls.push(url);
        pending.push(resolve);
      }),
    onResult: (key) => results.push(key),
  });
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["one", "two"]);
  abort.abort();
  pending.forEach((resolve) => resolve(unavailable));
  await first;
  assert.deepEqual(results, []);
  await availability.scan({
    channels,
    signal: new AbortController().signal,
    listSources,
    probe: async (url) => {
      calls.push(url);
      return unavailable;
    },
    onResult: (key) => results.push(key),
  });
  assert.deepEqual(calls, ["one", "two", "one", "two", "three"]);
  assert.deepEqual(results, ["one", "two", "three"]);
});

test("迟到的探测不得覆盖实际起播，确认离线只清除频道标记", async () => {
  const availability = new TvAvailability();
  const item = channel("current", "current");
  let resolveProbe;
  const results = [];
  const calls = [];
  const scan = (probe) =>
    availability.scan({
      channels: [item],
      signal: new AbortController().signal,
      listSources: async () => [item],
      probe,
      onResult: (key, expiry) => results.push([key, expiry]),
    });
  const task = scan(
    () =>
      new Promise((resolve) => {
        resolveProbe = resolve;
      }),
  );
  await new Promise(setImmediate);
  availability.recordPlaybackSuccess(item);
  resolveProbe(unavailable);
  await task;
  assert.deepEqual(results, []);
  assert.equal(availability.unavailable().size, 0);
  availability.reportPlayback(item, false);
  await scan(async (url) => {
    calls.push(url);
    return unavailable;
  });
  assert.deepEqual(calls, []);
  assert.deepEqual(results, [["current", undefined]]);

  availability.clear();
  availability.reportPlayback(item, true);
  assert.deepEqual([...availability.unavailable().keys()], ["current"]);
  availability.reportPlayback(item, false);
  await scan(async (url) => {
    calls.push(url);
    return unavailable;
  });
  assert.deepEqual(calls, ["current"]);
});

test("实际播放失败让旧地址结果和迟到的探测失效，不被未知结果清除", async () => {
  const availability = new TvAvailability();
  const primary = channel("current", "primary");
  const backup = channel("current", "backup");
  const calls = [];
  const scan = (probe) =>
    availability.scan({
      channels: [primary],
      signal: new AbortController().signal,
      listSources: async () => [primary, backup],
      async probe(url) {
        calls.push(url);
        return probe(url);
      },
    });
  availability.recordPlaybackSuccess(primary);
  await scan(() => available);
  assert.deepEqual(calls, []);
  availability.reportPlayback(primary, true);
  let resolveProbe;
  const task = scan(
    () =>
      new Promise((resolve) => {
        resolveProbe = resolve;
      }),
  );
  await new Promise(setImmediate);
  availability.reportPlayback(primary, true);
  resolveProbe(available);
  await task;
  assert.deepEqual(calls, ["primary"]);

  await scan(() => unknown);
  assert.deepEqual(calls, ["primary", "primary", "backup"]);
  assert.deepEqual([...availability.unavailable().keys()], ["current"]);
  availability.recordPlaybackSuccess(backup);
  assert.equal(availability.unavailable().size, 0);
});

test("同一地址实际起播后立即清除其他频道的旧标记", async () => {
  const availability = new TvAvailability();
  const first = channel("first", "shared");
  const second = channel("second", "shared");
  let calls = 0;
  const scan = () =>
    availability.scan({
      channels: [first, second],
      signal: new AbortController().signal,
      listSources: async (key) => [key === "first" ? first : second],
      probe: async () => {
        calls++;
        return unavailable;
      },
    });
  await scan();
  assert.equal(availability.unavailable().size, 2);
  availability.recordPlaybackSuccess(second);
  assert.equal(availability.unavailable().size, 0);
  await scan();
  assert.equal(calls, 1);
});

test("低频复查复用五分钟缓存，过期后重测并恢复已可达频道", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const availability = new TvAvailability(() => now);
  const item = channel("channel", "url");
  let calls = 0;
  const stop = availability.watch({
    channels: [item],
    listSources: async () => [item],
    probe: async () => (++calls === 1 ? unavailable : available),
  });
  context.after(stop);
  const advance = async (duration) => {
    now += duration;
    context.mock.timers.tick(duration);
    await new Promise(setImmediate);
  };
  await advance(TV_AVAILABILITY_SETTLE_MS);
  assert.equal(calls, 1);
  assert.deepEqual([...availability.unavailable().keys()], ["channel"]);
  for (let cycle = 1; cycle < 5; cycle++) {
    await advance(TV_AVAILABILITY_RECHECK_MS);
    assert.equal(calls, 1);
  }
  await advance(TV_AVAILABILITY_RECHECK_MS);
  assert.equal(calls, 2);
  assert.equal(availability.unavailable().size, 0);
  stop();
  await advance(TV_AVAILABILITY_TTL_MS);
  assert.equal(calls, 2);
});

test("离开前取消复查会终止在途请求，迟到结果不写入缓存或安排下一轮", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const availability = new TvAvailability();
  const item = channel("channel", "url");
  let calls = 0;
  let signal;
  let finish;
  const stop = availability.watch({
    channels: [item],
    listSources: async () => [item],
    probe: (_url, currentSignal) => {
      calls++;
      signal = currentSignal;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  context.after(stop);
  context.mock.timers.tick(TV_AVAILABILITY_SETTLE_MS);
  await new Promise(setImmediate);
  assert.equal(calls, 1);
  stop();
  assert.equal(signal.aborted, true);
  finish(unavailable);
  await new Promise(setImmediate);
  context.mock.timers.tick(2 * TV_AVAILABILITY_RECHECK_MS);
  await new Promise(setImmediate);
  assert.equal(calls, 1);
  assert.equal(availability.unavailable().size, 0);

  await availability.scan({
    channels: [item],
    signal: new AbortController().signal,
    listSources: async () => [item],
    probe: async () => {
      calls++;
      return available;
    },
  });
  assert.equal(calls, 2);
});

test("分类尚未稳定就取消时，不开始首次探测", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const availability = new TvAvailability();
  const item = channel("channel", "url");
  let calls = 0;
  const stop = availability.watch({
    channels: [item],
    listSources: async () => [item],
    probe: async () => {
      calls++;
      return available;
    },
  });
  stop();
  context.mock.timers.tick(TV_AVAILABILITY_RECHECK_MS);
  await new Promise(setImmediate);
  assert.equal(calls, 0);
});

test("已确认可用的电视线路在可用缓存窗口内跨轮询周期不重复探测", async () => {
  let now = 1000;
  const availability = new TvAvailability(() => now);
  const item = channel("channel", "url");
  let calls = 0;
  const scan = () =>
    availability.scan({
      channels: [item],
      signal: new AbortController().signal,
      measureResponse: true,
      listSources: async () => [item],
      probe: async () => {
        calls++;
        return available;
      },
    });
  await scan();
  assert.equal(calls, 1);
  assert.equal(availability.routeEvidence("url")?.checkedAt, 1000);
  now += TV_AVAILABILITY_TTL_MS;
  await scan();
  assert.equal(calls, 1);
  now = 1000 + TV_AVAILABLE_TTL_MS;
  await scan();
  assert.equal(calls, 2);
});
