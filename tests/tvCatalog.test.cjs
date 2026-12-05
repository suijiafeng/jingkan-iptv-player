const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  buildTvCatalog,
  createTvCatalogCache,
  channelsInCategory,
  channelsInScope,
  browseCategory,
  groupTvChannels,
  TV_CHANNEL_GROUPS,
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

test("仅刷新播放检测或名称时可复用分类，标签变更时会重建", () => {
  const readCatalog = createTvCatalogCache();
  const channel = variant("station", { name: "CCTV-1" });
  const source = { id: "public", kind: "file", location: "channels.m3u" };
  const first = readCatalog([channel], [source]);
  assert.equal(
    readCatalog([{ ...channel, countries: [], languages: [] }], [
      { ...source, name: "更新后的播放源" },
    ]),
    first,
  );
  assert.notEqual(readCatalog([{ ...channel, groupName: "上海频道" }], [source]), first);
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
    movieTheater: false,
  });

  const original = { id: "original", groupKey: "shared" };
  const alternate = { id: "alternate", groupKey: "shared" };
  const channels = [original, alternate];
  assert.deepEqual(channelsInCategory(channels, "movies", catalog), []);
  assert.deepEqual(
    channelsInCategory(channels, "hongKongMacaoTaiwan", catalog),
    channels,
  );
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
  assert.equal(browseCategory(channels, catalog, chinese), "all");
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

test("电视固定显示七个分组，初始展示全部，并按正在播放的频道保留或切换分组", () => {
  const metadata = [
    variant("intl", { name: "TVB Pearl", groupName: "港澳台" }),
    variant("jiangsu", { name: "苏州一套", groupName: "江苏频道" }),
    variant("cctv", { name: "CCTV5+", groupName: "央视频道" }),
    variant("satellite", { name: "湖南卫视" }),
    variant("taiwan", { name: "东森新闻", groupName: "港澳台" }),
    variant("fujian", { name: "海峡导视", groupName: "福建频道" }),
    variant("movie", { name: "木兰", groupName: "电影" }),
    variant("kids", { name: "CCTV-14 少儿" }),
    variant("cartoon", { name: "金鹰卡通" }),
    variant("cctvMovie", { name: "CCTV-6" }),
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
    kids,
    cartoon,
    cctvMovie,
    region,
  ] = channels;
  assert.deepEqual(TV_CHANNEL_GROUPS.map(({ label }) => label), [
    "全部",
    "央视频道",
    "卫视频道",
    "地方频道",
    "国际频道",
    "港澳台",
    "电影剧场",
  ]);
  assert.deepEqual(channelsInCategory(channels, "all", catalog), channels);
  assert.deepEqual(channelsInCategory(channels, "cctv", catalog), [
    cctv,
    kids,
    cctvMovie,
  ]);
  assert.deepEqual(channelsInCategory(channels, "satellite", catalog), [
    satellite,
  ]);
  assert.deepEqual(channelsInCategory(channels, "local", catalog), [
    jiangsu,
    fujian,
  ]);
  assert.deepEqual(channelsInCategory(channels, "movies", catalog), [movie]);
  assert.equal(browseCategory(channels, catalog, cctvMovie, "movies"), "cctv");
  assert.equal(browseCategory(channels, catalog), "all");
  assert.equal(browseCategory(channels, catalog, cctv), "cctv");
  assert.equal(browseCategory(channels, catalog, kids), "cctv");
  assert.equal(browseCategory(channels, catalog, cartoon), "all");
  assert.equal(browseCategory(channels, catalog, satellite), "satellite");
  assert.equal(browseCategory(channels, catalog, cctv, "all"), "all");
  assert.equal(
    browseCategory(channels, catalog, jiangsu, "favorites"),
    "favorites",
  );
  assert.equal(
    browseCategory(channels, catalog, fujian, "favorites"),
    "local",
  );
  assert.equal(browseCategory(channels, catalog, taiwan), "hongKongMacaoTaiwan");
  assert.equal(browseCategory(channels, catalog, movie), "movies");
  assert.deepEqual(channelsInCategory(channels, "hongKongMacaoTaiwan", catalog), [
    taiwan,
    region,
  ]);
  assert.deepEqual(channelsInScope(channels, "international", catalog), [
    international,
  ]);
  const unfavorited = channels.map((row) => ({ ...row, favorite: false }));
  assert.deepEqual(channelsInCategory(unfavorited, "favorites", catalog), []);
  assert.equal(browseCategory(unfavorited, catalog), "all");
  assert.equal(
    browseCategory(unfavorited, catalog, jiangsu, "favorites"),
    "local",
  );
  assert.equal(
    browseCategory([international, satellite, fujian], catalog),
    "all",
  );
  assert.equal(
    browseCategory([international], catalog, international),
    "international",
  );
  assert.equal(browseCategory([], catalog), "all");
});

test("中文歌单和游戏赛事可从全部浏览，电影解说仍归入电影剧场", () => {
  const channels = [
    variant("songs", { name: "经典老歌", groupName: "MTV" }),
    variant("game", { name: "「斗鱼」王者荣耀", groupName: "游戏频道" }),
    variant("movie", { name: "小川侃电影", groupName: "解说频道" }),
    variant("other", { name: "外国歌集", groupName: "MTV", languages: ["en"] }),
  ];
  const catalog = buildTvCatalog(channels, []);
  const rows = channels.map(({ groupKey }) => ({ id: groupKey }));
  assert.deepEqual(channelsInScope(rows, "chinese", catalog), rows.slice(0, 3));
  assert.equal(browseCategory(rows, catalog, rows[0]), "all");
  assert.equal(browseCategory(rows, catalog, rows[1]), "all");
  assert.deepEqual(channelsInCategory(rows, "movies", catalog), [rows[2]]);
  assert.deepEqual(channelsInScope(rows, "international", catalog), [rows[3]]);
});

test("电影剧场保留合集和剧集，排除被混标为电影的电视台", () => {
  const rows = [
    variant("paid", { name: "风云剧场", groupName: "💰央视付费频道" }),
    variant("local", { name: "东阳影视生活", groupName: "🎬电影频道" }),
    variant("city", { name: "都市风采", groupName: "☘️上海频道;电影" }),
    variant("chc", { name: "CHC动作电影", groupName: "电影" }),
    variant("mei-ah", { name: "美亚电影", groupName: "电影频道" }),
    variant("hbo", { name: "HBO", groupName: "电影", languages: ["zh"] }),
    variant("paid-movie", { name: "IPTV经典电影", groupName: "电影频道" }),
    variant("alias", {
      name: "电影经典",
      tvgId: "经典电影台",
      groupName: "电影",
    }),
    variant("registered", {
      name: "周末电影",
      tvgId: "WeekendMovies.hk@HD",
      groupName: "电影",
    }),
    variant("collection", { name: "宇宙科幻合集", groupName: "🎬电影频道" }),
    variant("series", {
      name: "倚天屠龙记",
      groupName: "电视剧",
      countries: ["TW"],
    }),
  ];
  const catalog = buildTvCatalog(rows, []);
  const channels = rows.map(({ groupKey }) => ({ id: groupKey }));
  assert.deepEqual(
    channelsInCategory(channels, "movies", catalog),
    channels.slice(-2),
  );
  assert.deepEqual(channelsInCategory(channels, "all", catalog), channels);
});

test("选台与遥控换台复用同一分类结果，频道快照变化时重新计算", () => {
  const catalog = buildTvCatalog([variant("station", { name: "CCTV-1" })], []);
  const rows = [{ id: "station", favorite: false }];
  const groups = groupTvChannels(rows, catalog);
  assert.equal(groups.get("all"), rows);
  for (const [category, members] of groups)
    assert.deepEqual(members, channelsInCategory(rows, category, catalog));

  const updatedRows = [{ ...rows[0], favorite: true }];
  assert.deepEqual(
    groupTvChannels(updatedRows, catalog).get("favorites"),
    updatedRows,
  );
});
