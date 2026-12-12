const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const {
  findManualTvRoute,
  tvAlternateRoutes,
  tvPlaybackRoutes,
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

test("电视手动换线路保留实际当前线路，顺序不受自动切换或地址去重影响", () => {
  const first = { ...current, sortIndex: 0 };
  const second = { ...alternative, sortIndex: 1 };
  const duplicate = { ...second, id: "duplicate" };
  const disabled = {
    ...second,
    id: "disabled",
    streamUrl: "https://example.test/off",
    active: false,
  };
  const other = { ...second, id: "other", groupKey: "CCTV2" };

  assert.deepEqual(
    tvPlaybackRoutes(second, [duplicate, first, second, disabled, other]),
    [first, second],
  );
  assert.deepEqual(tvPlaybackRoutes(first, [second, first]), [first, second]);
  const verified = { ...second, lastPlayableAt: 1000 };
  assert.deepEqual(tvPlaybackRoutes(first, [verified, first]), [verified, first]);
});
