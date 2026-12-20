const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  readTvPreferences,
  createTvPreferenceQueue,
  defaultTvPreferences,
  TV_PREFERENCES_KEY,
} = require("../src/features/tv/tvPreferences.ts");

test("older TV preferences enable hiding without changing saved display or playback choices", async () => {
  const previous = {
    fontSize: "large",
    background: "dark",
    contentFit: "cover",
    autoFallback: false,
  };
  const preferences = await readTvPreferences({
    async getSetting(key) {
      assert.equal(key, TV_PREFERENCES_KEY);
      return previous;
    },
  });

  assert.equal(defaultTvPreferences.hideUnavailable, true);
  assert.deepEqual(preferences, {
    ...previous,
    hideUnavailable: true,
    allowPrivateNetwork: false,
  });
  assert.equal(Object.hasOwn(previous, "hideUnavailable"), false);
});

test("TV unavailable preference retains explicit false and treats malformed legacy values as default", async () => {
  for (const [saved, expected] of [
    [false, false],
    [true, true],
    ["false", true],
    [null, true],
  ]) {
    const preferences = await readTvPreferences({
      async getSetting() {
        return JSON.parse(
          JSON.stringify({ ...defaultTvPreferences, hideUnavailable: saved }),
        );
      },
    });
    assert.equal(preferences.hideUnavailable, expected);
  }
});

test("TV queues repeated and distinct remote presses while a write is pending", async () => {
  const blocked = Promise.withResolvers();
  const saved = [];
  const writes = [];
  const enqueue = createTvPreferenceQueue(
    {
      async setSetting(key, value) {
        assert.equal(key, TV_PREFERENCES_KEY);
        writes.push(value);
        if (writes.length === 1) await blocked.promise;
      },
    },
    defaultTvPreferences,
    (value) => saved.push(value),
  );
  const presses = [
    enqueue("contentFit"),
    enqueue("autoFallback"),
    enqueue("contentFit"),
  ];
  await Promise.resolve();
  assert.equal(writes.length, 1);
  assert.equal(saved.length, 0);
  blocked.resolve();
  await Promise.all(presses);
  assert.deepEqual(
    saved.map((value) => [value.contentFit, value.autoFallback]),
    [
      ["cover", true],
      ["cover", false],
      ["fill", false],
    ],
  );
});

test("添加来源的授权只会开启局域网，重复授权不会反向关闭", async () => {
  const saved = [];
  const enqueue = createTvPreferenceQueue(
    { async setSetting() {} },
    defaultTvPreferences,
    (value) => saved.push(value.allowPrivateNetwork),
  );
  await Promise.all([
    enqueue("enablePrivateNetwork"),
    enqueue("enablePrivateNetwork"),
  ]);
  await enqueue("allowPrivateNetwork");
  assert.deepEqual(saved, [true, true, false]);
});

test("TV reports failed writes and processes the next press from saved preferences", async () => {
  let first = true;
  const saved = [];
  const enqueue = createTvPreferenceQueue(
    {
      async setSetting() {
        if (first) {
          first = false;
          throw new Error("write failed");
        }
      },
    },
    defaultTvPreferences,
    (value) => saved.push(value),
  );
  const failed = enqueue("hideUnavailable");
  const following = enqueue("fontSize");
  await assert.rejects(failed, /write failed/);
  await following;
  assert.deepEqual(saved, [{ ...defaultTvPreferences, fontSize: "large" }]);
});
