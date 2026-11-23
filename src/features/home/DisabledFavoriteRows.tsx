import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Button } from "../../components/ui";
import { ChannelLogo } from "../../components/ChannelLogo";
import { channelTitle } from "../../domain/channelLabels";
import type { Channel } from "../../domain/types";
import { t } from "../../i18n/core";
import { colors, sizes, styles, type } from "../../theme";

export function DisabledFavoritesHeader({
  count,
  expanded,
  height,
  onToggle,
}: {
  count: number;
  expanded: boolean;
  height: number;
  onToggle: () => void;
}) {
  const label = t("暂不可播放 · {value0}", { value0: count });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      onPress={onToggle}
      style={({ pressed }) => [
        rowStyles.header,
        { height },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={rowStyles.headerText}>{label}</Text>
      <View style={[rowStyles.chevron, expanded && rowStyles.chevronOpen]} />
    </Pressable>
  );
}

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
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  headerText: { ...type.rowTitle, flex: 1, color: colors.muted },
  chevron: {
    width: 9,
    height: 9,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: colors.muted,
    transform: [{ rotate: "45deg" }],
  },
  chevronOpen: { transform: [{ rotate: "135deg" }] },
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
