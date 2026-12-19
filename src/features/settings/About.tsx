import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { t } from "../../i18n/core";
import { useTheme } from "../../theme";
import { Button } from "../../components/ui";
import { BottomSheet } from "../common/BottomSheet";
import { Chevron, SettingRow, SettingSection } from "./SettingRows";
import { SettingIcon } from "./SettingIcon";

const sections = [
  {
    title: "about.player",
    icon: "sources",
    paragraphs: [
      "about.introduction",
      "about.playlistSupport",
      "about.backgroundDescription",
    ],
  },
  {
    title: "about.privacy",
    icon: "backup",
    paragraphs: [
      "about.localStorage",
      "about.externalRequests",
      "about.deletion",
      "about.backups",
    ],
  },
  {
    title: "about.network",
    icon: "network",
    paragraphs: ["consent.network.disclosure", "about.logosDescription"],
  },
  { title: "about.openSource", icon: "about", paragraphs: ["about.licenses"] },
] as const;

export function About({
  version,
  onUpdate,
  onInstallTv,
}: {
  version: string;
  onUpdate: () => void;
  onInstallTv?: () => void;
}) {
  const { styles } = useTheme();
  const [section, setSection] = useState<(typeof sections)[number]>();
  const close = () => setSection(undefined);
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SettingSection>
        <SettingRow
          title={t("update.check")}
          value={version}
          trailing={<Chevron />}
          icon={<SettingIcon name="version" />}
          onPress={onUpdate}
        />
        {onInstallTv && (
          <SettingRow
            title={t("tvInstall.title")}
            icon={<SettingIcon name="tv" />}
            trailing={<Chevron />}
            onPress={onInstallTv}
          />
        )}
      </SettingSection>
      <SettingSection label={t("about.details")}>
        {sections.map((item) => (
          <SettingRow
            key={item.title}
            title={t(item.title)}
            trailing={<Chevron />}
            icon={<SettingIcon name={item.icon} />}
            onPress={() => setSection(item)}
          />
        ))}
      </SettingSection>
      <BottomSheet visible={!!section} close={close}>
        {section && (
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={styles.heading}>
              {t(section.title)}
            </Text>
            {section.paragraphs.map((key) => (
              <Text key={key} style={styles.muted}>
                {t(key)}
              </Text>
            ))}
          </ScrollView>
        )}
        <Button
          style={{ margin: 16 }}
          secondary
          label={t("common.done")}
          onPress={close}
        />
      </BottomSheet>
    </ScrollView>
  );
}
