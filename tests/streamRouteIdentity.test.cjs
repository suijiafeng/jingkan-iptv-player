const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { uniqueStreams } = require("../src/domain/channelSources.ts");
const {
  advanceRound,
  shouldPenalizeRoute,
} = require("../src/features/player/sourceFailover.ts");

test("起播超时降低线路优先级，已起播后的卡顿和未知错误不扣分", () => {
  assert.equal(shouldPenalizeRoute("timeout"), true);
  assert.equal(shouldPenalizeRoute("timeout", true), false);
  assert.equal(shouldPenalizeRoute("unknown"), false);
  assert.equal(shouldPenalizeRoute("network"), true);
  assert.equal(shouldPenalizeRoute("media"), true);
});

test("同一频道规范化地址后保留当前行，保留不同签名、参数顺序、路径和媒体片段", () => {
  const primary = "https://example.com/Live?token=A&quality=HD";
  const distinct = [
    primary.replace("token=A", "token=B"),
    primary.replace("quality=HD", "quality=SD"),
    primary.replace("token=A&quality=HD", "quality=HD&token=A"),
    primary.replace("/Live", "/live"),
    primary + "#t=15",
    primary.replace("https:", "http:"),
  ];
  const urls = [
    primary,
    primary.replace("example.com", "EXAMPLE.COM:443") + "#",
    primary + "#,https://example.com/alt",
    primary + "#rtmp://example.com/alt",
    ...distinct,
  ];
  const rows = urls.map((streamUrl, index) => ({
    streamUrl,
    id: String(index),
    groupKey: "one",
    sortIndex: index,
  }));
  assert.deepEqual(uniqueStreams(rows, "1"), [rows[1], ...rows.slice(4)]);
  const first = advanceRound(null, rows[0], rows, "timeout");
  assert.equal(first.next, rows[4]);
  const changed = advanceRound(
    first.round,
    rows[4],
    [rows[1], rows[4], rows[5]],
    "network",
  );
  assert.equal(changed.next, rows[5]);
});

test("记住可播线路，测速不会改变线路编号或覆盖上次选择", () => {
  const { preferredRoute, displayRoutes } = require("../src/features/player/sourceFailover.ts");
  const now = 100_000_000;
  const slow = { id: "b", sortIndex: 1, lastPlayableAt: 1000, responseMs: 900, responseMeasuredAt: now };
  const fast = { id: "a", sortIndex: 0, responseMs: 80, responseMeasuredAt: now };
  const routes = displayRoutes([slow, fast]);
  assert.equal(preferredRoute(routes, now), slow);
  assert.deepEqual(routes, [fast, slow]);
  assert.equal(preferredRoute([{ ...slow, lastPlaybackFailureAt: now }, fast], now), fast);
  assert.equal(preferredRoute([{ ...slow, lastPlayableAt: null }, fast], now), fast);
});
