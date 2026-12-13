import { Text, View } from "react-native";
import { Button } from "../../components/ui";
import { channelTitle } from "../../domain/channelLabels";
import type { Channel } from "../../domain/types";
import { t } from "../../i18n/core";
import { createThemedStyles, useTheme, sizes, type } from "../../theme";

export function DisabledFavoriteRow({
  channel,
  height,
  pendingSource,
  onEnable,
  onRemove,
}: {
  channel: Channel;
  height: number;
  pendingSource: string | null;
  onRemove: () => void;
  onEnable: (sourceId: string) => void;
}) {
  const { styles } = useTheme();
  const rowStyles = useRowStyles();
  const { title } = channelTitle(channel.name);
  return (
    <View style={[rowStyles.channel, { height }]}>
      <Text accessible={false} style={rowStyles.star}>
        ☆
      </Text>
      <View style={rowStyles.copy}>
        <Text numberOfLines={1} style={rowStyles.name}>
          {title}
        </Text>
        <Text numberOfLines={1} style={styles.caption}>
          {channel.removedFromPlaylist
            ? t("source.removed")
            : t("source.disabledNamed", { sourceName: channel.sourceName })}
        </Text>
      </View>
      {channel.removedFromPlaylist ? (
        <Button
          compact
          secondary
          label={t("favorite.remove")}
          style={rowStyles.enable}
          accessibilityLabel={t("favorite.removeNamed", { channelName: title })}
          onPress={onRemove}
        />
      ) : (
        <Button
          compact
          secondary
          label={
            pendingSource === channel.sourceId
              ? t("source.enabling")
              : t("source.enable")
          }
          accessibilityLabel={t("source.enableNamed", {
            sourceName: channel.sourceName,
          })}
          disabled={pendingSource !== null}
          style={rowStyles.enable}
          onPress={() => onEnable(channel.sourceId)}
        />
      )}
    </View>
  );
}

const useRowStyles = createThemedStyles(({ colors }) => ({
  channel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 4,
    paddingRight: 4,
  },
  copy: { flex: 1, gap: 2 },
  name: { ...type.rowTitle, color: colors.muted },
  star: {
    fontSize: 20,
    width: sizes.touch,
    textAlign: "center",
    color: colors.muted,
  },
  enable: { minHeight: sizes.button, maxWidth: "45%" },
}));
