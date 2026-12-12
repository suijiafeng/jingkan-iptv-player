import type { MessageKey } from "../../i18n/zhHans";
import type { Repository } from "../../data/repository";
import type { ThemeMode } from "../../theme";

export type ThemePreference = ThemeMode | "system";

export const DEFAULT_THEME_PREFERENCE: ThemePreference = "dark";
export const THEME_SETTING = "interfaceTheme";
export const themeOptions = ["light", "dark", "system"] as const;

export const themeLabels: Record<ThemePreference, MessageKey> = {
  light: "settings.appearance.light",
  dark: "settings.appearance.dark",
  system: "settings.appearance.system",
};

export async function readThemePreference(
  repo: Pick<Repository, "getSetting">,
): Promise<ThemePreference> {
  const saved = await repo.getSetting<unknown>(
    THEME_SETTING,
    DEFAULT_THEME_PREFERENCE,
  );
  return saved === "light" || saved === "dark" || saved === "system"
    ? saved
    : DEFAULT_THEME_PREFERENCE;
}
