import type { MessageKey } from "../../i18n/zhHans";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { t } from "../../i18n/core";
import { createThemedStyles, type } from "../../theme";

const SECTIONS: { title: MessageKey; paragraphs: MessageKey[] }[] = [
  {
    title: "about.player",
    paragraphs: ["about.introduction", "about.playlistSupport"],
  },
  {
    title: "about.privacy",
    paragraphs: [
      "about.localStorage",
      "about.externalRequests",
      "about.deletion",
      "about.backups",
    ],
  },
  {
    title: "about.backgroundPlayback",
    paragraphs: ["about.backgroundDescription"],
  },
  { title: "about.network", paragraphs: ["consent.network.disclosure"] },
  {
    title: "about.logosAndRegion",
    paragraphs: [
      "about.logosDescription",
      "about.regionDescription",
      "about.languageEnrichment",
    ],
  },
  {
    title: "about.openSource",
    paragraphs: ["about.licenses"],
  },
];

export function About() {
  const aboutStyles = useAboutStyles();
  return (
    <ScrollView contentContainerStyle={aboutStyles.content}>
      {SECTIONS.map(({ title, paragraphs }) => (
        <View key={title} style={aboutStyles.section}>
          <Text accessibilityRole="header" style={aboutStyles.sectionTitle}>
            {t(title)}
          </Text>
          {paragraphs.map((paragraph) => (
            <Text key={paragraph} style={aboutStyles.paragraph}>
              {t(paragraph)}
            </Text>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const useAboutStyles = createThemedStyles(({ styles, colors }) => ({
  content: { ...styles.content, gap: 20 },
  section: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  sectionTitle: { ...styles.heading },
  paragraph: { ...type.muted, color: colors.muted, lineHeight: 22 },
}));
