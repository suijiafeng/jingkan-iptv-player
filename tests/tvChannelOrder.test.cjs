const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  unavailableLast,
  visibleTvChannels,
  indexTvChannelOrder,
  nextTvChannel,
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
