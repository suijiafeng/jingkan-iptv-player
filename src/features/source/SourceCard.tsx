import { t } from "../../i18n/core";
import { Pressable, Text, View } from "react-native";
import { MobileSwitch } from "../../components/MobileSwitch";
import type { Source } from "../../domain/types";
import { createThemedStyles, useTheme, type } from "../../theme";

export function SourceCard({
  source,
  label,
  saving,
  onOpen,
  onEnabledChange,
}: {
  source: Source;
  label: string;
  saving: boolean;
  onOpen: () => void;
  onEnabledChange: (enabled: boolean) => void;
}) {
  const { styles } = useTheme();
  const cardStyles = useCardStyles();
  return (
    <View style={cardStyles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={t("playlist.edit.title")}
        disabled={saving}
        onPress={onOpen}
        style={({ pressed }) => [
          cardStyles.details,
          pressed && { opacity: 0.7 },
        ]}
      >
        <View style={cardStyles.text}>
          <Text numberOfLines={2} style={cardStyles.title}>
            {label}
          </Text>
          <Text style={styles.caption}>
            {source.enabled
              ? t("playlist.edit.visibleCount", {
                  visible: source.visibleChannelCount ?? source.channelCount,
                  count: source.channelCount,
                })
              : t("source.disabledCount", { count: source.channelCount })}
          </Text>
        </View>
      </Pressable>
      <MobileSwitch
        accessibilityLabel={t("source.enableNamed", { sourceName: label })}
        value={source.enabled}
        onValueChange={onEnabledChange}
      />
    </View>
  );
}

const useCardStyles = createThemedStyles(({ colors }) => ({
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    paddingRight: 12,
    backgroundColor: colors.surface,
  },
  details: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 64,
    padding: 14,
  },
  text: { flex: 1, gap: 4 },
  title: { ...type.rowTitle, color: colors.text },
}));
