const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const {
  findManualTvRoute,
  tvAlternateRoutes,
} = require("../src/features/tv/tvManualRoutes.ts");

const current = {
  id: "original",
  groupKey: "CCTV1",
  streamUrl: "https://example.test/current.m3u8",
  active: true,
};
const alternative = {
  ...current,
  id: "backup",
  streamUrl: "https://example.test/backup.m3u8",
};

test("电视只列出同台启用的去重备用线路", () => {
  assert.deepEqual(
    tvAlternateRoutes(current, [
      current,
      { ...current, id: "same-url" },
      {
        ...alternative,
        id: "off",
        streamUrl: "https://example.test/off",
        active: false,
      },
      { ...alternative, id: "other", groupKey: "CCTV2" },
      alternative,
      { ...alternative, id: "mirror" },
    ]),
    [alternative],
  );
  assert.deepEqual(tvAlternateRoutes(current, [current]), []);
});

test("用户指定有效线路时精确匹配，刷新后的旧地址不再优先", () => {
  assert.equal(
    findManualTvRoute([current, alternative], alternative),
    alternative,
  );
  assert.equal(findManualTvRoute([current], alternative), undefined);
  assert.equal(
    findManualTvRoute([{ ...alternative, active: false }], alternative),
    undefined,
  );
  assert.equal(
    findManualTvRoute(
      [{ ...alternative, streamUrl: "https://example.test/new" }],
      alternative,
    ),
    undefined,
  );
});
