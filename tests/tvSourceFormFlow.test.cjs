const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const {
  isTvAddSourceDirty,
  shouldConfirmTvBackExit,
  resolveTvFormRestoreFocus,
  resolveTvManagerRestoreFocus,
} = require("../src/features/tv/tvSourceFormFlow.ts");

test("isTvAddSourceDirty ignores whitespace-only name and url when enabled", () => {
  assert.equal(
    isTvAddSourceDirty({ name: "", url: "", enabled: true }),
    false,
  );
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
  assert.equal(
    isTvAddSourceDirty({ name: "", url: "", enabled: false }),
    true,
  );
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

test("resolveTvFormRestoreFocus avoids returning to cancel or stuck save controls", () => {
  for (const previous of ["cancel", "save", "url"]) {
    assert.equal(
      resolveTvFormRestoreFocus({
        previous,
        origin: "name",
        fromConfirm: true,
        hasError: false,
        hasUrlField: true,
        canSave: true,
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
      hasUrlField: true,
      canSave: true,
    }),
    "remove",
  );
  assert.equal(
    resolveTvFormRestoreFocus({
      previous: "save",
      origin: "enabled",
      fromConfirm: false,
      hasError: true,
      hasUrlField: true,
      canSave: true,
    }),
    "url",
  );
  assert.equal(
    resolveTvFormRestoreFocus({
      previous: "save",
      origin: "name",
      fromConfirm: false,
      hasError: true,
      hasUrlField: false,
      canSave: true,
    }),
    "name",
  );
  for (const previous of ["save", "cancel"]) {
    assert.equal(
      resolveTvFormRestoreFocus({
        previous,
        origin: "url",
        fromConfirm: false,
        hasError: false,
        hasUrlField: true,
        canSave: true,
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
      hasUrlField: true,
      canSave: true,
    }),
    "enabled",
  );
});

test("resolveTvManagerRestoreFocus restores footer keys to origin and list keys by row availability", () => {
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
  for (const previous of ["first", "update"]) {
    assert.equal(
      resolveTvManagerRestoreFocus({
        previous,
        origin: "channel:1",
        hasRows: true,
      }),
      "first",
    );
    assert.equal(
      resolveTvManagerRestoreFocus({
        previous,
        origin: "channel:1",
        hasRows: false,
      }),
      "search",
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
