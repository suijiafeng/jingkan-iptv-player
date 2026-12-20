import type { Repository } from "../../data/repository";

export interface TvPreferences {
  fontSize: "standard" | "large";
  background: "light" | "medium" | "dark";
  contentFit: "contain" | "cover" | "fill";
  autoFallback: boolean;
  hideUnavailable: boolean;
  allowPrivateNetwork: boolean;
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
  allowPrivateNetwork: false,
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
    allowPrivateNetwork:
      typeof value.allowPrivateNetwork === "boolean"
        ? value.allowPrivateNetwork
        : false,
  };
}

function cycle<T>(choices: readonly T[], current: T): T {
  return choices[(choices.indexOf(current) + 1) % choices.length];
}

export type TvPreferenceAction = keyof TvPreferences | "enablePrivateNetwork";

function nextPreference(
  current: TvPreferences,
  key: TvPreferenceAction,
): TvPreferences {
  switch (key) {
    case "enablePrivateNetwork":
      return { ...current, allowPrivateNetwork: true };
    case "contentFit":
      return {
        ...current,
        contentFit: cycle(
          ["contain", "cover", "fill"] as const,
          current.contentFit,
        ),
      };
    case "background":
      return {
        ...current,
        background: cycle(
          ["light", "medium", "dark"] as const,
          current.background,
        ),
      };
    case "fontSize":
      return {
        ...current,
        fontSize: current.fontSize === "large" ? "standard" : "large",
      };
    case "autoFallback":
    case "hideUnavailable":
    case "allowPrivateNetwork":
      return { ...current, [key]: !current[key] };
  }
}

/** 遥控器按键按顺序生效，保存失败后从最近已写入的设置继续。 */
export function createTvPreferenceQueue(
  repo: Pick<Repository, "setSetting">,
  initial: TvPreferences,
  onSaved: (value: TvPreferences) => void,
) {
  let saved = initial;
  let tail = Promise.resolve();
  return (key: TvPreferenceAction) => {
    const write = tail.then(async () => {
      const next = nextPreference(saved, key);
      await repo.setSetting(TV_PREFERENCES_KEY, next);
      saved = next;
      onSaved(next);
    });
    tail = write.catch(() => undefined);
    return write;
  };
}
