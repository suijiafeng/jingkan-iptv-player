const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { isOffline } = require("../src/features/player/playbackController.ts");
const {
  normalizeTvNetwork,
  readTvNetwork,
} = require("../src/features/tv/tvNetwork.ts");
const {
  applyTvPlaybackFailure,
} = require("../src/features/tv/tvPlaybackAvailability.ts");

const primary = {
  id: "primary",
  groupKey: "channel",
  streamUrl: "https://example.com/primary.m3u8",
  qualityRank: 576,
  sortIndex: 0,
};
const backup = {
  ...primary,
  id: "backup",
  streamUrl: "https://example.com/backup.m3u8",
  qualityRank: 720,
  sortIndex: 1,
};
const failure = (overrides = {}) =>
  applyTvPlaybackFailure({
    round: null,
    current: primary,
    sources: [primary, backup],
    failure: "network",
    autoFallback: true,
    sourceListKnown: true,
    ...overrides,
  });

test("TV 网络查询和监听只拦截明确离线，未知网络与查询异常允许实际请求", async () => {
  for (const [network, offline] of [
    [{ type: "UNKNOWN", isConnected: false }, false],
    [{ type: "NONE" }, true],
    [{ type: "WIFI", isConnected: false }, true],
    [{ type: "ETHERNET", isConnected: true, isInternetReachable: false }, false],
  ]) {
    assert.equal(isOffline(normalizeTvNetwork(network)), offline);
    assert.equal(isOffline(await readTvNetwork(async () => network)), offline);
  }
  const unknown = await readTvNetwork(async () => {
    throw new Error("network state unavailable");
  });
  assert.equal(isOffline(unknown), false);
});

test("关闭自动切源时，未试备用线路不能导致整个频道隐藏", () => {
  const result = failure({ autoFallback: false });
  assert.equal(result.next, null);
  assert.equal(result.round.autoSelected, null);
  assert.equal(result.unavailable, false);
  assert.equal(
    failure({ autoFallback: false, sources: [primary] }).unavailable,
    true,
  );
});

test("TV 已起播线路卡顿后切换备用线路，备用起播失败也不隐藏整台", () => {
  const stalled = failure({ failure: "timeout", played: true });
  assert.equal(stalled.next, backup);
  assert.equal(stalled.unavailable, false);
  const exhausted = failure({ round: stalled.round, current: backup });
  assert.equal(exhausted.next, null);
  assert.equal(exhausted.unavailable, false);
  assert.equal(
    failure({ failure: "timeout", played: true, sources: [primary] }).unavailable,
    false,
  );
});

test("只有完整线路列表中每条线路都实际失败，才报告频道不可用", () => {
  const first = failure();
  assert.equal(first.next, backup);
  assert.equal(first.unavailable, false);
  const exhausted = failure({
    round: first.round,
    current: backup,
    failure: "timeout",
  });
  assert.equal(exhausted.next, null);
  assert.equal(exhausted.unavailable, true);

  const copy = { ...backup, id: "copy" };
  assert.equal(
    failure({ round: exhausted.round, sources: [primary, backup, copy] })
      .unavailable,
    true,
  );
  const newRoute = {
    ...backup,
    id: "new-route",
    streamUrl: "https://example.com/new.m3u8",
  };
  assert.equal(
    failure({
      round: exhausted.round,
      sources: [primary, backup, newRoute],
    }).unavailable,
    false,
  );
});

test("结束、未知错误、离线与读取线路失败都不能成为整台失败证据", () => {
  const first = failure();
  for (const reason of ["ended", "unknown", "offline"]) {
    const result = failure({
      round: first.round,
      current: backup,
      failure: reason,
    });
    assert.deepEqual(result, {
      round: null,
      next: null,
      unavailable: false,
    });
  }
  assert.equal(
    failure({ sources: [primary], sourceListKnown: false }).unavailable,
    false,
  );
  assert.equal(failure({ sources: [] }).unavailable, false);
});
