import { t } from "../../i18n/core";
import { Pressable, Text, View } from "react-native";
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
              selected && styles.sourceRowSelected,
              pressed && styles.pressed,
            ]}
            onPress={() => onSelect(source)}
          >
            <View style={styles.sourceHeading}>
              <View style={styles.sourceTitle}>
                <View
                  style={[
                    styles.indicator,
                    selected && styles.indicatorSelected,
                  ]}
                />
                <Text
                  style={[styles.sourceText, selected && styles.accent]}
                  numberOfLines={1}
                >
                  {t("player.routes.numbered", { position: index + 1 })}
                  {manySources ? ` · ${source.sourceName}` : ""}
                </Text>
              </View>
              {quality && (
                <Text style={[styles.qualityLabel, selected && styles.accent]}>
                  {quality}
                </Text>
              )}
            </View>
            {/* 地址隐藏可能含令牌的查询参数；长地址最多显示两行，保持列表紧凑。 */}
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
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = createThemedStyles(({ colors }) => ({
  accent: { color: colors.accent },
  pressed: { opacity: controls.pressedOpacity },
  sourceList: { gap: 4 },
  sourceRow: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: controls.radius,
    backgroundColor: colors.raised,
  },
  sourceRowSelected: { backgroundColor: colors.accentSoft },
  sourceHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  sourceTitle: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  indicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.mutedFaint,
  },
  indicatorSelected: { backgroundColor: colors.accent },
  sourceText: { ...type.body, color: colors.text, flex: 1, minWidth: 0 },
  qualityLabel: { ...type.caption, color: colors.muted, fontWeight: "600" },
  sourceAddress: { ...type.caption, color: colors.muted },
  sourceWarning: { ...type.caption, color: colors.warn },
}));
