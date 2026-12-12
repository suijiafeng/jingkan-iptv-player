const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { t } = require("../src/i18n/core.ts");
const {
  rememberStreamQuality,
  streamQualityLabel,
} = require("../src/features/player/streamQuality.ts");

const route = {
  id: "1",
  streamUrl: "https://example.test/live",
  qualityLabel: "720p",
};
const unlabelled = { id: "2", streamUrl: "https://example.test/backup" };

test("线路清晰度优先用播放轨道，未播放时回退到节目单或未知", () => {
  const empty = new Map();
  assert.equal(streamQualityLabel(route, empty), "720p");
  assert.equal(streamQualityLabel(unlabelled, empty), t("quality.unknown"));
  const hd = rememberStreamQuality(empty, route, { width: 1920, height: 1080 });
  assert.equal(streamQualityLabel(route, hd), "1080p");
  assert.equal(streamQualityLabel(unlabelled, hd), t("quality.unknown"));
  const adaptive = rememberStreamQuality(hd, route, {
    width: 640,
    height: 360,
  });
  assert.equal(streamQualityLabel(route, adaptive), "360p");
  assert.equal(streamQualityLabel(route, hd), "1080p");
});

test("地址更新不继承旧线路清晰度，无效尺寸不覆盖实测值", () => {
  const size = { width: 3840, height: 2160 };
  const observed = rememberStreamQuality(new Map(), route, size);
  assert.equal(streamQualityLabel(route, observed), "2160p");
  assert.equal(
    streamQualityLabel(
      { ...route, streamUrl: route.streamUrl + "?new=1" },
      observed,
    ),
    "720p",
  );
  for (const ignored of [
    undefined,
    null,
    { width: 0, height: 1080 },
    { width: 1920, height: NaN },
    size,
  ])
    assert.equal(rememberStreamQuality(observed, route, ignored), observed);
});

test("临时清晰度只保留最近有变化的 64 条线路", () => {
  let observed = new Map();
  for (let index = 0; index < 65; index++) {
    observed = rememberStreamQuality(
      observed,
      { ...route, id: String(index + 1) },
      {
        width: 1920,
        height: 1080,
      },
    );
  }
  assert.equal(observed.size, 64);
  assert.equal(streamQualityLabel(route, observed), "720p");
});
