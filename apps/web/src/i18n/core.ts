import type { LanguagePreference, ResolvedLocale } from '../types';
import {
  CATEGORY_EN_MAP,
  COUNTRY_NAMES_EN,
  COUNTRY_NAMES_ZH,
  EN_MESSAGES,
  LANGUAGE_NAMES_EN,
  LANGUAGE_NAMES_ZH,
  QUALITY_EN_MAP,
} from './en';

export function resolveLocale(
  pref: LanguagePreference,
  systemLanguage?: string
): ResolvedLocale {
  if (pref === 'zh-CN') return 'zh-CN';
  if (pref === 'en') return 'en';

  const navLang =
    systemLanguage ??
    (typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  if (navLang.toLowerCase().startsWith('zh')) {
    return 'zh-CN';
  }
  return 'en';
}

function formatPluralMessage(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;

  // Handle simple ICU plural expressions like `{count, plural, one {channel} other {channels}}`
  const withPlurals = template.replace(
    /\{(\w+),\s*plural,\s*one\s*\{([^}]*)\}\s*other\s*\{([^}]*)\}\}/g,
    (_match, key: string, oneForm: string, otherForm: string) => {
      const value = Number(params[key] ?? 0);
      return value === 1 ? oneForm : otherForm;
    }
  );

  return withPlurals.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const val = params[key];
    return val === undefined ? `{${key}}` : String(val);
  });
}

/**
 * Translates a Chinese source string key into the active locale.
 */
export function t(
  locale: ResolvedLocale,
  zhKey: string,
  params?: Record<string, string | number>
): string {
  const raw = locale === 'en' ? (EN_MESSAGES[zhKey] ?? zhKey) : zhKey;
  return formatPluralMessage(raw, params);
}

/**
 * Translates built-in canonical Chinese categories at render time ONLY.
 * Custom groups are returned verbatim.
 */
export function translateCategory(locale: ResolvedLocale, canonicalGroup: string): string {
  if (locale === 'zh-CN') return canonicalGroup;
  return CATEGORY_EN_MAP[canonicalGroup] ?? canonicalGroup;
}

export function translateQuality(locale: ResolvedLocale, quality?: string): string | undefined {
  if (!quality) return undefined;
  if (locale === 'zh-CN') return quality;
  return QUALITY_EN_MAP[quality] ?? quality;
}

export function translateCountry(locale: ResolvedLocale, code?: string): string | undefined {
  if (!code) return undefined;
  const upper = code.trim().toUpperCase();
  const staticMap = locale === 'en' ? COUNTRY_NAMES_EN : COUNTRY_NAMES_ZH;
  if (staticMap[upper]) return staticMap[upper];

  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const display = new Intl.DisplayNames([locale], { type: 'region' });
      const resolved = display.of(upper);
      if (resolved) return resolved;
    }
  } catch {
    // Fallback to code
  }
  return upper;
}

export function translateLanguage(locale: ResolvedLocale, code?: string): string | undefined {
  if (!code) return undefined;
  const lower = code.trim().toLowerCase();
  const staticMap = locale === 'en' ? LANGUAGE_NAMES_EN : LANGUAGE_NAMES_ZH;
  if (staticMap[lower]) return staticMap[lower];

  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const display = new Intl.DisplayNames([locale], { type: 'language' });
      const resolved = display.of(lower);
      if (resolved) return resolved;
    }
  } catch {
    // Fallback to code
  }
  return lower.toUpperCase();
}

export function formatRelativeTime(
  locale: ResolvedLocale,
  timestampMs: number,
  nowMs: number = Date.now()
): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) {
    return locale === 'en' ? 'Just now' : '刚刚';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return locale === 'en' ? `${diffMin} min ago` : `${diffMin} 分钟前`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return locale === 'en' ? `${diffHr} hr ago` : `${diffHr} 小时前`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) {
    return locale === 'en'
      ? `${diffDay} ${diffDay === 1 ? 'day' : 'days'} ago`
      : `${diffDay} 天前`;
  }
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(timestampMs));
  } catch {
    return new Date(timestampMs).toISOString().slice(0, 10);
  }
}

export function formatNumber(locale: ResolvedLocale, value: number): string {
  try {
    return new Intl.NumberFormat(locale).format(value);
  } catch {
    return String(value);
  }
}

/**
 * Local region detection derived strictly from system language & timezone.
 * Never performs IP geolocation or GPS lookup.
 */
export function detectLocalRegion(
  locale: ResolvedLocale,
  navLang?: string,
  timeZone?: string
): {
  regionCode: string;
  regionLabel: string;
  timeZone: string;
  systemLanguage: string;
} {
  const sysLang =
    navLang ?? (typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  const tz =
    timeZone ??
    (typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      : 'UTC');

  let regionCode = 'CN';
  const langParts = sysLang.split(/[-_]/);
  if (langParts.length >= 2 && /^[A-Za-z]{2}$/.test(langParts[langParts.length - 1])) {
    regionCode = langParts[langParts.length - 1].toUpperCase();
  } else if (tz.startsWith('Asia/Shanghai') || tz.startsWith('Asia/Chongqing')) {
    regionCode = 'CN';
  } else if (tz.startsWith('Asia/Hong_Kong')) {
    regionCode = 'HK';
  } else if (tz.startsWith('Asia/Taipei')) {
    regionCode = 'TW';
  } else if (tz.startsWith('Asia/Tokyo')) {
    regionCode = 'JP';
  } else if (tz.startsWith('America/')) {
    regionCode = 'US';
  } else if (tz.startsWith('Europe/London')) {
    regionCode = 'GB';
  }

  return {
    regionCode,
    regionLabel: translateCountry(locale, regionCode) ?? regionCode,
    timeZone: tz,
    systemLanguage: sysLang,
  };
}
