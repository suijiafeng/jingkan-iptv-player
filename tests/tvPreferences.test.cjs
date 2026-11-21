const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  readTvPreferences,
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
  assert.deepEqual(preferences, { ...previous, hideUnavailable: true });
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
