const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const {
  resolveTvSourceListFocus,
  tvSourceListHint,
  tvSourceNeighbor,
} = require("../src/features/tv/tvSourceListFocus.ts");

function group(id, ...duplicates) {
  return { source: { id }, duplicates: duplicates.map((id) => ({ id })) };
}

test("节目来源重建后保留频道行、铅笔和添加入口，添加仍记得原行", () => {
  const groups = [group("first"), group("second", "other")];
  assert.equal(resolveTvSourceListFocus(groups, null).id, "first");
  for (const entry of ["channels", "settings", "add"]) {
    const focus = resolveTvSourceListFocus(groups, { id: "other", entry });
    assert.deepEqual(focus, { id: "other", entry, expandedId: "second" });
  }
});

test("其他配置恢复展开状态并提示下一步操作，分组不再重复时回到来源行", () => {
  const target = { id: "main", entry: "duplicates" };
  const groups = [group("main", "other")];
  for (const expanded of [true, false]) {
    const remembered = { ...target, expanded };
    const focus = resolveTvSourceListFocus(groups, remembered);
    assert.equal(focus.entry, "duplicates");
    assert.equal(focus.expandedId, expanded ? "main" : undefined);
    assert.equal(
      tvSourceListHint(remembered),
      expanded ? "OK 收起其他配置" : "OK 展开其他配置",
    );
  }
  assert.equal(
    resolveTvSourceListFocus([group("main")], target).entry,
    "channels",
  );
});

test("移除来源后优先同组配置，再选相邻行的铅笔，最后一行移除后回到添加", () => {
  const groups = [
    group("first"),
    group("main", "other", "last"),
    group("next"),
  ];
  assert.equal(tvSourceNeighbor(groups, "main"), "other");
  assert.equal(tvSourceNeighbor(groups, "last"), "other");
  assert.equal(tvSourceNeighbor(groups, "first"), "main");
  assert.equal(tvSourceNeighbor(groups, "next"), "main");

  const target = {
    id: "other",
    entry: "settings",
    fallbackId: tvSourceNeighbor(groups, "other"),
  };
  assert.equal(resolveTvSourceListFocus(groups, target).id, "other");
  const remaining = [group("first"), group("main", "last"), group("next")];
  assert.deepEqual(resolveTvSourceListFocus(remaining, target), {
    id: "last",
    entry: "settings",
    expandedId: "main",
  });
  assert.equal(resolveTvSourceListFocus([], target).entry, "add");
});
