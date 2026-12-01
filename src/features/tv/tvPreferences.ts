import type { Repository } from "../../data/repository";

export interface TvPreferences {
  fontSize: "standard" | "large";
  background: "light" | "medium" | "dark";
  contentFit: "contain" | "cover" | "fill";
  autoFallback: boolean;
  hideUnavailable: boolean;
}

export const TV_PREFERENCES_KEY = "tv.preferences";
export const TV_LAST_CHANNEL_KEY = "tv.lastChannel";
export const TV_CHOOSER_TIMEOUT_MS = 6000;
export const defaultTvPreferences: TvPreferences = {
  fontSize: "standard",
  background: "light",
  contentFit: "contain",
  autoFallback: true,
  hideUnavailable: true,
};
export const tvPanelBackground: Record<TvPreferences["background"], string> = {
  light: "rgba(14, 26, 39, 0.91)",
  medium: "rgba(12, 22, 34, 0.96)",
  dark: "rgba(8, 15, 24, 0.99)",
};

export async function readTvPreferences(
  repo: Repository,
): Promise<TvPreferences> {
  const value = await repo.getSetting(TV_PREFERENCES_KEY, defaultTvPreferences);
  return {
    fontSize: value.fontSize === "large" ? "large" : "standard",
    background: ["light", "medium", "dark"].includes(value.background)
      ? value.background
      : "light",
    contentFit: ["contain", "cover", "fill"].includes(value.contentFit)
      ? value.contentFit
      : "contain",
    autoFallback:
      typeof value.autoFallback === "boolean" ? value.autoFallback : true,
    hideUnavailable:
      typeof value.hideUnavailable === "boolean" ? value.hideUnavailable : true,
  };
}
