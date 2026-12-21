const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  unavailableLast,
  visibleTvChannels,
  favoriteFocusAfterRemoval,
  indexTvChannelOrder,
  nextTvChannel,
  tvChannelCursor,
} = require("../src/features/tv/tvChannelOrder.ts");

test("unavailable channel sorting preserves each partition and leaves input untouched", () => {
  const firstUnavailable = { id: "a-old-route", groupKey: "a" };
  const firstAvailable = { id: "b" };
  const secondUnavailable = { id: "c-route", groupKey: "c" };
  const secondAvailable = { id: "d" };
  const channels = Object.freeze([
    firstUnavailable,
    firstAvailable,
    secondUnavailable,
    secondAvailable,
  ]);
  const unavailableKeys = new Set(["a", "c"]);

  assert.deepEqual(unavailableLast(channels, unavailableKeys), [
    firstAvailable,
    secondAvailable,
    firstUnavailable,
    secondUnavailable,
  ]);
  assert.deepEqual(channels, [
    firstUnavailable,
    firstAvailable,
    secondUnavailable,
    secondAvailable,
  ]);
  assert.deepEqual(unavailableKeys, new Set(["a", "c"]));
});

test("the same logical channel stays unavailable after its representative changes", () => {
  const unavailableKeys = new Set(["a"]);
  const original = { id: "a-old-route", groupKey: "a" };
  const replacement = { id: "a-new-route", groupKey: "a" };
  const next = { id: "b" };

  assert.deepEqual(unavailableLast([original, next], unavailableKeys), [
    next,
    original,
  ]);
  assert.deepEqual(unavailableLast([replacement, next], unavailableKeys), [
    next,
    replacement,
  ]);
});

test("sorting preserves order when all or none of the channels are unavailable", () => {
  const channels = [{ id: "a-route", groupKey: "a" }, { id: "b" }];

  assert.deepEqual(unavailableLast(channels, new Set(["a", "b"])), channels);
  assert.equal(unavailableLast(channels, new Set(["elsewhere"])), channels);
  assert.equal(unavailableLast(channels, new Set()), channels);
  assert.equal(unavailableLast(channels), channels);
});

test("hidden confirmed failures remain recoverable and untested channels stay visible", () => {
  const channels = [{ id: "a", groupKey: "one" }, { id: "b" }, { id: "c" }];
  const unavailable = new Set(["one"]);
  assert.deepEqual(visibleTvChannels(channels, unavailable, true), [
    channels[1],
    channels[2],
  ]);
  assert.deepEqual(visibleTvChannels(channels, unavailable, false), [
    channels[1],
    channels[2],
    channels[0],
  ]);
  assert.deepEqual(visibleTvChannels(channels, new Set(), true), channels);
  assert.equal(channels.length, 3);
});

test("取消收藏后优先选择下一行，移除末行回上一行，清空后回收藏按钮", () => {
  const first = { id: "first" };
  const middle = { id: "main", groupKey: "middle" };
  const last = { id: "last" };
  const rows = [first, middle, last];
  assert.deepEqual(favoriteFocusAfterRemoval(rows, 1, [first, last]), {
    channelKey: "last",
  });
  assert.deepEqual(favoriteFocusAfterRemoval(rows, 2, [first, middle]), {
    channelKey: "middle",
  });
  assert.deepEqual(favoriteFocusAfterRemoval([last], 0, []), {});
});

test("取消收藏写入期间保留原焦点，连续移除后按原有邻居和逻辑频道定位", () => {
  const first = { id: "first" };
  const middle = { id: "main", groupKey: "middle" };
  const alternate = { id: "alternate", groupKey: "middle" };
  const next = { id: "next" };
  const last = { id: "last" };
  const rows = [first, middle, next, last];
  assert.equal(favoriteFocusAfterRemoval(rows, 1, rows), undefined);
  assert.equal(
    favoriteFocusAfterRemoval(rows, 1, [alternate, next, last]),
    undefined,
  );
  assert.deepEqual(favoriteFocusAfterRemoval(rows, 1, [next, last]), {
    channelKey: "next",
  });
  assert.deepEqual(favoriteFocusAfterRemoval(rows, 2, [first, alternate]), {
    channelKey: "middle",
  });
});

test("channel stepping skips confirmed failures in both directions and wraps without retrying current", () => {
  const [first, second, third, fourth] = ["a", "b", "c", "d"].map((id) => ({
    id,
  }));
  const channels = indexTvChannelOrder([first, second, third, fourth]);
  assert.equal(nextTvChannel(channels, first, 1, new Set(["b"])), third);
  assert.equal(nextTvChannel(channels, first, -1, new Set(["d"])), third);
  assert.equal(nextTvChannel(channels, fourth, 1, new Set(["a", "b"])), third);
  assert.equal(
    nextTvChannel(channels, second, -1, new Set(["a", "b"])),
    fourth,
  );
  assert.equal(
    nextTvChannel(channels, first, 1, new Set(["b", "c", "d"])),
    undefined,
  );
  assert.equal(
    nextTvChannel(channels, first, 1, new Set(["a", "b", "c", "d"])),
    undefined,
  );
  assert.equal(nextTvChannel(indexTvChannelOrder([first]), first, 1), undefined);
  assert.equal(nextTvChannel(indexTvChannelOrder([]), undefined, -1), undefined);
  assert.equal(nextTvChannel(channels, undefined, 1, new Set(["a"])), second);
});

test("换台索引按逻辑频道定位当前线路，并沿用已分配的顺序", () => {
  const first = { id: "one", groupKey: "shared" };
  const second = { id: "two" };
  const failed = { id: "bad" };
  const order = indexTvChannelOrder(
    unavailableLast([first, failed, second], new Set(["bad"])),
  );
  const alternate = { id: "backup", groupKey: "shared" };
  assert.equal(nextTvChannel(order, alternate, 1), second);
  assert.equal(nextTvChannel(order, alternate, -1), failed);
});

test("首尾频道被局域网权限拦截后，上下键仍能继续换到中间的频道", () => {
  const first = { id: "lan-first", groupKey: "first" };
  const middle = { id: "public" };
  const last = { id: "lan-last" };
  const order = indexTvChannelOrder([first, middle, last]);
  const step = (restricted, direction) =>
    nextTvChannel(order, tvChannelCursor(undefined, restricted, false), direction);

  assert.equal(step(last, 1), first);
  assert.equal(step(first, 1), middle);
  assert.equal(step(first, -1), last);
  assert.equal(step(last, -1), middle);
  assert.equal(step({ ...first, id: "alternate" }, 1), middle);
  assert.equal(step({ id: "another-category" }, 1), first);
  assert.equal(tvChannelCursor(middle, first, false), middle);
});

test("只有一个内网频道时重新授权后方向键可以再次选择该频道", () => {
  const local = { id: "local" };
  const order = indexTvChannelOrder([local]);
  const cursor = tvChannelCursor(undefined, local, true);
  assert.equal(nextTvChannel(order, cursor, 1), local);
  assert.equal(nextTvChannel(order, cursor, -1), local);
});
