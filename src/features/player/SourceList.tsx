import { t } from "../../i18n/core";
import { Pressable, Text, View } from "react-native";
import { SelectionCheck } from "../../components/ui";
import { createThemedStyles, controls, type } from "../../theme";
import type { Channel } from "../../domain/types";
import { routeQuality } from "../../domain/channelSources";
import { displayStreamAddress } from "../../domain/url";
import { daysAgo } from "../../domain/timeAgo";
import { isConfirmedUnavailable } from "../../domain/channelAvailability";
import { useAvailabilityNow } from "../../lib/useAvailabilityNow";

export function SourceList({
  current,
  sources,
  onSelect,
}: {
  current: Channel;
  sources: Channel[];
  onSelect: (source: Channel) => void;
}) {
  const styles = useStyles();
  const now = useAvailabilityNow(sources, false);
  // 只有一份节目单时，每行重复来源名称没有意义。
  const manySources =
    new Set(sources.map((source) => source.sourceName)).size > 1;
  return (
    <View
      style={styles.sourceList}
      accessibilityRole="list"
      testID="source-list"
    >
      {sources.map((source, index) => {
        const selected = source.id === current.id;
        const quality = routeQuality(source);
        return (
          <Pressable
            key={source.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={t("player.routes.entryLabel", {
              position: index + 1,
              qualitySuffix: quality
                ? `${t("common.clauseSeparator")}${quality}`
                : "",
              sourceSuffix: manySources
                ? `${t("common.clauseSeparator")}${source.sourceName}`
                : "",
              currentSuffix: selected ? t("player.routes.currentSuffix") : "",
            })}
            style={({ pressed }) => [
              styles.sourceRow,
              index > 0 && styles.divider,
              pressed && styles.pressed,
            ]}
            onPress={() => onSelect(source)}
          >
            <View style={styles.sourceInfo}>
              <Text style={styles.sourceText} numberOfLines={1}>
                {t("player.routes.numbered", { position: index + 1 })}
                {manySources ? ` · ${source.sourceName}` : ""}
              </Text>
              {/* 地址隐藏可能含令牌的查询参数；长地址最多显示两行。 */}
              <Text style={styles.sourceAddress} numberOfLines={2}>
                {displayStreamAddress(source.streamUrl)}
              </Text>
              {isConfirmedUnavailable(source, now) && (
                // 点击行会开始播放，本身就相当于一次新检测。
                <Text style={styles.sourceWarning}>
                  {t("player.routes.failedAt", {
                    time:
                      daysAgo(source.checkedAt, now) ||
                      t("player.routes.lastCheck"),
                  })}
                </Text>
              )}
            </View>
            {quality && <Text style={styles.qualityLabel}>{quality}</Text>}
            <SelectionCheck selected={selected} />
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  pressed: { opacity: controls.pressedOpacity },
  sourceList: {
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.surface,
  },
  sourceRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  sourceInfo: { flex: 1, minWidth: 0 },
  sourceText: { ...type.body, color: colors.text },
  qualityLabel: {
    ...type.caption,
    maxWidth: "30%",
    color: colors.muted,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  sourceAddress: { ...type.caption, color: colors.muted },
  sourceWarning: { ...type.caption, color: colors.warn },
}));
