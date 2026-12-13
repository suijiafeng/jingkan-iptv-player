import { SettingIcon } from "../settings/SettingIcon";
import { t } from "../../i18n/core";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { MobileSwitch } from "../../components/MobileSwitch";
import type { Source } from "../../domain/types";
import { createThemedStyles, sizes, useTheme, type } from "../../theme";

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
  const { width, fontScale } = useWindowDimensions();
  const stackActions = width / Math.max(fontScale, 1) < 280;
  const visible = source.visibleChannelCount ?? source.channelCount;
  const count = source.channelCount;
  const summary =
    visible === count
      ? t(
          source.enabled
            ? "playlist.import.channelCount"
            : "source.disabledCount",
          { count },
        )
      : t(
          source.enabled
            ? "playlist.edit.visibleCount"
            : "source.disabledSelection",
          { visible, count },
        );
  const kind = t(
    source.kind === "file" ? "source.local" : "source.subscription",
  );
  return (
    <View style={cardStyles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t("playlist.edit.channels")} · ${label} · ${kind} · ${summary}`}
        disabled={saving}
        onPress={onChannels}
        style={({ pressed }) => [
          cardStyles.details,
          (pressed || saving) && { opacity: 0.55 },
        ]}
      >
        <SettingIcon
          name={source.kind === "file" ? "sources" : "network"}
          color={source.enabled ? colors.accent : colors.muted}
        />
        <View style={cardStyles.text}>
          <Text numberOfLines={2} style={cardStyles.title}>
            {label}
          </Text>
          <Text style={[styles.caption, cardStyles.numeric]}>{summary} ›</Text>
        </View>
      </Pressable>
      <View style={[cardStyles.actions, stackActions && cardStyles.stacked]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("source.editNamed", { sourceName: label })}
          disabled={saving}
          onPress={onOpen}
          style={({ pressed }) => [
            cardStyles.edit,
            (pressed || saving) && { opacity: 0.55 },
          ]}
        >
          <SettingIcon name="edit" color={colors.muted} />
        </Pressable>
        <View>
          <MobileSwitch
            accessibilityLabel={t("source.enableNamed", { sourceName: label })}
            disabled={saving}
            value={source.enabled}
            onValueChange={onEnabledChange}
          />
        </View>
      </View>
    </View>
  );
}

const useCardStyles = createThemedStyles(({ colors }) => ({
  numeric: { fontVariant: ["tabular-nums"] },
  card: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 16,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  details: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 16,
    paddingVertical: 14,
  },
  text: { flex: 1, gap: 2 },
  title: { ...type.rowTitle, color: colors.text },
  actions: { flexDirection: "row", alignItems: "center", gap: 4 },
  stacked: { flexDirection: "column", paddingVertical: 10 },
  edit: {
    alignItems: "center",
    justifyContent: "center",
    width: sizes.touch,
    minHeight: sizes.touch,
  },
}));
