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
  light: "rgba(11, 17, 21, 0.48)",
  medium: "rgba(11, 17, 21, 0.66)",
  dark: "rgba(11, 17, 21, 0.84)",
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
