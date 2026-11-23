import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Button } from "../../components/ui";
import { ChannelLogo } from "../../components/ChannelLogo";
import { channelTitle } from "../../domain/channelLabels";
import type { Channel } from "../../domain/types";
import { t } from "../../i18n/core";
import { colors, sizes, styles, type } from "../../theme";

export function DisabledFavoriteRow({
  channel,
  height,
  pendingSource,
  onEnable,
}: {
  channel: Channel;
  height: number;
  pendingSource: string | null;
  onEnable: (sourceId: string) => void;
}) {
  const { title } = channelTitle(channel.name);
  return (
    <View style={[rowStyles.channel, { height }]}>
      <ChannelLogo uri={null} title={title} enabled={false} />
      <View style={rowStyles.copy}>
        <Text numberOfLines={1} style={rowStyles.name}>
          {title}
        </Text>
        <Text numberOfLines={1} style={styles.caption}>
          {t("来源已停用 · {value0}", { value0: channel.sourceName })}
        </Text>
      </View>
      <Button
        compact
        secondary
        label={
          pendingSource === channel.sourceId ? t("正在启用…") : t("启用来源")
        }
        accessibilityLabel={t("启用来源 {value0}", {
          value0: channel.sourceName,
        })}
        disabled={pendingSource !== null}
        style={rowStyles.enable}
        onPress={() => onEnable(channel.sourceId)}
      />
    </View>
  );
}

const rowStyles = StyleSheet.create({
  channel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 12,
    paddingRight: 4,
  },
  copy: { flex: 1, gap: 2 },
  name: { ...type.rowTitle, color: colors.text },
  enable: { minHeight: sizes.button, maxWidth: "45%" },
});
