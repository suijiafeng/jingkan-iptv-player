import { splitGroups } from "../../domain/channelLabels";
import { isIptvOrgId } from "../../domain/channelSources";
import type {
  Channel,
  ChannelCatalogMetadata,
  Source,
} from "../../domain/types";
import { sourceGroupKey } from "../player/sourceFailover";

export const TV_GENRES = [
  "央视",
  "卫视",
  "地方",
  "港澳台",
  "新闻",
  "影视",
  "体育",
  "少儿",
  "纪录",
  "综艺",
  "音乐",
  "其他",
] as const;
export type TvGenre = (typeof TV_GENRES)[number];
export const TV_CHANNEL_GROUPS = [
  { id: "all", label: "全部" },
  { id: "cctv", label: "央视频道" },
  { id: "satellite", label: "卫视频道" },
  { id: "local", label: "地方频道" },
  { id: "international", label: "国际频道" },
  { id: "hongKongMacaoTaiwan", label: "港澳台" },
  { id: "movies", label: "电影剧场" },
] as const;
export type TvCategory = (typeof TV_CHANNEL_GROUPS)[number]["id"] | "favorites";
export type TvLanguageScope = "chinese" | "international";
type CatalogSource = Pick<Source, "id" | "location" | "kind">;
type ClassifiedChannel = {
  chinese: boolean;
  categories: readonly TvGenre[];
  movieTheater: boolean;
};

export interface TvCatalog {
  byGroupKey: ReadonlyMap<string, ClassifiedChannel>;
  groups: readonly TvGenre[];
}

/** Source edits often change check results without changing their classification. */
export function createTvCatalogCache() {
  let previous: {
    variants: readonly ChannelCatalogMetadata[];
    sources: readonly CatalogSource[];
    catalog: TvCatalog;
  } | undefined;
  return (
    variants: readonly ChannelCatalogMetadata[],
    sources: readonly CatalogSource[],
  ): TvCatalog => {
    const old = previous;
    if (
      old &&
      old.sources.length === sources.length &&
      old.variants.length === variants.length &&
      sources.every(({ id, kind, location }, index) => {
        const prior = old.sources[index];
        return id === prior.id && kind === prior.kind && location === prior.location;
      }) &&
      variants.every((row, index) => {
        const prior = old.variants[index];
        return row.groupKey === prior.groupKey &&
          row.name === prior.name &&
          row.sourceId === prior.sourceId &&
          row.groupName === prior.groupName &&
          row.tvgId === prior.tvgId &&
          sameLabels(row.countries, prior.countries) &&
          sameLabels(row.languages, prior.languages);
      })
    ) return old.catalog;
    const catalog = buildTvCatalog(variants, sources);
    previous = { variants, sources, catalog };
    return catalog;
  };
}

function sameLabels(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

const groupAliases: Record<TvGenre, readonly string[]> = {
  央视: [
    "央视",
    "央視",
    "央视频道",
    "央視頻道",
    "央视高清",
    "央视付费频道",
    "咪咕央视",
    "cctv",
  ],
  卫视: ["卫视", "衛視", "卫视频道", "衛視頻道"],
  地方: [
    "地方",
    "地方频道",
    "地方頻道",
    "上海频道",
    "浙江频道",
    "海南频道",
    "湖南频道",
    "北京频道",
    "广东频道",
    "廣東頻道",
  ],
  港澳台: [
    "港澳台",
    "港澳臺",
    "港·澳·台",
    "港澳台频道",
    "港澳台頻道",
    "港澳代理",
    "港澳台「p」",
    "香港",
    "澳门",
    "澳門",
    "台湾",
    "台灣",
    "臺灣",
    "香港频道",
    "香港頻道",
    "澳门频道",
    "澳門頻道",
    "台湾频道",
    "台灣頻道",
    "臺灣頻道",
    "hong kong",
    "macao",
    "macau",
    "taiwan",
  ],
  新闻: ["新闻", "新聞", "财经", "財經", "新闻频道", "新聞頻道", "news"],
  影视: [
    "影视",
    "影視",
    "电影",
    "電影",
    "电影频道",
    "電影頻道",
    "电影剧场",
    "電影劇場",
    "剧集",
    "劇集",
    "电视剧",
    "電視劇",
    "movies",
    "series",
    "vod movies (en)",
  ],
  体育: [
    "体育",
    "體育",
    "運動",
    "运动",
    "体育频道",
    "體育頻道",
    "游戏赛事",
    "sports",
  ],
  少儿: [
    "少儿",
    "少兒",
    "儿童",
    "兒童",
    "儿童频道",
    "兒童頻道",
    "动画",
    "動畫",
    "少儿动画",
    "少兒動畫",
    "kids",
  ],
  纪录: [
    "纪录",
    "紀錄",
    "纪录片",
    "紀錄片",
    "记录",
    "記錄",
    "纪录频道",
    "紀錄頻道",
    "动物世界",
    "動物世界",
    "求索系列",
    "documentary",
    "documentaries (en)",
  ],
  综艺: [
    "综艺",
    "綜藝",
    "娱乐",
    "娛樂",
    "春晚",
    "春晚频道",
    "春晚頻道",
    "entertainment",
  ],
  音乐: ["音乐", "音樂", "音乐频道", "音樂頻道", "mtv", "music"],
  其他: ["特色频道", "特色頻道"],
};
const genreByGroup = new Map<string, TvGenre>(
  Object.entries(groupAliases).flatMap(([genre, aliases]) =>
    aliases.map((alias) => [alias, genre as TvGenre]),
  ),
);
const regionalStationGenres = new Set<TvGenre>([
  "央视",
  "卫视",
  "地方",
  "港澳台",
]);

const mainlandRegion =
  "北京|天津|河北|山西|内蒙(?:古)?|內蒙(?:古)?|辽宁|遼寧|吉林|黑龙江|黑龍江|上海|江苏|江蘇|浙江|安徽|福建|江西|山东|山東|河南|湖北|湖南|广东|廣東|广西|廣西|海南|重庆|重慶|四川|贵州|貴州|云南|雲南|西藏|陕西|陝西|甘肃|甘肅|青海|宁夏|寧夏|新疆|深圳|厦门|廈門|广州|廣州|杭州|苏州|蘇州|南京|武汉|武漢|成都";
const mainlandRegionGroup = new RegExp(
  `^(?:${mainlandRegion})(?:省|市)?(?:频道|頻道)$`,
  "u",
);

function genreForGroup(group: string): TvGenre | undefined {
  return (
    genreByGroup.get(group) ??
    (mainlandRegionGroup.test(group) ? "地方" : undefined)
  );
}

const chineseLanguages = new Set([
  "zh",
  "zho",
  "chi",
  "cmn",
  "yue",
  "nan",
  "hak",
  "wuu",
  "gan",
  "hsn",
  "cdo",
  "cjy",
  "cpx",
  "czh",
  "czo",
  "mnp",
  "lzh",
]);
const chineseCountries = new Set(["CN", "HK", "MO", "TW"]);
const chineseAreaGroups = new Set([
  "china",
  "hong kong",
  "macau",
  "macao",
  "taiwan",
  "中国大陆",
  "中國大陸",
  "香港",
  "澳门",
  "澳門",
  "台湾",
  "臺灣",
  "台灣",
  "港澳台",
  "港澳台「p」",
]);
const chineseNetworkGroups = new Set([
  "newtv系列",
  "newtv",
  "直播中国",
  "求索系列",
  "咪咕",
  "ipv6·咪咕",
  "咪咕「移动」",
]);
const chineseProgramGroups = new Set([
  "游戏频道",
  "遊戲頻道",
  "解说频道",
  "解說頻道",
  "收音机频道",
  "收音機頻道",
  "戏曲频道",
  "戲曲頻道",
  "mtv",
]);
const cctvGenres: Readonly<Partial<Record<string, TvGenre>>> = {
  "2": "新闻",
  "3": "综艺",
  "5": "体育",
  "6": "影视",
  "8": "影视",
  "9": "纪录",
  "13": "新闻",
  "14": "少儿",
  "15": "音乐",
  "16": "体育",
};
const cctvName =
  /^(?:cctv|央视|央視|中央(?:电视台|電視[台臺])?)\s*[-_ ]*0?(\d{1,2})(?![\dk])/i;
const cctvUltraHd = /^cctv[\s_-]*[48]k(?=$|[\s\u3400-\u9fff])/i;
const cctvNetwork =
  /^(?:cctv(?=$|[-_\s\u3400-\u9fff])|cgtn(?=$|[-_\s\u3400-\u9fff])|央视|央視|中央(?:电视台|電視[台臺]))/i;
const mainlandSatellite =
  /^(?:安徽|北京|兵团|兵團|东方|東方|东南|東南|甘肃|甘肅|广东|廣東|广西|廣西|贵州|貴州|海南|河北|河南|黑龙江|黑龍江|湖北|湖南|吉林|江苏|江蘇|江西|辽宁|遼寧|内蒙古|內蒙古|宁夏|寧夏|青海|山东|山東|山西|陕西|陝西|上海|深圳|四川|三沙|天津|西藏|新疆|延边|延邊|云南|雲南|浙江|重庆|重慶|安多|康巴)(?:卫视|衛視)/;
const chineseStation =
  /^(?:中国教育|中國教育|凤凰(?:中文|资讯|香港)|鳳凰(?:中文|資訊|香港)|翡翠台|无线新闻|無綫新聞|无线财经|無綫財經|翡翠新聞|有线新闻|有線新聞|澳[视視]|澳[门門](?:综艺|綜藝|体育|體育|资讯|資訊|莲花|蓮花)|三立|中天|[东東]森|民[视視]|[华華][视視]|[台臺][视視]|[中公][视視]|寰宇新闻|寰宇新聞|天映经典|天映經典|金鹰(?:卡通|纪实)|金鷹(?:卡通|紀實)|卡酷少儿|卡酷少兒|tvb\s*(?:jade|news|finance|翡翠|新闻|新聞)|tvbs\b|rthk\s*tv\s*3[1-5]\b|astro\s+aec\b|hoy\s*(?:tv|资讯|資訊)|viutv\b|viu\s*tv\b)/i;
const chineseProgramNetwork =
  /^(?:求索(?:[动動]物|[纪紀记記][录錄]|科[学學]|生活)|咪咕直播|(?:超[级級]|精品)(?:[电電]影|[纪紀记記][录錄]|科[学學]|生活)|中[国國]功夫)/u;
const chineseProgramName =
  /^[\u3400-\u9fff]{1,12}(?:[电電]影|[纪紀记記][录錄]|科[学學]|生活)(?:[频頻]道|[台臺])?$/u;
const foreignStation =
  /^(?:cgtn(?:[\s_-]*(?:english|french|spanish|russian|arabic|fran[cç]ais|espa[nñ]ol|pусский|русский|العربية|e\b|f\b|英语|英語|法语|法語|西语|西語|俄语|俄語|阿语|阿語)|[\s_-]*(?:documentary|news)\b|(?:\s+(?:[sf]?hd|uhd|[48]k|\d+p))*$)|cctv[\s_-]*news\b|(?:tvb\s*)?pearl\b|tvb\s*明珠|明珠台|viu\s*tv\s*six\b|澳[视視]葡文|葡文台|canal\s+macau\b|rthk\s*tv\s*3[67]\b|中国国际电视台英语|中國國際電視台英語|半[岛島][\s_-]*(?:英[语語]|英文)|viju(?:\s+plus)?\b)/i;
const filmStationBrand =
  /^(?:chc\b|hbo\b|cinemax\b|(?:amc\s*|美[亚亞]|[纬緯][来來]|靖天|[龙龍][华華祥]|凤凰|鳳凰|影迷[数數]位)(?:[电電]影|映画|[戏戲][剧劇])|(?:第一|[风風][云雲]|[怀懷][旧舊]|[欢歡]笑|都市|淘)[剧劇][场場]|淘[电電]影|[无無][线綫線]星河|中[国國][电電]影[频頻]道|iptv\s*[经經]典[电電]影)/i;
const regionalFilmStation = new RegExp(
  `^(?:${mainlandRegion}|哈尔滨|哈爾濱|南宁|南寧|东阳|東陽|绍兴|紹興|嘉兴|嘉興|佛山|东方|東方)(?:[电電]影|[电電][视視][剧劇]|(?:教科|文化)?影[视視])(?:[剧劇]|[娱娛][乐樂]|文[艺藝]|生活|[频頻]道)?(?:\\s*(?:hd|[48]k))?$`,
  "iu",
);
const stationNameSuffix =
  /(?:[卫衛][视視]|[电電][视視][台臺]|[电電]影[台臺]|影[视視][频頻]道|[电電][视視][剧劇][频頻]道)(?:\s*(?:hd|[48]k))?$/i;

function groupToken(group: string): string {
  return group
    .normalize("NFKC")
    .trim()
    .replace(/^[•·●☘️📺💰🌊🎬]+\s*/u, "")
    .toLowerCase();
}

function isBroadcastStationName(name: string): boolean {
  return (
    cctvName.test(name) ||
    cctvUltraHd.test(name) ||
    cctvNetwork.test(name) ||
    chineseStation.test(name) ||
    foreignStation.test(name) ||
    filmStationBrand.test(name) ||
    regionalFilmStation.test(name) ||
    stationNameSuffix.test(name)
  );
}

function stationName(name: string): string {
  return name
    .replace(/[ⓎⒼⓈⓉ]/g, "")
    .normalize("NFKC")
    .trim()
    .replace(
      /^(?:(?:\[(?:SD|HD|BD|VGA|FHD|UHD|\d+p|4k|8k)\]|「(?:[a-z]{2}|中|港|澳|台|臺|韩|韓|日)」|ช่อง)\s*)+/i,
      "",
    )
    .replace(
      /(?:\s*(?:\[(?:geo-blocked|not 24\/7)\]|\((?:\d+p|[sf]?hd|uhd|[48]k)\)))+\s*$/i,
      "",
    );
}

function sourceChineseHint(source: CatalogSource): boolean {
  if (source.kind !== "url") return false;
  try {
    const { hostname, pathname } = new URL(source.location);
    return (
      (hostname === "live.zbds.top" &&
        /^\/tv\/iptv4\.m3u8?$/i.test(pathname)) ||
      (hostname === "epg.pw" &&
        /^\/test_channels_(?:hong_kong|macau|taiwan)\.m3u8?$/i.test(
          pathname,
        )) ||
      (hostname === "iptv-org.github.io" &&
        /^\/iptv\/countries\/(?:cn|hk|mo|tw)\.m3u8?$/i.test(pathname))
    );
  } catch {
    return false;
  }
}

type LanguageEvidence = "chinese" | "foreign" | "likely" | "unknown";

function languageEvidence(
  variant: ChannelCatalogMetadata,
  name: string,
  groupTokens: readonly string[],
  chineseSource: boolean,
): LanguageEvidence {
  const languages = variant.languages ?? [];
  if (
    languages.some((language) =>
      chineseLanguages.has(language.toLowerCase().split(/[-_]/)[0]),
    )
  )
    return "chinese";
  if (
    languages.some((language) => !/^(?:und|mul|unknown|zxx)?$/i.test(language))
  )
    return "foreign";

  const variantLanguage = /@(chinese|mandarin|cantonese|english)$/i.exec(
    variant.tvgId ?? "",
  )?.[1];
  if (variantLanguage) {
    return variantLanguage.toLowerCase() === "english" ? "foreign" : "chinese";
  }

  if (
    foreignStation.test(name) ||
    /^(?:CGTN(?:English|French|Spanish|Russian|Arabic)|CanalMacau|TVBPearl|CCTVNews)\./i.test(
      variant.tvgId ?? "",
    )
  )
    return "foreign";
  if (
    cctvName.test(name) ||
    cctvUltraHd.test(name) ||
    mainlandSatellite.test(name) ||
    chineseStation.test(name) ||
    /^ABNChina\.us(?:@[a-z0-9-]+)?$/i.test(variant.tvgId ?? "") ||
    /^cgtn[\s_-]*(?:中文|纪录|紀錄|记录|記錄)/i.test(name) ||
    /^「(?:中|港|澳|台|臺|CN|HK|MO|TW)」/i.test(variant.name)
  )
    return "chinese";

  if (
    variant.countries?.some((country) =>
      chineseCountries.has(country.toUpperCase()),
    )
  )
    return "likely";
  const hanName =
    /[\u3400-\u9fff]/u.test(name) &&
    !/[\u3040-\u30ff\uac00-\ud7af]/u.test(name);
  const regionalGroup = groupTokens.some((group) => {
    const genre = genreForGroup(group);
    return (
      chineseAreaGroups.has(group) ||
      (genre !== undefined && regionalStationGenres.has(genre))
    );
  });
  const chineseTheme = groupTokens.some(
    (group) =>
      chineseProgramGroups.has(group) ||
      (/[\u3400-\u9fff]/u.test(group) && genreForGroup(group) !== undefined),
  );
  if (regionalGroup || (hanName && (chineseSource || chineseTheme)))
    return "likely";
  // Brand groups and Chinese program names remain weaker than language tags.
  if (
    groupTokens.some((group) => chineseNetworkGroups.has(group)) ||
    chineseProgramNetwork.test(name) ||
    (!variant.countries?.length && chineseProgramName.test(name))
  )
    return "likely";
  if (
    hanName &&
    /(?:电视|電視|新闻|新聞|资讯|資訊|少儿|少兒|纪实|紀實|影视|影視|综艺|綜藝|剧场|劇場|体育|體育)/u.test(
      name,
    )
  )
    return "likely";
  return "unknown";
}

function addNameGenres(name: string, genres: Set<TvGenre>) {
  const cctv = cctvName.exec(name);
  if (cctv || cctvUltraHd.test(name) || cctvNetwork.test(name)) {
    genres.add("央视");
    const genre = cctv ? cctvGenres[cctv[1]] : undefined;
    if (genre) genres.add(genre);
  }
  if (mainlandSatellite.test(name)) genres.add("卫视");
  if (
    /(?:新闻|新聞|资讯|資訊)(?:综合|綜合|频道|頻道|台|$)|\bnews\b|\b(?:cna|euronews|africanews|france 24)\b/i.test(
      name,
    )
  )
    genres.add("新闻");
  if (
    /(?:影视|影視|电影|電影|电视剧|電視劇|剧场|劇場)|\b(?:movies|cinemax|hbo)\b/i.test(
      name,
    )
  )
    genres.add("影视");
  if (/(?:体育|體育|体育赛事|體育賽事)|\b(?:sports?|espn|dazn)\b/i.test(name))
    genres.add("体育");
  if (
    /(?:少儿|少兒|卡通|儿童|兒童|动画|動畫)|\b(?:cartoon network|cbeebies|disney xd|nick(?:elodeon| jr))\b/i.test(
      name,
    )
  )
    genres.add("少儿");
  if (
    /(?:纪录|紀錄|记[录録]|記錄|纪实|紀實)|\b(?:documentary|discovery|animal planet|national geographic)\b/i.test(
      name,
    )
  )
    genres.add("纪录");
  if (/(?:综艺|綜藝|春晚)/u.test(name)) genres.add("综艺");
  if (/(?:音乐|音樂)|\b(?:mtv|music)\b/i.test(name)) genres.add("音乐");
}

export function buildTvCatalog(
  variants: readonly ChannelCatalogMetadata[],
  sources: readonly CatalogSource[],
): TvCatalog {
  const chineseSources = new Set(
    sources.filter(sourceChineseHint).map(({ id }) => id),
  );
  const evidenceByGroup = new Map<
    string,
    { languages: Set<LanguageEvidence>; genres: Set<TvGenre>; station: boolean }
  >();
  for (const variant of variants) {
    let evidence = evidenceByGroup.get(variant.groupKey);
    if (!evidence) {
      evidence = { languages: new Set(), genres: new Set(), station: false };
      evidenceByGroup.set(variant.groupKey, evidence);
    }
    const name = stationName(variant.name);
    const groups = splitGroups(variant.groupName).map(groupToken);
    evidence.languages.add(
      languageEvidence(
        variant,
        name,
        groups,
        chineseSources.has(variant.sourceId),
      ),
    );
    for (const group of groups) {
      const genre = genreForGroup(group);
      if (!genre) continue;
      evidence.genres.add(genre);
      if (regionalStationGenres.has(genre)) evidence.station = true;
    }
    // 任一备用线路的电视台信息都适用于整个逻辑频道。
    if (!evidence.station) {
      const { tvgId } = variant;
      evidence.station =
        isBroadcastStationName(name) ||
        isIptvOrgId(tvgId) ||
        (!!tvgId && isBroadcastStationName(stationName(tvgId)));
    }
    if (variant.countries.some((country) => /^(?:HK|MO|TW)$/i.test(country)))
      evidence.genres.add("港澳台");
    addNameGenres(name, evidence.genres);
  }

  const byGroupKey = new Map<string, ClassifiedChannel>();
  const populated = new Set<TvGenre>();
  for (const [key, { languages, genres, station }] of evidenceByGroup) {
    const chinese =
      languages.has("chinese") ||
      (languages.has("likely") && !languages.has("foreign"));
    const categories: readonly TvGenre[] = genres.size
      ? TV_GENRES.filter((genre) => genres.has(genre))
      : ["其他"];
    byGroupKey.set(key, {
      chinese,
      categories,
      movieTheater: genres.has("影视") && !station,
    });
    if (chinese) categories.forEach((genre) => populated.add(genre));
  }
  return {
    byGroupKey,
    groups: TV_GENRES.filter((genre) => populated.has(genre)),
  };
}

export function channelsInScope(
  channels: readonly Channel[],
  scope: TvLanguageScope,
  catalog: TvCatalog,
): Channel[] {
  return channels.filter(
    (channel) =>
      Boolean(catalog.byGroupKey.get(sourceGroupKey(channel))?.chinese) ===
      (scope === "chinese"),
  );
}

const browseGenres: Record<
  Exclude<TvCategory, "all" | "favorites" | "international" | "movies">,
  readonly TvGenre[]
> = {
  cctv: ["央视"],
  satellite: ["卫视"],
  local: ["地方"],
  hongKongMacaoTaiwan: ["港澳台"],
};

function belongsToCategory(
  channel: Channel,
  category: TvCategory,
  entry: ClassifiedChannel | undefined,
): boolean {
  if (category === "favorites") return channel.favorite;
  if (category === "all") return true;
  if (category === "international") return !entry?.chinese;
  if (category === "movies") return Boolean(entry?.chinese && entry.movieTheater);
  return Boolean(
    entry?.chinese &&
      entry.categories.some((genre) => browseGenres[category].includes(genre)),
  );
}

export function channelsInCategory(
  channels: readonly Channel[],
  category: TvCategory | null,
  catalog: TvCatalog,
): Channel[] {
  return category
    ? channels.filter((channel) =>
        belongsToCategory(
          channel,
          category,
          catalog.byGroupKey.get(sourceGroupKey(channel)),
        ),
      )
    : [];
}

/** Share the ordered groups derived from one channel snapshot. */
export function groupTvChannels(channels: Channel[], catalog: TvCatalog) {
  const groups = new Map<TvCategory, Channel[]>(
    TV_CHANNEL_GROUPS.filter(({ id }) => id !== "all").map(({ id }) => [id, []]),
  );
  groups.set("favorites", []);
  for (const channel of channels) {
    const entry = catalog.byGroupKey.get(sourceGroupKey(channel));
    for (const [category, rows] of groups) {
      if (belongsToCategory(channel, category, entry)) rows.push(channel);
    }
  }
  groups.set("all", channels);
  return groups;
}

/** Use the actual airing group, preserving an already-selected matching category. */
export function browseCategory(
  channels: readonly Channel[],
  catalog: TvCatalog,
  playing?: Channel,
  selected?: TvCategory | null,
): TvCategory {
  const current =
    playing &&
    channels.find(
      (channel) => sourceGroupKey(channel) === sourceGroupKey(playing),
    );
  if (!current) return selected ?? "all";
  const entry = catalog.byGroupKey.get(sourceGroupKey(current));
  if (selected && belongsToCategory(current, selected, entry))
    return selected;
  return (
    TV_CHANNEL_GROUPS.find(
      ({ id }) => id !== "all" && belongsToCategory(current, id, entry),
    )?.id ?? "all"
  );
}
