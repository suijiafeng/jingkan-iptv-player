const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { parseM3U } = require("../src/domain/m3u.ts");
const { parsedChannelGroupKey } = require("../src/domain/channelSources.ts");
const {
  refreshDraftVisibility,
  sourceDraftChannels,
} = require("../src/features/source/sourceChannelSelection.ts");

test("TXT 预览识别更新时间与线路备注，保留令牌和频道名中的区别", async () => {
  const preview = await parseM3U(`更新时间: 2026-11-23 18:58:40（北京时间）
更新时间,#genre#
2026-11-23 18:58:40,https://example.com/disclaimer.mp4
新闻,#genre#
ABC  1,https://example.com/a?token=ab$cd$河南联通11
ＡＢＣ １,https://example.com/b?token=ab$cd$线路二
ABC 1,https://example.com/b?token=ab$cd$线路三
ABC 1+,https://example.com/c
ABC 1欧洲,https://example.com/d
ABC 1 4K,https://example.com/e
体育,#genre#
ABC 1,https://example.com/f`);
  const draft = sourceDraftChannels("demo", preview.channels);
  assert.deepEqual(
    draft.map((row) => [row.groupName, row.name, row.variants.length]),
    [
      ["新闻", "ABC  1", 2],
      ["新闻", "ABC 1+", 1],
      ["新闻", "ABC 1欧洲", 1],
      ["新闻", "ABC 1 4K", 1],
      ["体育", "ABC 1", 1],
    ],
  );
  assert.deepEqual(
    draft[0].variants.map((row) => row.streamUrl),
    ["https://example.com/a?token=ab$cd", "https://example.com/b?token=ab$cd"],
  );
  assert.equal(preview.stats.valid, 6);
  assert.equal(preview.stats.duplicates, 1);
  assert.equal(preview.stats.ignored, 0);
});

test("TXT 草稿重组后继承已有线路的选择，保留无关偏好和后续手动选择", async () => {
  const { channels } = await parseM3U(`台一,https://example.com/1
台一,https://example.com/2
台一,https://example.com/3`);
  const old = sourceDraftChannels(
    "demo",
    channels.slice(0, 2).map((row) => ({
      ...row,
      groupKey: row.identityKey,
    })),
  );
  const updated = sourceDraftChannels("demo", channels);
  const key = updated[0].groupKey;
  const previous = new Set(["retired", ...old.map((row) => row.groupKey)]);
  assert.deepEqual(
    refreshDraftVisibility(old, updated, previous),
    new Set(["retired", key]),
  );
  previous.delete(old[0].groupKey);
  assert.deepEqual(
    refreshDraftVisibility(old, updated, previous),
    new Set(["retired"]),
  );
  assert.deepEqual(
    refreshDraftVisibility(updated, updated, new Set(["retired"])),
    new Set(["retired"]),
  );
});

test("新入库行从来源和解析身份派生分组，已有草稿保留原始分组", async () => {
  const {
    channels: [parsed],
  } = await parseM3U("台一,https://example.com/1");
  const row = { ...parsed, groupKey: "other-source" };
  assert.equal(
    parsedChannelGroupKey("demo", row),
    'txt:["demo","未分组","台一"]',
  );
  assert.equal(sourceDraftChannels("demo", [row])[0].groupKey, "other-source");
  assert.equal(
    parsedChannelGroupKey("demo", { ...row, tvgId: "Station.cn" }),
    "iptv:station.cn",
  );
  assert.equal(
    parsedChannelGroupKey("demo", { ...row, identityKey: "id:legacy" }),
    "source:demo:id:legacy",
  );
});
