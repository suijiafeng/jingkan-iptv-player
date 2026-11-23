const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  sourceDraftChannels,
  filterSourceChannelChoices,
  setSourceChannelVisibility,
  sameSourceChannelSelection,
} = require("../src/features/source/sourceChannelSelection.ts");

test("editor retains hidden and disabled source channels and deduplicates raw logical keys", () => {
  const first = {
    groupKey: "sports",
    name: "ＣＣＴＶ－５",
    groupName: "体育",
    active: false,
  };
  const channels = sourceDraftChannels(
    "source-a",
    [
      first,
      { ...first, name: "alternate route" },
      {
        groupKey: "sports-plus",
        name: "CCTV 5+",
        groupName: "体育",
        active: false,
      },
      {
        groupKey: "news",
        name: "中央·新闻／高清",
        groupName: "新闻",
        active: true,
      },
    ].map((row, index) => ({
      ...row,
      identityKey: `identity-${index}`,
      streamUrl: `https://example.com/${index}`,
    })),
  );
  assert.deepEqual(
    channels.map((row) => row.groupKey),
    ["sports", "sports-plus", "news"],
  );
  assert.equal(channels[0].name, first.name);
  assert.deepEqual(filterSourceChannelChoices(channels, "alternate route"), [
    channels[0],
  ]);
  assert.deepEqual(filterSourceChannelChoices(channels, "cctv_5+"), [
    channels[1],
  ]);
  assert.deepEqual(filterSourceChannelChoices(channels, "中央 新闻 高清"), [
    channels[2],
  ]);
  assert.deepEqual(filterSourceChannelChoices(channels, "   "), channels);
  assert.throws(() =>
    sourceDraftChannels("source-a", [
      { name: "missing identity", groupName: "" },
    ]),
  );
});

test("search bulk changes preserve other channels and hidden tombstones without mutating the baseline", () => {
  const channels = [
    { groupKey: "sports", name: "CCTV-5", groupName: "体育" },
    { groupKey: "sports-plus", name: "CCTV 5+", groupName: "体育" },
    { groupKey: "news", name: "新闻", groupName: "新闻" },
  ];
  const original = new Set(["old-channel-no-longer-in-playlist", "news"]);
  const matches = filterSourceChannelChoices(channels, "cctv5").map(
    (row) => row.groupKey,
  );
  const hidden = setSourceChannelVisibility(original, matches, false);
  assert.deepEqual(
    [...hidden],
    ["old-channel-no-longer-in-playlist", "news", "sports", "sports-plus"],
  );
  assert.deepEqual(
    [...original],
    ["old-channel-no-longer-in-playlist", "news"],
  );
  assert.equal(sameSourceChannelSelection(hidden, original), false);
  const restored = setSourceChannelVisibility(hidden, matches, true);
  assert.equal(sameSourceChannelSelection(restored, original), true);
});

test("new channels default visible and select-all only clears current channel preferences", () => {
  const original = new Set(["hidden-current", "retired"]);
  const keys = ["hidden-current", "visible-current", "newly-added"];
  assert.equal(original.has("newly-added"), false);
  const none = setSourceChannelVisibility(original, keys, false);
  assert.equal(keys.filter((key) => !none.has(key)).length, 0);
  const all = setSourceChannelVisibility(none, keys, true);
  assert.equal(keys.filter((key) => !all.has(key)).length, 3);
  assert.deepEqual([...all], ["retired"]);
  assert.equal(sameSourceChannelSelection(all, new Set(["retired"])), true);
});
