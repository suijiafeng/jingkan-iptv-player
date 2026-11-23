const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { parseM3U } = require("../src/domain/m3u.ts");
const {
  m3uNameGroupKey,
  m3uNameGroupKeys,
  parsedChannelGroupKey,
} = require("../src/domain/channelSources.ts");
const {
  sourceDraftChannels,
  refreshDraftVisibility,
} = require("../src/features/source/sourceChannelSelection.ts");

test("无 ID 的 M3U 同名频道匹配同一来源、分组、国家和语言，保留节目版本", async () => {
  const common =
    'group-title="Sports;News" tvg-country="CN;US" tvg-language="en;zh"';
  const entries = [
    [common, "Station", "one"],
    [
      'group-title="News;Sports" tvg-country="US;CN" tvg-language="zh;en"',
      "ＳＴＡＴＩＯＮ",
      "two",
    ],
    [
      'group-title="Sports" tvg-country="CN;US" tvg-language="en;zh"',
      "Station",
      "other-group",
    ],
    [
      'group-title="Sports;News" tvg-country="US" tvg-language="en;zh"',
      "Station",
      "other-country",
    ],
    [
      'group-title="Sports;News" tvg-country="CN;US" tvg-language="en"',
      "Station",
      "other-language",
    ],
    [common, "Station +1", "timeshift"],
    [common, "Station+", "plus"],
    [common, "Station 4K", "4k"],
    [common, "Station Europe", "europe"],
    [common + ' tvg-id="Station.cn"', "Station", "with-id"],
    [common, "", "unknown-one"],
    [common, "", "unknown-two"],
  ];
  const { channels: rows } = await parseM3U(
    "#EXTM3U\n" +
      entries
        .map(
          ([attributes, name, path]) =>
            `#EXTINF:-1 ${attributes},${name}\nhttps://example.com/${path}`,
        )
        .join("\n"),
  );
  const selected = m3uNameGroupKeys("A", rows);
  assert.deepEqual([...selected], [m3uNameGroupKey("A", rows[0])]);
  assert.notEqual(m3uNameGroupKey("A", rows[0]), m3uNameGroupKey("B", rows[0]));
  assert.equal(
    parsedChannelGroupKey("A", rows[9], selected),
    "iptv:station.cn",
  );
  const draft = sourceDraftChannels("A", rows);
  assert.equal(draft.length, 11);
  assert.equal(draft[0].variants.length, 2);
  assert.ok(draft.slice(1).every(({ variants }) => variants.length === 1));
  assert.equal(m3uNameGroupKeys("A", [rows[0], rows[0]]).size, 0);
  assert.equal(
    m3uNameGroupKeys("A", [rows[0], { ...rows[1], fromTxt: true }]).size,
    0,
  );
});

test("M3U 单例按 URL 跨来源匹配，已合并的频道刷新后剩一条新线路仍继承选择", async () => {
  const { channels: rows } = await parseM3U(`#EXTM3U
#EXTINF:-1 group-title="News",台一
https://example.com/one
#EXTINF:-1 group-title="News",台一
https://example.com/two`);
  const single = sourceDraftChannels("A", rows.slice(0, 1));
  assert.equal(single[0].groupKey, rows[0].identityKey);
  assert.equal(
    sourceDraftChannels("B", rows.slice(0, 1))[0].groupKey,
    single[0].groupKey,
  );
  const multi = sourceDraftChannels("A", rows);
  assert.deepEqual(
    refreshDraftVisibility(single, multi, new Set([single[0].groupKey])),
    new Set([multi[0].groupKey]),
  );
  const replacement = {
    ...rows[0],
    identityKey: "url:https://example.com/new",
    streamUrl: "https://example.com/new",
  };
  const returning = sourceDraftChannels(
    "A",
    [replacement],
    new Set([multi[0].groupKey]),
  );
  assert.equal(returning[0].groupKey, multi[0].groupKey);
  assert.deepEqual(
    refreshDraftVisibility(multi, returning, new Set([multi[0].groupKey])),
    new Set([multi[0].groupKey]),
  );
});

test("M3U 和 TXT 的紧凑更新时间不会占用下一频道的地址", async () => {
  const url = "https://example.com/live";
  for (const text of [
    `#EXTM3U\n#EXTINF:-1 group-title="更新时间",20261123 08:30\n${url}\n#EXTINF:-1 group-title="新闻",真实频道\n${url}`,
    `更新时间,#genre#\n20261123 08:30,${url}\n新闻,#genre#\n真实频道,${url}`,
  ]) {
    const preview = await parseM3U(text);
    assert.equal(preview.stats.total, 1);
    assert.equal(preview.stats.duplicates, 0);
    assert.deepEqual(
      preview.channels.map((row) => row.name),
      ["真实频道"],
    );
  }
});

test("M3U 一行的多个线路逐条验证，保留签名、媒体片段和有效备用地址", async () => {
  const signed = "https://first.example.org/a?$token=v$1&sig=ab";
  const second = "https://second.example.org/b";
  const lines = [
    signed + "#" + second + "#,rtmp://old.example.org/s",
    second + "#",
    second + "#t=2",
  ];
  const preview = await parseM3U(
    "#EXTM3U\n" + lines.map((line) => "#EXTINF:-1,节目\n" + line).join("\n"),
  );
  assert.deepEqual(
    preview.channels.map((row) => row.streamUrl),
    [signed, second, second + "#t=2"],
  );
  assert.equal(preview.stats.duplicates, 1);
  assert.equal(preview.issueCounts.unsupported_protocol, 1);
});

test("TXT 和 M3U 均容忍绝对地址前多出的逗号，并保留地址中的逗号", async () => {
  const target = "https://media.example.org/show,1?ids=a,b";
  for (const text of [
    "#EXTM3U\n#EXTINF:-1,节目\n," + target,
    "节目,, " + target,
  ]) {
    for (const options of [
      {},
      { baseUrl: "https://lists.example.org/live.txt" },
    ]) {
      const preview = await parseM3U(text, options);
      assert.equal(preview.channels[0].streamUrl, target);
    }
  }
  const relative = await parseM3U("#EXTM3U\n#EXTINF:-1,节目\n,part.m3u8", {
    baseUrl: "https://lists.example.org/list.m3u",
  });
  assert.equal(
    relative.channels[0].streamUrl,
    "https://lists.example.org/,part.m3u8",
  );
});
