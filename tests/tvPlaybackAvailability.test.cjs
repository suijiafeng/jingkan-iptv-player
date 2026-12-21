const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  applyTvPlaybackFailure,
} = require("../src/features/tv/tvPlaybackAvailability.ts");
const { permittedRoutes } = require("../src/features/player/playbackAccess.ts");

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

test("权限过滤的线路不参与换线，也不能当作整台不可用的证据", () => {
  const local = {
    ...primary,
    id: "local",
    streamUrl: "http://192.168.1.2/live",
    lastPlayableAt: Date.now(),
  };
  const allSources = [local, primary, backup];
  const sources = permittedRoutes(allSources, false);
  const first = failure({ sources, allSources });
  assert.equal(first.next, backup);
  const second = failure({
    sources,
    allSources,
    current: backup,
    round: first.round,
  });
  assert.equal(second.next, null);
  assert.equal(second.unavailable, false);
  assert.equal(second.round.triedUrls.includes(local.streamUrl), false);

  const final = failure({
    sources: permittedRoutes(allSources, true),
    allSources,
    current: local,
    round: second.round,
  });
  assert.equal(final.unavailable, true);
});
