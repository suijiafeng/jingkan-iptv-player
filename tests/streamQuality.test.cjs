const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { parseM3U } = require("../src/domain/m3u.ts");
const { routeQuality } = require("../src/domain/channelSources.ts");

test("线路使用文件标注，显式属性优先于名称，尺寸不改变原有排序权重", async () => {
  const { channels } = await parseM3U(`#EXTM3U
#EXTINF:-1 tvg-quality="720p",新闻 (1080p)
https://example.com/news
#EXTINF:-1 resolution="1920x1080",电影
https://example.com/movie
#EXTINF:-1 tvg-id="Demo.cn@HD" resolution="3840 × 2160",体育
https://example.com/sport`);
  assert.deepEqual(channels.map(routeQuality), [
    "720p",
    "1920×1080",
    "3840×2160",
  ]);
  assert.deepEqual(
    channels.map((row) => row.qualityRank),
    [720, null, 720],
  );
});

test("TXT 频道名中的分辨率仅用于展示", async () => {
  const { channels } = await parseM3U(`新闻（1080p）,https://example.com/news
电影 [4K],https://example.com/movie
体育 1280x720,https://example.com/sport`);
  assert.deepEqual(channels.map(routeQuality), ["1080p", "4K", "1280×720"]);
  assert.ok(channels.every((row) => row.qualityRank == null));
});

test("没有明确标注时省略清晰度，不从链接或频道编号推测", async () => {
  const { channels } = await parseM3U(`#EXTM3U
#EXTINF:-1,频道 1080
https://example.com/1080p.m3u8?quality=4K`);
  assert.equal(channels.length, 1);
  assert.equal(routeQuality(channels[0]), undefined);
  assert.equal(
    routeQuality({ name: "新闻", qualityLabel: "未知清晰度" }),
    undefined,
  );
});
