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
  const playbackFixture = fixture();
  playbackFixture.start("first");
  await flush();
  const first = playbackFixture.loads[0];
  await playbackFixture.confirm(first);
  playbackFixture.surfaces[0].firstFrame();

  playbackFixture.start("retry");
  await flush();
  assert.equal(playbackFixture.loads[1].source, null);
  const retry = playbackFixture.loads[2];
  assert.equal(retry.source.uri, first.source.uri);
  assert.notEqual(retry.source.metadata.artist, first.source.metadata.artist);

  playbackFixture.player.status = "error";
  playbackFixture.emit("sourceChange", { source: first.source });
  playbackFixture.emit("statusChange", { status: "error", error: { message: "Source error" } });
  retry.finish();
  await flush();
  assert.equal(playbackFixture.surfaces.length, 1);
  assert.deepEqual(playbackFixture.failures, []);

  playbackFixture.player.status = "readyToPlay";
  playbackFixture.emit("sourceChange", { source: retry.source });
  playbackFixture.surfaces[0].firstFrame();
  playbackFixture.surfaces[1].firstFrame();
  playbackFixture.surfaces[1].firstFrame();
  assert.deepEqual(playbackFixture.frames, ["first", "retry"]);
  assert.deepEqual(playbackFixture.counts(), { created: 1, plays: 2, releaseCount: 0 });
  playbackFixture.playback.dispose();
  assert.deepEqual(playbackFixture.counts(), { created: 1, plays: 2, releaseCount: 1 });
});

test("TV skips superseded source loads and recovers after replacement rejects", async () => {
  const playbackFixture = fixture();
  playbackFixture.start("first", "https://example.com/first");
  await flush();
  const first = playbackFixture.loads[0];
  playbackFixture.start("skipped", "https://example.com/skipped");
  playbackFixture.start("current", "https://example.com/current");
  await playbackFixture.confirm(first);
  assert.deepEqual(playbackFixture.loads.map(({ source }) => source?.uri), [
    "https://example.com/first",
    undefined,
    "https://example.com/current",
  ]);
  playbackFixture.loads[2].fail(new Error("UnrecognizedInputFormat"));
  await flush();
  assert.deepEqual(playbackFixture.failures, [["current", "media"]]);
  assert.deepEqual(playbackFixture.invalidated, ["https://example.com/current"]);
  assert.equal(playbackFixture.surfaces.length, 0);

  playbackFixture.start("backup", "https://example.com/backup");
  await flush();
  await playbackFixture.confirm(playbackFixture.loads.at(-1));
  assert.deepEqual(playbackFixture.counts(), { created: 1, plays: 1, releaseCount: 0 });
  playbackFixture.playback.dispose();
});

test("TV classifies an early HTTP error only after confirming the replacement", async () => {
  const playbackFixture = fixture();
  playbackFixture.start("current");
  await flush();
  const load = playbackFixture.loads[0];
  playbackFixture.player.status = "error";
  playbackFixture.emit("statusChange", {
    status: "error",
    error: { message: "Response code: 503" },
  });
  playbackFixture.emit("sourceChange", { source: load.source });
  assert.deepEqual(playbackFixture.failures, []);
  assert.ok(!playbackFixture.diagnostics.some(([event]) => event === "player_http_error"));

  load.finish();
  await flush();
  assert.deepEqual(playbackFixture.failures, [["current", "network"]]);
  assert.deepEqual(
    playbackFixture.diagnostics.filter(([event]) => event === "player_http_error"),
    [["player_http_error", "503"]],
  );
  playbackFixture.playback.dispose();
});

test("TV clears the early error if the native player transitions before confirming the replacement", async () => {
  const playbackFixture = fixture();
  playbackFixture.start("current");
  await flush();
  const load = playbackFixture.loads[0];
  playbackFixture.player.status = "error";
  playbackFixture.emit("statusChange", {
    status: "error",
    error: { message: "Response code: 503" },
  });
  playbackFixture.player.status = "loading";
  playbackFixture.emit("statusChange", { status: "loading" });
  playbackFixture.player.status = "error";
  await playbackFixture.confirm(load);
  assert.deepEqual(playbackFixture.failures, [["current", "unknown"]]);
  assert.ok(!playbackFixture.diagnostics.some(([event]) => event === "player_http_error"));
  playbackFixture.playback.dispose();
});

test("TV treats a player constructor failure as a local setup error", async () => {
  const playbackFixture = fixture({ setupError: new Error("Unable to connect to the video service") });
  playbackFixture.start("current");
  await flush();
  assert.deepEqual(playbackFixture.failures, [["current", "unknown"]]);
  assert.deepEqual(playbackFixture.loads, []);
  assert.deepEqual(playbackFixture.invalidated, []);
  assert.ok(playbackFixture.diagnostics.some(([event]) => event === "player_setup_failed"));
  playbackFixture.playback.dispose();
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

test("TV arms the native sleep deadline and avoids reconnecting after expiry", async () => {
  const playbackFixture = fixture();
  const deadlines = [];
  playbackFixture.player.setSleepTimerDeadline = (deadline) => deadlines.push(deadline);
  const deadline = Date.now() + 60_000;
  playbackFixture.playback.setSleepDeadline(deadline);
  playbackFixture.start("first");
  await flush();
  await playbackFixture.confirm(playbackFixture.loads[0]);
  assert.deepEqual(deadlines, [deadline]);

  playbackFixture.playback.setSleepDeadline(Date.now() - 1);
  playbackFixture.start("retry");
  await flush();
  assert.equal(playbackFixture.loads.filter(({ source }) => source).length, 1);
  assert.equal(playbackFixture.counts().plays, 1);
  playbackFixture.playback.dispose();
});
