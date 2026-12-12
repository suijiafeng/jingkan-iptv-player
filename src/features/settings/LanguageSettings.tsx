import type { Repository } from "../../data/repository";
import { t, type LanguagePreference } from "../../i18n/core";
import { languagePack, supportedLocales } from "../../i18n/catalog";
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
      title={t("settings.appearance.language")}
      icon={<SettingIcon name="language" />}
      preference={preference}
      choices={[
        { value: "system", label: t("settings.appearance.system") },
        ...supportedLocales.map((locale) => ({
          value: locale,
          label: languagePack(locale).label,
          accessibilityLanguage: locale,
        })),
      ]}
      onSave={repo ? (value) => saveLanguagePreference(repo, value) : undefined}
      saveError={t("settings.appearance.languageSaveFailed")}
    />
  );
}
