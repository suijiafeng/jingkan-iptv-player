const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  buildTvCatalog,
  channelsInCategory,
  channelsInScope,
  browseCategory,
  populatedTvCategories,
} = require("../src/features/tv/tvCatalog.ts");

const variant = (groupKey, metadata = {}) => ({
  groupKey,
  sourceId: "public",
  name: groupKey,
  groupName: "未分组",
  tvgId: null,
  countries: [],
  languages: [],
  ...metadata,
});

test("TV genres fold source aliases and add known CCTV and satellite categories", () => {
  const catalog = buildTvCatalog(
    [
      variant("cctv5", { name: "[HD]ＣＣＴＶ-５+", groupName: "央視頻道" }),
      variant("satellite", { name: "浙江衛視", groupName: "地方頻道" }),
      variant("mixed", {
        groupName: "兒童;電影;新聞;綜藝;音樂;紀錄片;台灣",
        languages: ["nan"],
      }),
      variant("generic", {
        groupName: "China;YouTube「P」;成人",
        languages: ["zh"],
      }),
    ],
    [],
  );
  assert.deepEqual(catalog.byGroupKey.get("cctv5")?.categories, [
    "央视",
    "体育",
  ]);
  assert.deepEqual(catalog.byGroupKey.get("satellite")?.categories, [
    "卫视",
    "地方",
  ]);
  assert.deepEqual(catalog.byGroupKey.get("mixed")?.categories, [
    "港澳台",
    "新闻",
    "影视",
    "少儿",
    "纪录",
    "综艺",
    "音乐",
  ]);
  assert.deepEqual(catalog.byGroupKey.get("generic")?.categories, ["其他"]);
});

test("a logical channel combines alternate routes without depending on their order or chosen representative", () => {
  const rows = [
    variant("shared", {
      name: "Shared TV",
      groupName: "Taiwan",
      countries: ["TW"],
    }),
    variant("shared", {
      name: "Shared Backup",
      groupName: "電影;運動",
      languages: ["yue"],
    }),
    variant("shared", {
      name: "Shared English",
      groupName: "新聞",
      languages: ["en"],
    }),
  ];
  const catalog = buildTvCatalog(rows, []);
  assert.deepEqual(buildTvCatalog([...rows].reverse(), []), catalog);
  assert.deepEqual(catalog.byGroupKey.get("shared"), {
    chinese: true,
    categories: ["港澳台", "新闻", "影视", "体育"],
  });

  const original = { id: "original", groupKey: "shared" };
  const alternate = { id: "alternate", groupKey: "shared" };
  assert.deepEqual(channelsInCategory([original], "group:影视", catalog), [
    original,
  ]);
  assert.deepEqual(channelsInCategory([alternate], "group:影视", catalog), [
    alternate,
  ]);
});

test("confirmed non-Chinese languages or names override country and broad source hints", () => {
  const catalog = buildTvCatalog(
    [
      variant("cna", {
        name: "CNA",
        sourceId: "sg",
        countries: ["CN"],
        languages: ["en"],
      }),
      variant("cna", { sourceId: "hk", countries: ["HK"] }),
      variant("pearl", {
        name: "TVB Pearl (720p)",
        sourceId: "hk",
        countries: ["HK"],
      }),
      variant("cgtn", {
        name: "[BD]CGTN Français",
        groupName: "央视频道",
        countries: ["CN"],
      }),
      variant("documentary", {
        name: "CGTN Documentary English",
        countries: ["CN"],
      }),
      variant("cgtn-hd", {
        name: "CGTN HD (1080p) [Geo-blocked]",
        countries: ["CN"],
      }),
      variant("cgtn-news", { name: "CGTN-News", countries: ["CN"] }),
      variant("old-cgtn", { name: "CCTV-News", countries: ["CN"] }),
      variant("cgtn-chinese", {
        name: "CGTN HD",
        countries: ["CN"],
        languages: ["zh"],
      }),
      variant("russian", { name: "[BD]Viju Plus Serial", countries: ["HK"] }),
      variant("portuguese", { name: "[BD]ช่อง 澳视葡文", sourceId: "mo" }),
      variant("tw-local", { name: "華視主頻", sourceId: "tw" }),
      variant("tw-unknown", { name: "Food Network", sourceId: "tw" }),
      variant("sg-chinese", {
        name: "Channel 8",
        sourceId: "sg",
        countries: ["SG"],
        languages: ["zh-SG"],
      }),
      variant("my-unknown", { name: "TV3", sourceId: "my", countries: ["MY"] }),
    ],
    [
      {
        id: "hk",
        kind: "url",
        location: "https://epg.pw/test_channels_hong_kong.m3u",
      },
      {
        id: "mo",
        kind: "url",
        location: "https://epg.pw/test_channels_macau.m3u",
      },
      {
        id: "tw",
        kind: "url",
        location: "https://epg.pw/test_channels_taiwan.m3u",
      },
      {
        id: "sg",
        kind: "url",
        location: "https://epg.pw/test_channels_singapore.m3u",
      },
      {
        id: "my",
        kind: "url",
        location: "https://epg.pw/test_channels_malaysia.m3u",
      },
    ],
  );
  assert.deepEqual(
    [...catalog.byGroupKey]
      .filter(([, value]) => value.chinese)
      .map(([key]) => key),
    ["cgtn-chinese", "tw-local", "sg-chinese"],
  );
});

test("Chinese and international categories partition all rows without filtering personal favorites", () => {
  const catalog = buildTvCatalog(
    [
      variant("chinese", { groupName: "音乐", languages: ["hak"] }),
      variant("english", { groupName: "体育", languages: ["en"] }),
    ],
    [],
  );
  const chinese = { id: "chinese", favorite: true };
  const english = { id: "english", favorite: true };
  const unclassified = { id: "unclassified", favorite: false };
  const channels = [chinese, english, unclassified];

  assert.deepEqual(catalog.groups, ["音乐"]);
  assert.deepEqual(channelsInScope(channels, "chinese", catalog), [chinese]);
  assert.deepEqual(channelsInCategory(channels, "international", catalog), [
    english,
    unclassified,
  ]);
  assert.deepEqual(channelsInCategory(channels, "favorites", catalog), [
    chinese,
    english,
  ]);
  assert.deepEqual(channelsInCategory(channels, "group:体育", catalog), []);
  assert.equal(browseCategory(channels, catalog, chinese), "group:音乐");
  assert.equal(
    browseCategory(channels, catalog, unclassified),
    "international",
  );
});

test("domestic network labels and program names fill in missing language metadata", () => {
  const catalog = buildTvCatalog(
    [
      variant("qiúsuǒ", { name: "求索动物", groupName: "求索系列" }),
      variant("premium-movies", { name: "超级电影", groupName: "NewTV系列" }),
      variant("premium-docs", { name: "精品紀錄" }),
      variant("kung-fu", { name: "中国功夫", groupName: "NewTV系列" }),
      variant("migu", { name: "咪咕直播4K-1「IPV6」", groupName: "IPV6·咪咕" }),
      variant("bilingual", { name: "星光電影", groupName: "咪咕「移动」" }),
      variant("bilingual", { name: "Starlight Movies", languages: ["en"] }),
      variant("overseas", { name: "星光電影", countries: ["US"] }),
      variant("al-jazeera", { name: "半岛英语", groupName: "NewTV系列" }),
    ],
    [],
  );
  assert.deepEqual(
    [...catalog.byGroupKey]
      .filter(([, row]) => row.chinese)
      .map(([key]) => key),
    ["qiúsuǒ", "premium-movies", "premium-docs", "kung-fu", "migu"],
  );
  assert.deepEqual(catalog.byGroupKey.get("qiúsuǒ")?.categories, ["纪录"]);
  assert.deepEqual(catalog.byGroupKey.get("premium-movies")?.categories, [
    "影视",
  ]);
  assert.deepEqual(catalog.byGroupKey.get("premium-docs")?.categories, [
    "纪录",
  ]);
});

test("explicit TVG-ID language variants and ABN China are classified before weak country hints", () => {
  const catalog = buildTvCatalog(
    [
      variant("angel", { tvgId: "AngelTV.in@Chinese", countries: ["IN"] }),
      variant("mandarin", { tvgId: "OtherTV.us@MANDARIN" }),
      variant("cantonese", { tvgId: "OtherTV.us@cantonese" }),
      variant("abn", { tvgId: "ABNChina.us@SD", countries: ["US"] }),
      variant("tagged-english", {
        tvgId: "OtherTV.cn@English",
        countries: ["CN"],
      }),
      variant("contradiction", {
        tvgId: "OtherTV.cn@Chinese",
        languages: ["en"],
      }),
      variant("abn-explicit-english", {
        tvgId: "ABNChina.us@SD",
        languages: ["en"],
      }),
      variant("home-plus", { tvgId: "HomePlus.ir@SD", countries: ["IR"] }),
      variant("different-abn", {
        tvgId: "ABNChinaSamples.us@SD",
        countries: ["US"],
      }),
    ],
    [],
  );

  assert.deepEqual(
    [...catalog.byGroupKey]
      .filter(([, row]) => row.chinese)
      .map(([key]) => key),
    ["angel", "mandarin", "cantonese", "abn"],
  );
});

test("电视只展示有频道的分类，启动、续播、取消最后一个收藏时有合适的落点", () => {
  const metadata = [
    variant("intl", { name: "TVB Pearl", groupName: "港澳台" }),
    variant("jiangsu", { name: "苏州一套", groupName: "江苏频道" }),
    variant("cctv", { name: "CCTV5+", groupName: "央视频道" }),
    variant("satellite", { name: "湖南卫视" }),
    variant("taiwan", { name: "东森新闻", groupName: "港澳台" }),
    variant("fujian", { name: "海峡导视", groupName: "福建频道" }),
    variant("movie", { name: "木兰", groupName: "电影" }),
    variant("region", {
      name: "区域一台",
      countries: ["MO"],
      languages: ["yue"],
    }),
  ];
  const catalog = buildTvCatalog(metadata, []);
  const channels = metadata.map(({ groupKey }) => ({
    id: groupKey,
    favorite: groupKey === "jiangsu",
  }));
  const [
    international,
    jiangsu,
    cctv,
    satellite,
    taiwan,
    fujian,
    movie,
    region,
  ] = channels;
  assert.deepEqual(populatedTvCategories(channels, catalog), [
    "favorites",
    "group:央视",
    "group:卫视",
    "group:地方",
    "group:港澳台",
    "group:新闻",
    "group:影视",
    "group:体育",
    "international",
  ]);
  assert.equal(browseCategory(channels, catalog), "favorites");
  assert.equal(browseCategory(channels, catalog, cctv), "group:央视");
  assert.equal(
    browseCategory(channels, catalog, cctv, "group:体育"),
    "group:体育",
  );
  assert.equal(
    browseCategory(channels, catalog, jiangsu, "favorites"),
    "favorites",
  );
  assert.equal(
    browseCategory(channels, catalog, fujian, "favorites"),
    "group:地方",
  );
  assert.equal(browseCategory(channels, catalog, taiwan), "group:港澳台");
  assert.equal(browseCategory(channels, catalog, movie), "group:影视");
  assert.deepEqual(channelsInCategory(channels, "group:港澳台", catalog), [
    taiwan,
    region,
  ]);
  assert.deepEqual(channelsInScope(channels, "international", catalog), [
    international,
  ]);
  const unfavorited = channels.map((row) => ({ ...row, favorite: false }));
  assert.ok(!populatedTvCategories(unfavorited, catalog).includes("favorites"));
  assert.equal(browseCategory(unfavorited, catalog), "group:央视");
  assert.equal(
    browseCategory(unfavorited, catalog, jiangsu, "favorites"),
    "group:地方",
  );
  assert.equal(
    browseCategory([international, satellite, fujian], catalog),
    "group:卫视",
  );
  assert.equal(browseCategory([international], catalog), "international");
  assert.equal(browseCategory([], catalog), null);
});

test("中文歌单与解说节目可按分类浏览，明确外语的同分组节目仍在国际频道", () => {
  const channels = [
    variant("songs", { name: "经典老歌", groupName: "MTV" }),
    variant("game", { name: "「斗鱼」王者荣耀", groupName: "游戏频道" }),
    variant("movie", { name: "小川侃电影", groupName: "解说频道" }),
    variant("other", { name: "外国歌集", groupName: "MTV", languages: ["en"] }),
  ];
  const catalog = buildTvCatalog(channels, []);
  const rows = channels.map(({ groupKey }) => ({ id: groupKey }));
  assert.deepEqual(channelsInScope(rows, "chinese", catalog), rows.slice(0, 3));
  assert.deepEqual(channelsInCategory(rows, "group:音乐", catalog), [rows[0]]);
  assert.deepEqual(channelsInCategory(rows, "group:影视", catalog), [rows[2]]);
  assert.deepEqual(channelsInScope(rows, "international", catalog), [rows[3]]);
});
