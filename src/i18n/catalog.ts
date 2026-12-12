import { COUNTRY_NAMES_ZH, LANGUAGE_NAMES_ZH } from "../domain/displayNamesZh";
import { COUNTRY_NAMES_EN, LANGUAGE_NAMES_EN } from "./displayNamesEn";
import { COUNTRY_NAMES_HANT, LANGUAGE_NAMES_HANT } from "./displayNamesHant";
import { COUNTRY_NAMES_ES, LANGUAGE_NAMES_ES } from "./displayNamesEs";
import { COUNTRY_NAMES_FR, LANGUAGE_NAMES_FR } from "./displayNamesFr";
import { COUNTRY_NAMES_RU, LANGUAGE_NAMES_RU } from "./displayNamesRu";
import { es, esOne } from "./es";
import { fr, frOne } from "./fr";
import { ru, ruOne, ruMany } from "./ru";
import { en, enSingular } from "./en";
import { zhHans, type MessageKey } from "./zhHans";
import { zhHant } from "./zhHant";

export type { MessageKey } from "./zhHans";
type Names = Readonly<Record<string, string>>;
type PluralForms = Partial<
  Record<Intl.LDMLPluralRule, Partial<Record<MessageKey, string>>>
>;

interface LanguagePack {
  label: string;
  aliases?: readonly string[];
  messages: Readonly<Record<MessageKey, string>>;
  plurals?: PluralForms;
  pluralFallback?: (count: number) => Intl.LDMLPluralRule;
  countries?: Names;
  languages?: Names;
  unlistedName?: "code";
  pinned?: Partial<
    Record<"country" | "language" | "content", readonly string[]>
  >;
}

function russianPlural(count: number): Intl.LDMLPluralRule {
  const value = Math.abs(count);
  if (!Number.isInteger(value)) return "other";
  const last = value % 10;
  const lastTwo = value % 100;
  if (last === 1 && lastTwo !== 11) return "one";
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return "few";
  return "many";
}

const chinesePins = {
  country: ["CN", "HK", "MO", "TW"],
  language: ["zh", "yue", "en"],
};
const catalog = {
  "zh-Hans": {
    label: "简体中文",
    aliases: ["zh"],
    messages: zhHans,
    countries: COUNTRY_NAMES_ZH,
    languages: LANGUAGE_NAMES_ZH,
    pinned: chinesePins,
  },
  "zh-Hant": {
    label: "繁體中文",
    aliases: ["zh-TW", "zh-HK", "zh-MO"],
    messages: zhHant,
    countries: COUNTRY_NAMES_HANT,
    languages: LANGUAGE_NAMES_HANT,
    pinned: chinesePins,
  },
  en: {
    label: "English",
    messages: en,
    plurals: { one: enSingular },
    pluralFallback: (count) => (Math.abs(count) === 1 ? "one" : "other"),
    countries: COUNTRY_NAMES_EN,
    languages: LANGUAGE_NAMES_EN,
    unlistedName: "code",
  },
  es: {
    label: "Español",
    messages: es,
    plurals: { one: esOne },
    pluralFallback: (count) => (Math.abs(count) === 1 ? "one" : "other"),
    countries: COUNTRY_NAMES_ES,
    languages: LANGUAGE_NAMES_ES,
  },
  fr: {
    label: "Français",
    messages: fr,
    plurals: { one: frOne },
    pluralFallback: (count) => (Math.abs(count) < 2 ? "one" : "other"),
    countries: COUNTRY_NAMES_FR,
    languages: LANGUAGE_NAMES_FR,
  },
  ru: {
    label: "Русский",
    messages: ru,
    plurals: { one: ruOne, many: ruMany },
    pluralFallback: russianPlural,
    countries: COUNTRY_NAMES_RU,
    languages: LANGUAGE_NAMES_RU,
  },
} satisfies Record<string, LanguagePack>;

export type Locale = keyof typeof catalog;
export const defaultLocale: Locale = "en";
export const supportedLocales: readonly Locale[] = Object.keys(
  catalog,
) as Locale[];
export const languagePack = (locale: Locale): LanguagePack => catalog[locale];
export const isLocale = (value: unknown): value is Locale =>
  typeof value === "string" && Object.hasOwn(catalog, value);

const systemTags = new Map<string, Locale>();
for (const locale of supportedLocales) {
  for (const tag of [locale, ...(languagePack(locale).aliases ?? [])])
    systemTags.set(tag.toLowerCase(), locale);
}

export function resolveLocale(
  tags: string | readonly string[] | undefined | null,
): Locale {
  for (const tag of typeof tags === "string" ? [tags] : (tags ?? [])) {
    let candidate = tag.toLowerCase().replace(/_/g, "-");
    while (candidate) {
      const locale = systemTags.get(candidate);
      if (locale) return locale;
      const end = candidate.lastIndexOf("-");
      if (end < 0) break;
      candidate = candidate.slice(0, end);
    }
  }
  return defaultLocale;
}
