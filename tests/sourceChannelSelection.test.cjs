const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  sourceDraftChannels,
  filterSourceChannelChoices,
  filterBySourceCategories,
  setSourceChannelVisibility,
  sameSourceChannelSelection,
  groupSourceChannelChoices,
  categorySelectionState,
  flattenSourceChannelCategories,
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

test("category grouping preserves order, places ungrouped last, supports multi-group channels and tri-state selection", () => {
  const channels = [
    { groupKey: "u1", name: "未知台", groupName: "" },
    { groupKey: "c1", name: "CCTV-1", groupName: "央视" },
    { groupKey: "c5", name: "CCTV-5", groupName: "央视;体育" },
    { groupKey: "s1", name: "体育台", groupName: "体育" },
  ];
  const categories = groupSourceChannelChoices(channels);
  assert.deepEqual(
    categories.map((cat) => [cat.name, cat.channels.map((ch) => ch.groupKey)]),
    [
      ["央视", ["c1", "c5"]],
      ["体育", ["c5", "s1"]],
      ["未分组", ["u1"]],
    ],
  );

  // Tri-state: all selected, mixed (some hidden or mixed child), none selected
  const hidden = new Set(["c5", "u1"]);
  assert.deepEqual(
    categorySelectionState(categories[0].channels, (ch) => !hidden.has(ch.groupKey)),
    { checked: "mixed", selected: 1, total: 2 },
  );
  assert.deepEqual(
    categorySelectionState(categories[2].channels, (ch) => !hidden.has(ch.groupKey)),
    { checked: false, selected: 0, total: 1 },
  );
  assert.deepEqual(
    categorySelectionState(categories[0].channels, (ch) =>
      ch.groupKey === "c1" ? true : "mixed",
    ),
    { checked: "mixed", selected: 2, total: 2 },
  );
  assert.deepEqual(
    categorySelectionState(categories[0].channels, () => true),
    { checked: true, selected: 2, total: 2 },
  );

  // Flattening: collapsed by default for multiple categories, unique keys across multi-group channels
  const collapsed = flattenSourceChannelCategories(categories, new Set());
  assert.deepEqual(
    collapsed.map((item) => item.key),
    ["cat:央视", "cat:体育", "cat:未分组"],
  );
  const expanded = flattenSourceChannelCategories(
    categories,
    new Set(["央视", "体育"]),
  );
  assert.deepEqual(
    expanded.map((item) => item.key),
    [
      "cat:央视",
      "ch:央视:c1",
      "ch:央视:c5",
      "cat:体育",
      "ch:体育:c5",
      "ch:体育:s1",
      "cat:未分组",
    ],
  );
  // Single category auto-expands
  const single = flattenSourceChannelCategories([categories[0]], new Set());
  assert.deepEqual(
    single.map((item) => item.key),
    ["cat:央视", "ch:央视:c1", "ch:央视:c5"],
  );
  // Auto-expand flag (e.g. during search) expands all categories
  const searched = flattenSourceChannelCategories(categories, new Set(), true);
  assert.equal(
    searched.filter((item) => item.kind === "channel").length,
    5,
  );

  // Category filtering restricts both channel list and displayed category sections
  const onlySports = new Set(["体育"]);
  const filteredBySports = filterBySourceCategories(channels, onlySports);
  assert.deepEqual(
    filteredBySports.map((ch) => ch.groupKey),
    ["c5", "s1"],
  );
  const restrictedCategories = groupSourceChannelChoices(
    filteredBySports,
    onlySports,
  );
  assert.deepEqual(
    restrictedCategories.map((cat) => [
      cat.name,
      cat.channels.map((ch) => ch.groupKey),
    ]),
    [["体育", ["c5", "s1"]]],
  );
  assert.deepEqual(
    filterBySourceCategories(channels, new Set()).map((ch) => ch.groupKey),
    ["u1", "c1", "c5", "s1"],
  );
});
