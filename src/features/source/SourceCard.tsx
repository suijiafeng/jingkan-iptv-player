import { t } from "../../i18n/core";
import { Pressable, Switch, Text, View } from "react-native";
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
  const { styles, colors } = useTheme();
  const cardStyles = useCardStyles();
  return (
    <View style={cardStyles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={t("编辑节目来源")}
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
              ? t("已显示 {value0}/{value1} 个频道", {
                  value0: source.visibleChannelCount ?? source.channelCount,
                  value1: source.channelCount,
                })
              : t("已停用 · {value0} 个频道", { value0: source.channelCount })}
          </Text>
        </View>
      </Pressable>
      <Switch
        accessibilityLabel={t("启用来源 {value0}", { value0: label })}
        value={source.enabled}
        trackColor={{ true: colors.accent }}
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
