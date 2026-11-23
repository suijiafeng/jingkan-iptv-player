/**
 * Canonical Chinese category identifiers preserved internally across parsing,
 * filtering, storage, and backups. Translated strictly at display time.
 */
const BUILTIN_CATEGORY_ALIASES: Record<string, string> = {
  general: '综合',
  '综合': '综合',
  '综合频道': '综合',
  cctv: '央视',
  '央视': '央视',
  '央视频道': '央视',
  satellite: '卫视',
  '卫视': '卫视',
  '卫视频道': '卫视',
  movies: '影视',
  movie: '影视',
  cinema: '影视',
  '影视': '影视',
  '电影': '影视',
  sports: '体育',
  sport: '体育',
  '体育': '体育',
  news: '新闻',
  '新闻': '新闻',
  '资讯': '新闻',
  kids: '少儿',
  children: '少儿',
  animation: '少儿',
  '少儿': '少儿',
  '动漫': '少儿',
  documentary: '纪录片',
  '纪录片': '纪录片',
  '纪实': '纪录片',
  music: '音乐',
  '音乐': '音乐',
  international: '国际',
  '国际': '国际',
  ungrouped: '未分组',
  uncategorized: '未分组',
  '未分组': '未分组',
  other: '未分组',
};

/**
 * Offline language lookup table aligned with iptv-org country suffix conventions.
 */
const DEFAULT_LANGUAGE_BY_COUNTRY_CODE: Record<string, string> = {
  cn: 'zh',
  hk: 'zh',
  tw: 'zh',
  mo: 'zh',
  sg: 'zh',
  us: 'en',
  gb: 'en',
  uk: 'en',
  au: 'en',
  ca: 'en',
  nz: 'en',
  jp: 'ja',
  kr: 'ko',
  fr: 'fr',
  de: 'de',
  es: 'es',
  it: 'it',
  ru: 'ru',
  ar: 'ar',
};

/**
 * Normalizes known built-in group aliases to canonical Chinese identifiers,
 * while preserving custom user-defined group names verbatim.
 */
export function normalizeCategoryGroup(rawGroup?: string): string {
  const trimmedGroup = (rawGroup ?? '').trim();
  if (!trimmedGroup) return '未分组';

  const normalizedKey = trimmedGroup.toLowerCase();
  return BUILTIN_CATEGORY_ALIASES[normalizedKey] ?? trimmedGroup;
}

/**
 * Infers standard resolution or quality labels (4K, 1080p, 720p, HD, SD) from free text.
 */
export function inferQualityFromText(sourceText: string): string | undefined {
  const match = sourceText.match(/\b(4K|2160p|1080p|720p|576p|480p|UHD|FHD|HD|SD)\b/i);
  if (!match) return undefined;

  const qualityToken = match[1].toUpperCase();
  if (qualityToken === '2160P' || qualityToken === 'UHD') return '4K';
  if (qualityToken === 'FHD' || qualityToken === '1080P') return '1080p';
  if (qualityToken === '720P') return '720p';
  if (qualityToken === '480P' || qualityToken === '576P') return qualityToken.toLowerCase();
  return qualityToken;
}

/**
 * Infers missing country and language metadata from standard `Channel.cc` tvg-id suffixes
 * or channel script heuristics.
 */
export function inferLanguageAndCountryFromTvgId(
  tvgId?: string,
  channelName?: string
): { country?: string; language?: string } {
  let country: string | undefined;
  let language: string | undefined;

  if (tvgId) {
    const baseIdentifier = tvgId.split('@')[0].trim();
    const segments = baseIdentifier.split('.');
    if (segments.length >= 2) {
      const countrySuffix = segments[segments.length - 1].toLowerCase();
      if (/^[a-z]{2}$/.test(countrySuffix)) {
        country = countrySuffix.toUpperCase();
        language = DEFAULT_LANGUAGE_BY_COUNTRY_CODE[countrySuffix];
      }
    }
  }

  if (!language && channelName) {
    if (/[\u4e00-\u9fff]/.test(channelName)) {
      language = 'zh';
    } else if (/[\u3040-\u30ff]/.test(channelName)) {
      language = 'ja';
    } else if (/[\uac00-\ud7af]/.test(channelName)) {
      language = 'ko';
    }
  }

  return { country, language };
}
