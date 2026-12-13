import { SettingIcon } from "../settings/SettingIcon";
import { ScreenIcon } from "../player/playerIcons";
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
  onChannels,
  onEnabledChange,
}: {
  source: Source;
  label: string;
  saving: boolean;
  onOpen: () => void;
  onChannels: () => void;
  onEnabledChange: (enabled: boolean) => void;
}) {
  const { styles, colors } = useTheme();
  const cardStyles = useCardStyles();
  return (
    <View style={cardStyles.card}>
      <View style={cardStyles.details}>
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
              : t("source.disabledSelection", {
                  visible: source.visibleChannelCount ?? source.channelCount,
                  count: source.channelCount,
                })}
          </Text>
          <Text style={[styles.caption, cardStyles.numeric]}>
            {t("source.updated", { date: sourceDate(source.lastSuccessAt) })}
          </Text>
        </View>

        <MobileSwitch
          accessibilityLabel={t("source.enableNamed", { sourceName: label })}
          disabled={saving}
          value={source.enabled}
          onValueChange={onEnabledChange}
        />
      </View>
      <View style={cardStyles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("playlist.edit.channels") + " · " + label}
          disabled={saving}
          onPress={onChannels}
          style={({ pressed }) => [
            cardStyles.action,
            (pressed || saving) && { opacity: 0.55 },
          ]}
        >
          <ScreenIcon size={18} color={colors.muted} />
          <Text style={cardStyles.actionText}>
            {t("playlist.edit.channels")}
          </Text>
        </Pressable>
        <View style={cardStyles.divider} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("source.editNamed", { sourceName: label })}
          disabled={saving}
          onPress={onOpen}
          style={({ pressed }) => [
            cardStyles.action,
            (pressed || saving) && { opacity: 0.55 },
          ]}
        >
          <SettingIcon name="edit" color={colors.muted} />
          <Text style={cardStyles.actionText}>{t("source.settings")}</Text>
        </Pressable>
      </View>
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
  actions: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 12,
    borderTopWidth: 1,
    borderColor: colors.line,
  },
  action: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    padding: 8,
  },
  actionText: { ...type.chip, flexShrink: 1, color: colors.text },
  divider: { height: 16, width: 1, backgroundColor: colors.line },
  card: {
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  details: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    padding: 16,
  },
  text: { flex: 1, gap: 4 },
  title: { ...type.rowTitle, color: colors.text },
}));
