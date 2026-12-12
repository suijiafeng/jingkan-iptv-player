import type { Repository } from "../../data/repository";
import { t, type LanguagePreference } from "../../i18n/core";
import { saveLanguagePreference } from "../../i18n/preferences";
import { useLanguage } from "../../i18n/react";
import { SettingChoice } from "./SettingChoice";
import { SettingIcon } from "./SettingIcon";

export function LanguageSettings({
  repo,
}: {
  repo: Repository | null | undefined;
}) {
  const { preference } = useLanguage();
  return (
    <SettingChoice<LanguagePreference>
      title={t("界面语言")}
      icon={<SettingIcon name="language" />}
      preference={preference}
      choices={[
        { value: "system", label: t("跟随系统") },
        {
          value: "zh-Hans",
          label: "简体中文",
          accessibilityLanguage: "zh-Hans",
        },
        {
          value: "zh-Hant",
          label: "繁體中文",
          accessibilityLanguage: "zh-Hant",
        },
        { value: "en", label: "English", accessibilityLanguage: "en" },
      ]}
      onSave={repo ? (value) => saveLanguagePreference(repo, value) : undefined}
      saveError={t("语言设置未保存，请重试")}
    />
  );
}
