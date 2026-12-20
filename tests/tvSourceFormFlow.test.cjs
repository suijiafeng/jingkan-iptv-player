const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const {
  createTvConfirmation,
} = require("../src/features/tv/tvConfirmation.ts");
const {
  isTvAddSourceDirty,
  shouldConfirmTvBackExit,
  resolveTvFormRestoreFocus,
  resolveTvManagerRestoreFocus,
  tvChannelAnchorIndex,
} = require("../src/features/tv/tvSourceFormFlow.ts");

test("放弃修改弹窗显示后再按返回才退出，继续编辑后仍能重新询问", async () => {
  let visible = null;
  const confirm = createTvConfirmation((prompt) => {
    visible = prompt;
  });
  assert.equal(confirm.back(null), false);
  const first = confirm.askDiscard();
  const original = visible;
  assert.equal(original.cancelLabel, "继续编辑");
  assert.equal(confirm.back(null), true);
  assert.equal(visible, original);
  confirm.finish(original, false);
  assert.equal(await first, false);
  assert.equal(visible, null);

  const again = confirm.askDiscard();
  const next = visible;
  assert.equal(confirm.back(original), true);
  assert.equal(visible, next);
  assert.equal(confirm.back(next), true);
  assert.equal(await again, true);
  assert.equal(visible, null);
  assert.equal(confirm.back(null), false);
});

test("移除、停用、隐藏及更新确认框按返回只取消，不能误执行操作", async () => {
  let visible = null;
  const confirm = createTvConfirmation((prompt) => {
    visible = prompt;
  });
  for (const action of ["移除来源", "停用", "隐藏全部频道", "继续更新"]) {
    const result = confirm.ask(action, "", action);
    const current = visible;
    assert.equal(await confirm.askDiscard(), false);
    assert.equal(confirm.back(current), true);
    confirm.finish(current, true);
    assert.equal(await result, false);
    assert.equal(visible, null);
  }
});

test("停止更新或关闭页面会取消等待中的确认，迟到的按键无效", async () => {
  let visible = null;
  const confirm = createTvConfirmation((prompt) => {
    visible = prompt;
  });
  const abort = new AbortController();
  const updating = confirm.ask("更新", "", "继续", "取消", true, abort.signal);
  const previous = visible;
  abort.abort();
  assert.equal(await updating, false);
  assert.equal(visible, null);
  const discard = confirm.askDiscard();
  confirm.finish(previous, true);
  assert.equal(visible.title, "放弃修改？");
  confirm.dispose();
  assert.equal(await discard, false);
});

test("isTvAddSourceDirty ignores whitespace-only name and url when enabled", () => {
  assert.equal(isTvAddSourceDirty({ name: "", url: "", enabled: true }), false);
  assert.equal(
    isTvAddSourceDirty({ name: "   ", url: "\t\n ", enabled: true }),
    false,
  );
  assert.equal(
    isTvAddSourceDirty({ name: "我的节目单", url: "", enabled: true }),
    true,
  );
  assert.equal(
    isTvAddSourceDirty({
      name: "",
      url: " https://example.com/list.m3u ",
      enabled: true,
    }),
    true,
  );
  assert.equal(isTvAddSourceDirty({ name: "", url: "", enabled: false }), true);
});

test("shouldConfirmTvBackExit prompts only when dirty, saveable, and error-free", () => {
  assert.equal(
    shouldConfirmTvBackExit({ dirty: false, canSave: true, hasError: false }),
    false,
  );
  assert.equal(
    shouldConfirmTvBackExit({ dirty: true, canSave: false, hasError: false }),
    false,
  );
  assert.equal(
    shouldConfirmTvBackExit({ dirty: true, canSave: true, hasError: true }),
    false,
  );
  assert.equal(
    shouldConfirmTvBackExit({ dirty: true, canSave: false, hasError: true }),
    false,
  );
  assert.equal(
    shouldConfirmTvBackExit({ dirty: true, canSave: true, hasError: false }),
    true,
  );
});

test("每次同步校验失败都回到地址，再次移到保存时不抢焦点", () => {
  const form = { origin: "enabled", hasError: true, urlError: true };
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal(
      resolveTvFormRestoreFocus({ ...form, submitted: true }),
      "url",
    );
    assert.equal(
      resolveTvFormRestoreFocus({ ...form, submitted: false }),
      undefined,
    );
  }
  assert.equal(
    resolveTvFormRestoreFocus({ ...form, submitted: true, hasError: false }),
    undefined,
  );
});

test("取消停用保留原焦点，确认停用后地址校验失败则回到地址栏", () => {
  const form = {
    previous: "save",
    origin: "enabled",
    fromConfirm: true,
    hasError: true,
    urlError: true,
  };
  assert.equal(
    resolveTvFormRestoreFocus({ ...form, submitted: false }),
    "enabled",
  );
  assert.equal(resolveTvFormRestoreFocus({ ...form, submitted: true }), "url");
});

test("resolveTvFormRestoreFocus avoids returning to cancel or stuck save controls", () => {
  for (const previous of ["cancel", "save", "url"]) {
    assert.equal(
      resolveTvFormRestoreFocus({
        previous,
        origin: "name",
        fromConfirm: true,
        hasError: false,
        urlError: false,
        submitted: false,
      }),
      "name",
    );
  }
  assert.equal(
    resolveTvFormRestoreFocus({
      previous: "remove",
      origin: "name",
      fromConfirm: true,
      hasError: false,
      urlError: false,
      submitted: false,
    }),
    "remove",
  );
  assert.equal(
    resolveTvFormRestoreFocus({
      previous: "save",
      origin: "enabled",
      fromConfirm: false,
      hasError: true,
      urlError: true,
      submitted: false,
    }),
    "url",
  );
  assert.equal(
    resolveTvFormRestoreFocus({
      previous: "save",
      origin: "name",
      fromConfirm: false,
      hasError: true,
      urlError: false,
      submitted: false,
    }),
    "name",
  );
  for (const previous of ["save", "cancel", "stop"]) {
    assert.equal(
      resolveTvFormRestoreFocus({
        previous,
        origin: "url",
        fromConfirm: false,
        hasError: false,
        urlError: false,
        submitted: false,
      }),
      "url",
    );
  }
  assert.equal(
    resolveTvFormRestoreFocus({
      previous: "enabled",
      origin: "enabled",
      fromConfirm: false,
      hasError: false,
      urlError: false,
      submitted: false,
    }),
    "enabled",
  );
});

test("名称、启用开关和本地写入失败保留原入口，只有地址相关错误回到地址", () => {
  for (const origin of ["enabled", "name", "url"]) {
    const form = { previous: "save", origin, hasError: true, submitted: false };
    assert.equal(
      resolveTvFormRestoreFocus({ ...form, urlError: false }),
      origin,
    );
    assert.equal(resolveTvFormRestoreFocus({ ...form, urlError: true }), "url");
  }
});

test("更新结束仍定位更新按钮，首次加载按有无结果决定初始焦点", () => {
  for (const previous of ["cancel", "save"]) {
    assert.equal(
      resolveTvManagerRestoreFocus({
        previous,
        origin: "channel:1",
        hasRows: true,
      }),
      "channel:1",
    );
  }
  for (const hasRows of [true, false]) {
    assert.equal(
      resolveTvManagerRestoreFocus({
        previous: "first",
        origin: "channel:1",
        hasRows,
      }),
      hasRows ? "first" : "search",
    );
    assert.equal(
      resolveTvManagerRestoreFocus({
        previous: "update",
        origin: "channel:1",
        hasRows,
      }),
      "update",
    );
  }
  assert.equal(
    resolveTvManagerRestoreFocus({
      previous: "search",
      origin: "search",
      hasRows: true,
    }),
    "search",
  );
});

test("更新后按频道身份恢复位置，合并拆分保留线路，缺失时回到首个匹配结果", () => {
  const previous = { groupKey: "tv:1", rawKeys: ["source:a", "source:b"] };
  const retained = { groupKey: "tv:2", rawKeys: ["source:b"] };
  const other = { groupKey: "tv:3", rawKeys: ["source:c"] };
  assert.equal(tvChannelAnchorIndex([other, retained, previous], previous), 2);
  assert.equal(tvChannelAnchorIndex([other, retained], previous), 1);
  assert.equal(tvChannelAnchorIndex([other], previous), 0);
  assert.equal(tvChannelAnchorIndex([], previous), 0);
  assert.equal(tvChannelAnchorIndex([other, retained]), 0);
});
