import { LANGUAGE_SETTING, parseLanguagePreference, t } from "../i18n/core";
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_SETTING,
  themeOptions,
} from "../features/settings/themePreference";
import type { SqlExecutor } from "./sql";

export class BackupError extends Error {
  constructor(message = t("backup.error.invalid")) {
    super(message);
  }
}

// 仅复制白名单中的偏好。联网、台标许可和历史记录始终留在原设备上。
const defaults = {
  mobileWarning: true,
  miniPlayer: true,
  backgroundPlayback: true,
  [THEME_SETTING]: DEFAULT_THEME_PREFERENCE,
  [LANGUAGE_SETTING]: "system",
};
const keys = Object.keys(defaults);
export type BackupPreferences = Record<string, boolean | string>;

export function readPreferences(
  saved: Record<string, unknown>,
): BackupPreferences {
  const preferences: BackupPreferences = { ...defaults };
  // mobileWarning 是最初版本的必填字段，其余字段缺失时兼容旧备份。
  if (typeof saved.mobileWarning !== "boolean") throw new BackupError();
  for (const key of keys) {
    const value = saved[key];
    if (value === undefined) continue;
    if (key === THEME_SETTING) {
      if (
        typeof value !== "string" ||
        !themeOptions.some((option) => option === value)
      )
        throw new BackupError();
    } else if (key === LANGUAGE_SETTING) {
      if (typeof value !== "string" || parseLanguagePreference(value) !== value)
        throw new BackupError();
    } else if (typeof value !== "boolean") throw new BackupError();
    preferences[key] = value;
  }
  return preferences;
}

export async function readStoredPreferences(tx: SqlExecutor) {
  const rows = await tx.getAllAsync<{ key: string; value: string }>(
    `SELECT key,value FROM settings WHERE key IN (${keys.map(() => "?").join(",")})`,
    keys,
  );
  const saved: Record<string, unknown> = { ...defaults };
  for (const { key, value } of rows) {
    try {
      saved[key] = JSON.parse(value);
    } catch {
      throw new BackupError();
    }
  }
  // 旧版应用仍读取这两个字段。
  return {
    ...readPreferences(saved),
    skipUnreachable: true,
    swipeReverse: false,
  };
}

export async function restorePreferences(
  tx: SqlExecutor,
  preferences: BackupPreferences,
) {
  for (const key of keys)
    await tx.runAsync("INSERT INTO settings(key,value) VALUES(?,?)", [
      key,
      JSON.stringify(preferences[key]),
    ]);
}
