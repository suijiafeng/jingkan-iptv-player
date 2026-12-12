import { getLocale, compareLabels, t } from "../i18n/core";
import { COUNTRY_NAMES_EN, LANGUAGE_NAMES_EN } from "../i18n/displayNamesEn";
import {
  COUNTRY_NAMES_HANT,
  LANGUAGE_NAMES_HANT,
} from "../i18n/displayNamesHant";
import { groupLabel, splitGroups, UNGROUPED } from "./channelLabels";
import type { Channel } from "./types";
import { ISO639_3_NAMES, ISO639_3_ONLY, ISO639_3_TO_1 } from "./iso639";
import { COUNTRY_NAMES_ZH, LANGUAGE_NAMES_ZH } from "./displayNamesZh";

export type FacetKind = "country" | "language" | "content";
export const COUNTRY_LANGUAGE_FACETS = ["country", "language"] as const;
export const FACET_KINDS = [...COUNTRY_LANGUAGE_FACETS, "content"] as const;
export interface ChannelFacetSelection {
  country: string | null;
  language: string | null;
  content: string | null;
}
/** 空字符串代表“未标注”条件，仍属于有效筛选。 */
export function hasActiveFacets(
  selection: ChannelFacetSelection,
  kinds: readonly FacetKind[] = FACET_KINDS,
): boolean {
  return kinds.some((kind) => selection[kind] !== null);
}

export interface ChannelFacetOptions {
  countries: string[];
  languages: string[];
  contents: string[];
}
export const EMPTY_FACETS: ChannelFacetSelection = {
  country: null,
  language: null,
  content: null,
};
export const EMPTY_FACET_OPTIONS: ChannelFacetOptions = {
  countries: [],
  languages: [],
  contents: [],
};

// 已分配的 ISO 3166-1 alpha-2 代码，含属地以及 XK（科索沃，
// iptv-org 也使用这一常见的用户分配代码）。绝不根据
// 不从频道标题、URL 或设备位置推断；tvg-id 的唯一来源是
// 仅接受下方严格限定的 iptv-org 格式。
const COUNTRY_CODES = new Set(
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(
    " ",
  ),
);
const COUNTRY_FALLBACK: Record<string, string> = {
  CN: "中国大陆",
  HK: "中国香港",
  MO: "中国澳门",
  TW: "中国台湾",
  US: "美国",
  GB: "英国",
  JP: "日本",
  KR: "韩国",
  KP: "朝鲜",
  SG: "新加坡",
  MY: "马来西亚",
  TH: "泰国",
  VN: "越南",
  IN: "印度",
  ID: "印度尼西亚",
  AU: "澳大利亚",
  NZ: "新西兰",
  CA: "加拿大",
  DE: "德国",
  FR: "法国",
  ES: "西班牙",
  IT: "意大利",
  RU: "俄罗斯",
  BR: "巴西",
  MX: "墨西哥",
  UA: "乌克兰",
  PH: "菲律宾",
  TR: "土耳其",
  ZA: "南非",
  AE: "阿联酋",
};
const COUNTRY_ALIASES: Record<string, string> = {
  china: "CN",
  "people's republic of china": "CN",
  中国大陆: "CN",
  中國大陸: "CN",
  中华人民共和国: "CN",
  中華人民共和國: "CN",
  "hong kong": "HK",
  香港: "HK",
  macau: "MO",
  macao: "MO",
  澳门: "MO",
  澳門: "MO",
  taiwan: "TW",
  台湾: "TW",
  台灣: "TW",
  臺灣: "TW",
  美國: "US",
  英國: "GB",
  德國: "DE",
  韓國: "KR",
  法國: "FR",
  羅馬尼亞: "RO",
  俄国: "RU",
  俄國: "RU",
  馬來西亞: "MY",
  哥倫比亞: "CO",
  卡塔爾: "QA",
  印尼: "ID",
  阿聯酋: "AE",
  約旦: "JO",
  澳大利亞: "AU",
  格魯吉亞: "GE",
  愛爾蘭: "IE",
  阿爾及利亞: "DZ",
  烏克蘭: "UA",
  保加利亞: "BG",
  克羅地亞: "HR",
  新西蘭: "NZ",
  敘利亞: "SY",
  危地馬拉: "GT",
  摩爾多瓦: "MD",
  薩爾瓦多: "SV",
  荷蘭: "NL",
  波斯尼亚: "BA",
  波斯尼亞: "BA",
  索馬里: "SO",
  也門: "YE",
  尼日尼亞: "NG",
  波蘭: "PL",
  馬耳他: "MT",
  白俄羅斯: "BY",
  多明尼加共和国: "DO",
  usa: "US",
  "united states": "US",
  "united states of america": "US",
  uk: "GB",
  "united kingdom": "GB",
  britain: "GB",
  england: "GB",
  "south korea": "KR",
  "republic of korea": "KR",
  "north korea": "KP",
  russia: "RU",
  "czech republic": "CZ",
  turkey: "TR",
  "viet nam": "VN",
};
const LANGUAGE_CODES = new Set(
  "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu".split(
    " ",
  ),
);
const LANGUAGE_ALIASES: Record<string, string> = {
  chinese: "zh",
  中文: "zh",
  汉语: "zh",
  漢語: "zh",
  普通话: "zh",
  普通話: "zh",
  国语: "zh",
  國語: "zh",
  mandarin: "zh",
  cantonese: "yue",
  粤语: "yue",
  粵語: "yue",
  english: "en",
  英语: "en",
  英文: "en",
  japanese: "ja",
  日语: "ja",
  日語: "ja",
  korean: "ko",
  韩语: "ko",
  韓語: "ko",
  french: "fr",
  法语: "fr",
  法語: "fr",
  german: "de",
  德语: "de",
  德語: "de",
  spanish: "es",
  西班牙语: "es",
  西班牙語: "es",
  russian: "ru",
  俄语: "ru",
  俄語: "ru",
  arabic: "ar",
  阿拉伯语: "ar",
  阿拉伯語: "ar",
  العربية: "ar",
  portuguese: "pt",
  葡萄牙语: "pt",
  葡萄牙語: "pt",
  hindi: "hi",
  印地语: "hi",
  印地語: "hi",
  indonesian: "id",
  印尼语: "id",
  印尼語: "id",
  malay: "ms",
  "bahasa melayu": "ms",
  马来语: "ms",
  馬來語: "ms",
  thai: "th",
  泰国语: "th",
  泰國語: "th",
  vietnamese: "vi",
  越南语: "vi",
  越南語: "vi",
  // Explicit language names observed in the downloaded EPG lists. Country-only
  // labels in a language field remain unknown instead of implying a language.
  意大利语: "it",
  意大利語: "it",
  斯洛伐克语: "sk",
  斯洛伐克語: "sk",
  土耳其语: "tr",
  土耳其語: "tr",
  希伯来语: "he",
  乌尔都语: "ur",
  烏爾都語: "ur",
  波斯语: "fa",
  波斯語: "fa",
  希腊语: "el",
  希臘語: "el",
  旁遮普语: "pa",
  旁遮普語: "pa",
  高棉语: "km",
  高棉語: "km",
  乌克兰语: "uk",
  烏克蘭語: "uk",
  克罗地亚语: "hr",
  克羅地亞語: "hr",
  匈牙利语: "hu",
  匈牙利語: "hu",
  泰米尔语: "ta",
  泰米爾語: "ta",
  tamil: "ta",
  索马里语: "so",
  索馬里語: "so",
  波兰语: "pl",
  波蘭語: "pl",
  马耳他语: "mt",
  馬耳他語: "mt",
  eng: "en",
  zho: "zh",
  chi: "zh",
  cmn: "zh",
  jpn: "ja",
  kor: "ko",
  fra: "fr",
  fre: "fr",
  deu: "de",
  ger: "de",
  spa: "es",
  rus: "ru",
  ara: "ar",
  por: "pt",
  hin: "hi",
  ind: "id",
  msa: "ms",
  may: "ms",
  tha: "th",
  vie: "vi",
  ita: "it",
  nld: "nl",
  dut: "nl",
  tur: "tr",
  ukr: "uk",
  pol: "pl",
  ces: "cs",
  cze: "cs",
  ell: "el",
  gre: "el",
  heb: "he",
  iw: "he",
  in: "id",
  ji: "yi",
  ron: "ro",
  rum: "ro",
  fas: "fa",
  per: "fa",
  ben: "bn",
  tam: "ta",
  tel: "te",
  urd: "ur",
};
const LANGUAGE_FALLBACK: Record<string, string> = {
  zh: "中文",
  yue: "粤语",
  en: "英语",
  ja: "日语",
  ko: "韩语",
  fr: "法语",
  de: "德语",
  es: "西班牙语",
  ru: "俄语",
  ar: "阿拉伯语",
  pt: "葡萄牙语",
  hi: "印地语",
  id: "印度尼西亚语",
  ms: "马来语",
  th: "泰语",
  vi: "越南语",
};
// 即使运行时不支持，没有两字母代码的常用语言仍可使用
// 没有 DisplayNames 数据；其它已知的三字母代码使用其注册表。
const THREE_LETTER_LANGUAGES = new Set(
  "ace ast bho ceb chr doi fil gsw hak haw hmn kok mai nan pap sah sat sco syr tet tok wuu yue".split(
    " ",
  ),
);
const knownLanguages = new Map<string, boolean>();

function displayName(
  type: "region" | "language",
  value: string,
  locale = "zh-Hans",
): string | undefined {
  try {
    if (typeof Intl.DisplayNames !== "function") return undefined;
    return new Intl.DisplayNames([locale], { type, fallback: "none" }).of(
      value,
    );
  } catch {
    return undefined;
  }
}

export function isCountryCode(value: unknown): value is string {
  return typeof value === "string" && COUNTRY_CODES.has(value);
}

let countryNames: Map<string, string> | undefined;
function namedCountry(value: string): string | undefined {
  if (!countryNames) {
    countryNames = new Map(Object.entries(COUNTRY_ALIASES));
    for (const code of COUNTRY_CODES) {
      const names = [
        COUNTRY_NAMES_ZH[code],
        (COUNTRY_NAMES_EN as Record<string, string>)[code],
        COUNTRY_FALLBACK[code],
        displayName("region", code),
      ];
      try {
        if (typeof Intl.DisplayNames === "function")
          names.push(
            new Intl.DisplayNames(["en"], {
              type: "region",
              fallback: "none",
            }).of(code),
          );
      } catch {
        /* 名称查询是可选能力；离线时仍可使用 ISO 代码。 */
      }
      for (const name of names)
        if (name) countryNames.set(name.toLowerCase(), code);
    }
  }
  return countryNames.get(value.toLowerCase());
}

/** 限制元数据大小，并保留完整、安全的值，适应 SQLite 的分号存储格式。 */
function normalizeList(
  raw: string | null | undefined,
  normalize: (part: string) => string | undefined,
): string[] {
  const values = new Set<string>();
  for (const part of (raw ?? "").slice(0, 2048).split(/[;,；，|/]+/)) {
    const value = normalize(part.trim());
    if (value) values.add(value);
    if (values.size >= 16) break;
  }
  return [...values];
}

// iptv-org 频道 ID："<Name>.<country>@<feed>"，例如 "CCTV1.cn@SD"。
// 后缀是该数据库的国家字段，已验证所有
// 完整索引中的 11,356 项）；其中“uk”对应 GB。
const IPTV_ORG_ID = /^[A-Za-z0-9][A-Za-z0-9-]*\.([a-z]{2})(?:@[A-Za-z0-9-]+)?$/;

/** tvg-id 符合 iptv-org 数据库格式时返回 true。 */
export function isIptvOrgId(tvgId: string | null | undefined): boolean {
  return !!tvgId && IPTV_ORG_ID.test(tvgId);
}

/**
 * 只从符合 iptv-org 格式的 tvg-id 读取国家。其它 ID 格式不返回国家；
 * 绝不从标题、URL 或自由格式的 ID 猜测。
 */
export function countryFromIptvOrgId(
  tvgId: string | null | undefined,
): string[] {
  const match = tvgId ? IPTV_ORG_ID.exec(tvgId) : null;
  if (!match) return [];
  const code = match[1] === "uk" ? "GB" : match[1].toUpperCase();
  return isCountryCode(code) ? [code] : [];
}

export function normalizeCountries(raw: string | null | undefined): string[] {
  return normalizeList(raw, (part) => {
    const code = part.toUpperCase();
    return isCountryCode(code) ? code : namedCountry(part);
  });
}

function normalizeLanguage(part: string): string | undefined {
  const lower = part.toLowerCase().replace(/_/g, "-");
  if (LANGUAGE_ALIASES[lower]) return LANGUAGE_ALIASES[lower];
  // iptv-org 使用 ISO 639-3（“zho”“spa”）；存储时转换成双字母形式。
  if (ISO639_3_TO_1[lower]) return ISO639_3_TO_1[lower];
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,4}$/.test(lower)) return undefined;
  const [original, ...subtags] = lower.split("-");
  const base = LANGUAGE_ALIASES[original] ?? original;
  if (["und", "mul", "zxx"].includes(base)) return undefined;
  let known = knownLanguages.get(base);
  if (known === undefined) {
    const name = displayName("language", base);
    known =
      LANGUAGE_CODES.has(base) ||
      THREE_LETTER_LANGUAGES.has(base) ||
      ISO639_3_ONLY.has(base) ||
      (!!name && name !== base);
    knownLanguages.set(base, known);
  }
  if (!known) return undefined;
  // 地区、文字和变体必须是明确且有效的 BCP 47 子标签。
  let index = 0;
  const normalized: string[] = [base];
  if (/^[a-z]{4}$/.test(subtags[index] ?? "")) {
    const script = subtags[index++];
    normalized.push(script[0].toUpperCase() + script.slice(1));
  }
  if (/^(?:[a-z]{2}|[0-9]{3})$/.test(subtags[index] ?? "")) {
    const region = subtags[index++].toUpperCase();
    if (!/^[0-9]{3}$/.test(region) && !isCountryCode(region)) return undefined;
    normalized.push(region);
  }
  for (; index < subtags.length; index += 1) {
    const variant = subtags[index];
    if (!/^(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3})$/.test(variant)) return undefined;
    normalized.push(variant);
  }
  const tag = normalized.join("-");
  try {
    return typeof Intl.getCanonicalLocales === "function"
      ? Intl.getCanonicalLocales(tag)[0]
      : tag;
  } catch {
    return undefined;
  }
}

export function normalizeLanguages(raw: string | null | undefined): string[] {
  return normalizeList(raw, normalizeLanguage);
}

export function countryLabel(value: string): string {
  const locale = getLocale();
  if (locale === "en")
    return value
      ? ((COUNTRY_NAMES_EN as Record<string, string>)[value] ?? value)
      : t("未标注");
  return !value
    ? t("未标注")
    : ((locale === "zh-Hant" ? COUNTRY_NAMES_HANT : COUNTRY_NAMES_ZH)[value] ??
        displayName("region", value, locale) ??
        COUNTRY_FALLBACK[value] ??
        value);
}
export function languageLabel(value: string): string {
  const locale = getLocale();
  if (locale === "en")
    return value
      ? ((LANGUAGE_NAMES_EN as Record<string, string>)[value] ?? value)
      : t("未标注");
  if (!value) return t("未标注");
  const names = locale === "zh-Hant" ? LANGUAGE_NAMES_HANT : LANGUAGE_NAMES_ZH;
  // 优先使用静态名称：Android 上的 Hermes 没有 Intl.DisplayNames 数据。
  return (
    names[value] ??
    names[value.split("-")[0]] ??
    displayName("language", value, locale) ??
    LANGUAGE_FALLBACK[value] ??
    ISO639_3_NAMES[value] ??
    value
  );
}
export function facetLabel(kind: FacetKind, value: string | null): string {
  if (value === null) return t("全部");
  if (!value || (kind === "content" && value === UNGROUPED)) return t("未标注");
  return kind === "country"
    ? countryLabel(value)
    : kind === "language"
      ? languageLabel(value)
      : groupLabel(value);
}

export type FacetChannel = Pick<
  Channel,
  "countries" | "languages" | "groupName"
>;
function contentValues(channel: FacetChannel): string[] {
  return splitGroups(channel.groupName).map((value) =>
    value === UNGROUPED ? "" : value,
  );
}

// 固定在较长菜单（超过 200 种语言、160 个国家）的顶部，按
// 按此顺序优先显示；其余按中文排序，未标注项放最后。
const PINNED: Partial<Record<FacetKind, readonly string[]>> = {
  // 通行写法与顺序：中国大陆、中国香港、中国澳门、中国台湾。
  country: ["CN", "HK", "MO", "TW"],
  language: ["zh", "yue", "en"],
};
function sortOptions(values: Set<string>, kind: FacetKind): string[] {
  const pinned = getLocale() === "en" ? [] : (PINNED[kind] ?? []);
  const rank = (value: string) => {
    const index = pinned.indexOf(value);
    return index >= 0 ? index : pinned.length;
  };
  return [...values].sort((left, right) =>
    !left
      ? !right
        ? 0
        : 1
      : !right
        ? -1
        : rank(left) - rank(right) ||
          compareLabels(facetLabel(kind, left), facetLabel(kind, right)),
  );
}
/**
 * 国家和语言菜单始终列出全部选项。有选择时，内容标签仅列出
 * 当前国家和语言下存在频道的分类，同时保留已选分类，
 * 确保用户仍能看到并清除该选择。
 */
export function buildFacetOptions(
  channels: readonly FacetChannel[],
  selection?: ChannelFacetSelection,
): ChannelFacetOptions {
  const countries = new Set<string>();
  const languages = new Set<string>();
  for (const channel of channels) {
    const countryValues = normalizeCountries(channel.countries?.join(";"));
    const languageValues = normalizeLanguages(channel.languages?.join(";"));
    for (const value of countryValues.length ? countryValues : [""])
      countries.add(value);
    for (const value of languageValues.length ? languageValues : [""])
      languages.add(value);
  }
  return {
    countries: sortOptions(countries, "country"),
    languages: sortOptions(languages, "language"),
    contents: contentOptions(channels, selection),
  };
}
export function contentOptions(
  channels: readonly FacetChannel[],
  selection?: ChannelFacetSelection,
): string[] {
  const contents = new Set<string>();
  const scope = selection && { ...selection, content: null };
  for (const channel of channels)
    if (!scope || matchesChannelFacets(channel, scope))
      for (const value of contentValues(channel)) contents.add(value);
  if (selection?.content != null) contents.add(selection.content);
  return sortOptions(contents, "content");
}
export function matchesChannelFacets(
  channel: FacetChannel,
  selection: ChannelFacetSelection,
): boolean {
  const countries = normalizeCountries(channel.countries?.join(";"));
  const languages = normalizeLanguages(channel.languages?.join(";"));
  const matches = (values: string[], value: string | null) =>
    value === null || (value === "" ? !values.length : values.includes(value));
  return (
    matches(countries, selection.country) &&
    matches(languages, selection.language) &&
    (selection.content === null ||
      contentValues(channel).includes(
        selection.content === UNGROUPED ? "" : selection.content,
      ))
  );
}
