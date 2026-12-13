import { SettingIcon } from "../settings/SettingIcon";
import { Chevron } from "../settings/SettingRows";
import { getLocale, t } from "../../i18n/core";
import { Pressable, Text, View } from "react-native";
import { MobileSwitch } from "../../components/MobileSwitch";
import type { Source } from "../../domain/types";
import { createThemedStyles, useTheme, type } from "../../theme";

export function sourceDate(at: number) {
  return new Date(at).toLocaleString(getLocale(), {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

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
  const { styles, colors } = useTheme();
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
        <View style={cardStyles.icon}>
          <SettingIcon
            name={source.kind === "file" ? "sources" : "network"}
            color={colors.muted}
          />
        </View>
        <View style={cardStyles.text}>
          <Text numberOfLines={2} style={cardStyles.title}>
            {label}
          </Text>
          <Text style={[styles.caption, cardStyles.numeric]}>
            {t(source.kind === "url" ? "source.subscription" : "source.local")}{" "}
            ·{" "}
            {source.enabled
              ? t("playlist.edit.visibleCount", {
                  visible: source.visibleChannelCount ?? source.channelCount,
                  count: source.channelCount,
                })
              : t("source.disabledCount", { count: source.channelCount })}
          </Text>
          <Text style={[styles.caption, cardStyles.numeric]}>
            {t("source.updated", { date: sourceDate(source.lastSuccessAt) })}
          </Text>
        </View>
        <Chevron />
      </Pressable>
      <MobileSwitch
        accessibilityLabel={t("source.enableNamed", { sourceName: label })}
        disabled={saving}
        value={source.enabled}
        onValueChange={onEnabledChange}
      />
    </View>
  );
}

const useCardStyles = createThemedStyles(({ colors }) => ({
  numeric: { fontVariant: ["tabular-nums"] },
  icon: {
    width: 24,
    height: 24,

    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    paddingRight: 12,
    backgroundColor: colors.surface,
  },
  details: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    padding: 16,
  },
  text: { flex: 1, gap: 4 },
  title: { ...type.rowTitle, color: colors.text },
}));
