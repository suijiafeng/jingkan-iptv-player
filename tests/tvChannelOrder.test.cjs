const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { unavailableLast } = require("../src/features/tv/tvChannelOrder.ts");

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

  assert.deepEqual(unavailableLast([original, next], unavailableKeys), [next, original]);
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
