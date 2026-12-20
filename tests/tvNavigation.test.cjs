const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const {
  applyTvSourceChange,
  layerAfterTvLibraryRead,
  tvBackAction,
} = require("../src/features/tv/tvNavigation.ts");

test("选台和换线路先关闭，退出确认真正显示后才接受第二次返回", () => {
  for (const layer of ["channels", "routes"])
    assert.equal(tvBackAction(layer, layer), "close");
  assert.equal(tvBackAction("closed", "channels"), "wait");
  assert.equal(tvBackAction("closed", "closed"), "confirmExit");
  assert.equal(tvBackAction("exit", "closed"), "wait");
  assert.equal(tvBackAction("exit", "exit"), "exit");
  assert.equal(tvBackAction("settings", "settings"), "settings");
});

test("首次启动没有播放记录时进入选台，已有播放或空库时不打开", () => {
  assert.equal(
    layerAfterTvLibraryRead("closed", true, true, false),
    "channels",
  );
  assert.equal(layerAfterTvLibraryRead("closed", true, true, true), "closed");
  assert.equal(layerAfterTvLibraryRead("closed", true, false, false), "closed");
  assert.equal(layerAfterTvLibraryRead("exit", true, true, false), "exit");
});

test("停用当前频道后，迟到的刷新不重开已关闭的选台，也不打断新页面", () => {
  for (const current of ["closed", "exit", "settings", "channels"]) {
    assert.equal(layerAfterTvLibraryRead(current, false, true, false), current);
    assert.equal(layerAfterTvLibraryRead(current, false, true, true), current);
  }
  assert.equal(
    layerAfterTvLibraryRead("channels", false, false, false),
    "closed",
  );
  assert.equal(
    layerAfterTvLibraryRead("settings", false, false, false),
    "settings",
  );
});

test("来源增改删直接作用于当前列表，快速重进拿到新版本且不复用已删除项", () => {
  const first = { id: "first", revision: 1, name: "旧名称" };
  const second = { id: "second", revision: 1 };
  const rows = applyTvSourceChange([first], { saved: second });
  const saved = { ...first, revision: 2, name: "新名称" };
  const updated = applyTvSourceChange(rows, { saved });
  assert.deepEqual(updated, [saved, second]);
  assert.deepEqual(rows, [first, second]);
  assert.deepEqual(applyTvSourceChange(updated, { removed: first.id }), [
    second,
  ]);
  assert.deepEqual(applyTvSourceChange([second], { removed: second.id }), []);
});
