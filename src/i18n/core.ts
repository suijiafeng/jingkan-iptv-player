import {
  defaultLocale,
  isLocale,
  languagePack,
  resolveLocale,
  type Locale,
  type MessageKey,
} from "./catalog";

import type { zhHans } from "./zhHans";

export { resolveLocale, type Locale } from "./catalog";
export type LanguagePreference = "system" | Locale;
export const LANGUAGE_SETTING = "interfaceLanguage";
const listeners = new Set<() => void>();
let systemLocale: Locale = defaultLocale;
let snapshot: { preference: LanguagePreference; locale: Locale } = {
  preference: "system",
  locale: systemLocale,
};

export function parseLanguagePreference(value: unknown): LanguagePreference {
  return isLocale(value) ? value : "system";
}
function publish(preference: LanguagePreference) {
  const locale = preference === "system" ? systemLocale : preference;
  if (snapshot.preference === preference && snapshot.locale === locale) return;
  snapshot = { preference, locale };
  listeners.forEach((listener) => listener());
}
export const getLanguageSnapshot = () => snapshot;
export const getLocale = () => snapshot.locale;
export const subscribeLanguage = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function setSystemLanguage(
  languageTag: Parameters<typeof resolveLocale>[0],
) {
  systemLocale = resolveLocale(languageTag);
  publish(snapshot.preference);
}
export function setLanguagePreference(value: LanguagePreference) {
  publish(parseLanguagePreference(value));
}

const pluralRules = new Map<Locale, Intl.PluralRules | null>();

type ParameterNames<Text extends string> =
  Text extends `${string}{${infer Name}}${infer Rest}`
    ? Name | ParameterNames<Rest>
    : never;

type TranslationArgs<Key extends MessageKey> = Key extends MessageKey
  ? [ParameterNames<(typeof zhHans)[Key]>] extends [never]
    ? []
    : [
        values: {
          [Name in ParameterNames<(typeof zhHans)[Key]>]: Name extends "count"
            ? number
            : string | number;
        },
      ]
  : never;

// 每条文案以完整句子为单位，插值不改变用户输入或持久数据。
export function t<Key extends MessageKey>(
  key: Key,
  ...args: TranslationArgs<NoInfer<Key>>
): string;
// eslint-disable-next-line id-length -- Conventional translation helper.
export function t(
  key: MessageKey,
  values: Record<string, string | number | null | undefined> = {},
): string {
  const locale = getLocale();
  const pack = languagePack(locale);
  let template = pack.messages[key];
  const count = Number(values.count);
  if (pack.plurals && values.count != null && Number.isFinite(count)) {
    let rules = pluralRules.get(locale);
    if (rules === undefined) {
      rules =
        typeof Intl.PluralRules === "function" &&
        Intl.PluralRules.supportedLocalesOf(locale).length
          ? new Intl.PluralRules(locale)
          : null;
      pluralRules.set(locale, rules);
    }
    const category =
      rules?.select(count) ?? pack.pluralFallback?.(count) ?? "other";
    const form = pack.plurals[category]?.[key];
    if (typeof form === "string") template = form;
  }
  return template.replace(/\{(\w+)\}/g, (token, name: string) => {
    const value = values[name];
    if (value === undefined || value === null) return token;
    return typeof value === "number" ? formatNumber(value) : value;
  });
}

export function formatNumber(
  value: number,
  options: Intl.NumberFormatOptions = { maximumFractionDigits: 2 },
): string {
  return new Intl.NumberFormat(getLocale(), options).format(value);
}
const collators = new Map<Locale, Intl.Collator>();
export function compareLabels(left: string, right: string): number {
  const locale = getLocale();
  let collator = collators.get(locale);
  if (!collator) {
    collator = new Intl.Collator(locale);
    collators.set(locale, collator);
  }
  return collator.compare(left, right);
}
export function formatRelativeDays(days: number): string {
  try {
    return new Intl.RelativeTimeFormat(getLocale(), { numeric: "auto" }).format(
      -days,
      "day",
    );
  } catch {
    if (days === 0) return t("date.today");
    if (days === 1) return t("date.yesterday");
    return t("date.daysAgo", { count: days });
  }
}
