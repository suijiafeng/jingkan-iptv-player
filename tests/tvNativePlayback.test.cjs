const assert = require("node:assert/strict");
const Module = require("node:module");
const { test } = require("node:test");
require("./register.cjs");
const { TvNativePlayback } = require("../src/features/tv/tvNativePlayback.ts");

const flush = () => new Promise(setImmediate);

function loadFormatCache() {
  const load = Module._load;
  Module._load = function (request, ...args) {
    if (request === "expo/fetch") return {};
    return load.call(this, request, ...args);
  };
  try {
    return require("../src/features/player/streamFormat.ts")
      .createStreamFormatCache;
  } finally {
    Module._load = load;
  }
}

function fixture({ setupError } = {}) {
  const listeners = new Map();
  const loads = [];
  const surfaces = [];
  const failures = [];
  const frames = [];
  const invalidated = [];
  const diagnostics = [];
  let created = 0;
  let plays = 0;
  let releaseCount = 0;
  const player = {
    status: "idle",
    playing: false,
    addListener(event, listener) {
      listeners.set(event, listener);
      return {
        remove: () => {
          if (listeners.get(event) === listener) listeners.delete(event);
        },
      };
    },
    replaceAsync(source) {
      const pending = Promise.withResolvers();
      loads.push({ source, finish: pending.resolve, fail: pending.reject });
      if (!source) pending.resolve();
      return pending.promise;
    },
    play() {
      plays++;
    },
    pause() {},
    release() {
      releaseCount++;
    },
  };
  const playback = new TvNativePlayback(
    () => {
      created++;
      if (setupError) throw setupError;
      return player;
    },
    {
      resolve: async () => "hls",
      invalidate: (uri) => invalidated.push(uri),
    },
    (surface) => {
      if (surface) {
        surfaces.push(surface);
        surface.play();
      }
    },
  );
  function start(channelId, uri = "https://example.com/live") {
    return playback.start({
      channelId,
      title: channelId,
      uri,
      attemptId: 1,
      controller: {
        isCurrentAttempt: () => true,
        diagnostic: (event, _attempt, detail) => diagnostics.push([event, detail]),
        nativeFirstFrame: () => frames.push(channelId),
        nativeStatus: (_attempt, status, failure) => {
          if (status === "error") failures.push([channelId, failure]);
        },
      },
    });
  }
  const emit = (event, payload) => listeners.get(event)?.(payload);
  const confirm = async (load) => {
    emit("sourceChange", { source: load.source });
    load.finish();
    await flush();
  };
  return {
    start,
    confirm,
    emit,
    playback,
    player,
    loads,
    surfaces,
    frames,
    failures,
    invalidated,
    diagnostics,
    counts: () => ({ created, plays, releaseCount }),
  };
}

test("TV reuses its player while retrying the same address and rejects stale native events", async () => {
  const f = fixture();
  f.start("first");
  await flush();
  const first = f.loads[0];
  await f.confirm(first);
  f.surfaces[0].firstFrame();

  f.start("retry");
  await flush();
  assert.equal(f.loads[1].source, null);
  const retry = f.loads[2];
  assert.equal(retry.source.uri, first.source.uri);
  assert.notEqual(retry.source.metadata.artist, first.source.metadata.artist);

  f.player.status = "error";
  f.emit("sourceChange", { source: first.source });
  f.emit("statusChange", { status: "error", error: { message: "Source error" } });
  retry.finish();
  await flush();
  assert.equal(f.surfaces.length, 1);
  assert.deepEqual(f.failures, []);

  f.player.status = "readyToPlay";
  f.emit("sourceChange", { source: retry.source });
  f.surfaces[0].firstFrame();
  f.surfaces[1].firstFrame();
  f.surfaces[1].firstFrame();
  assert.deepEqual(f.frames, ["first", "retry"]);
  assert.deepEqual(f.counts(), { created: 1, plays: 2, releaseCount: 0 });
  f.playback.dispose();
  assert.deepEqual(f.counts(), { created: 1, plays: 2, releaseCount: 1 });
});

test("TV skips superseded source loads and recovers after replacement rejects", async () => {
  const f = fixture();
  f.start("first", "https://example.com/first");
  await flush();
  const first = f.loads[0];
  f.start("skipped", "https://example.com/skipped");
  f.start("current", "https://example.com/current");
  await f.confirm(first);
  assert.deepEqual(f.loads.map(({ source }) => source?.uri), [
    "https://example.com/first",
    undefined,
    "https://example.com/current",
  ]);
  f.loads[2].fail(new Error("UnrecognizedInputFormat"));
  await flush();
  assert.deepEqual(f.failures, [["current", "media"]]);
  assert.deepEqual(f.invalidated, ["https://example.com/current"]);
  assert.equal(f.surfaces.length, 0);

  f.start("backup", "https://example.com/backup");
  await flush();
  await f.confirm(f.loads.at(-1));
  assert.deepEqual(f.counts(), { created: 1, plays: 1, releaseCount: 0 });
  f.playback.dispose();
});

test("TV classifies an early HTTP error only after confirming the replacement", async () => {
  const f = fixture();
  f.start("current");
  await flush();
  const load = f.loads[0];
  f.player.status = "error";
  f.emit("statusChange", {
    status: "error",
    error: { message: "Response code: 503" },
  });
  f.emit("sourceChange", { source: load.source });
  assert.deepEqual(f.failures, []);
  assert.ok(!f.diagnostics.some(([event]) => event === "player_http_error"));

  load.finish();
  await flush();
  assert.deepEqual(f.failures, [["current", "network"]]);
  assert.deepEqual(
    f.diagnostics.filter(([event]) => event === "player_http_error"),
    [["player_http_error", "503"]],
  );
  f.playback.dispose();
});

test("TV clears the early error if the native player transitions before confirming the replacement", async () => {
  const f = fixture();
  f.start("current");
  await flush();
  const load = f.loads[0];
  f.player.status = "error";
  f.emit("statusChange", {
    status: "error",
    error: { message: "Response code: 503" },
  });
  f.player.status = "loading";
  f.emit("statusChange", { status: "loading" });
  f.player.status = "error";
  await f.confirm(load);
  assert.deepEqual(f.failures, [["current", "unknown"]]);
  assert.ok(!f.diagnostics.some(([event]) => event === "player_http_error"));
  f.playback.dispose();
});

test("TV treats a player constructor failure as a local setup error", async () => {
  const f = fixture({ setupError: new Error("Unable to connect to the video service") });
  f.start("current");
  await flush();
  assert.deepEqual(f.failures, [["current", "unknown"]]);
  assert.deepEqual(f.loads, []);
  assert.deepEqual(f.invalidated, []);
  assert.ok(f.diagnostics.some(([event]) => event === "player_setup_failed"));
  f.playback.dispose();
});

test("TV format cache keeps only confirmed results and expires or invalidates them", async () => {
  let now = 0;
  let probes = 0;
  const createCache = loadFormatCache();
  const cache = createCache(async (uri) => {
    probes++;
    return uri.endsWith("/unknown") ? "auto" : "hls";
  }, () => now);
  const abort = new AbortController();
  const signal = new AbortController().signal;
  const url = "https://example.com/live";
  const unknown = "https://example.com/unknown";

  assert.equal(await cache.resolve(url + ".m3u8", signal), "hls");
  assert.equal(probes, 0);
  assert.equal(await cache.resolve(url, signal), "hls");
  assert.equal(await cache.resolve(url, signal), "hls");
  assert.equal(probes, 1);
  now += 10 * 60_000;
  assert.equal(await cache.resolve(url, signal), "hls");
  cache.invalidate(url);
  const cancelled = cache.resolve(url, abort.signal);
  abort.abort();
  await cancelled;
  assert.equal(await cache.resolve(url, signal), "hls");
  await cache.resolve(unknown, signal);
  await cache.resolve(unknown, signal);
  assert.equal(probes, 6);
});
