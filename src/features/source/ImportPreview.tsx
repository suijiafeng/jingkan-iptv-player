import { t } from "../../i18n/core";
import React, { useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Button } from "../../components/ui";
import { MobileSwitch } from "../../components/MobileSwitch";
import { channelRowHeight } from "../../components/ChannelRow";
import { displayGroups } from "../../domain/channelLabels";
import { qualityName, uniqueStreams } from "../../domain/channelSources";
import {
  IMPORT_ISSUE_LABELS,
  type ImportIssueReason,
  type ParsedChannel,
} from "../../domain/types";
import { controls, createThemedStyles, useTheme, sizes, type } from "../../theme";
import { mobileColors } from "../../mobileTheme";
import type { SourceFormState } from "./form";
import type { SourceDraftChannel } from "./sourceChannelSelection";
import { needsLanguageLookup } from "./iptvOrgLanguages";

/**
 * 保存前的节目单解析预览。惰性渲染并列出全部频道，支持滚动；
 * 统计和警告位于列表开头，“导入”固定在底部，无需滚动寻找。
 * iptv-org 频道缺少语言时，可通过默认开启的开关在保存后补全；
 * 开关标题注明该操作需联网下载约 8 MB。
 */
export function ImportPreviewBody({
  preview,
  channels,
  header,
  busy,
  fillLanguages,
  onFillLanguages,
  onSave,
  onBack,
}: {
  preview: NonNullable<SourceFormState["preview"]>;
  channels: SourceDraftChannel[];
  /** 页面标题及错误信息，显示在统计数字上方。 */
  header: React.ReactNode;
  busy: boolean;
  fillLanguages: boolean;
  onFillLanguages: (on: boolean) => void;
  onSave: () => void;
  onBack: () => void;
}) {
  const { styles } = useTheme();
  const previewStyles = usePreviewStyles();
  const { fontScale } = useWindowDimensions();
  const rowHeight = channelRowHeight(fontScale);
  const [skippedOpen, setSkippedOpen] = useState(false);
  const { stats } = preview;
  const skipped = stats.duplicates + stats.ignored;
  const grouped = useMemo(() => {
    let total = 0;
    let http = 0;
    const rows = [];
    for (const channel of channels) {
      const routes = uniqueStreams(channel.variants);
      total += routes.length;
      http += routes.filter((row) => row.streamUrl.startsWith("http:")).length;
      rows.push({
        key: channel.groupKey,
        first: routes[0],
        count: routes.length,
      });
    }
    return { rows, total, http };
  }, [channels]);
  const unlabelled = useMemo(
    () => preview.channels.filter(needsLanguageLookup).length,
    [preview.channels],
  );
  const showSummary =
    Boolean(header) ||
    grouped.total > channels.length ||
    grouped.http > 0 ||
    unlabelled > 0 ||
    skipped > 0;
  return (
    <View style={previewStyles.root}>
      <FlatList
        testID="import-preview-list"
        data={grouped.rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => (
          <PreviewRow
            channel={item.first}
            routeCount={item.count}
            height={rowHeight}
          />
        )}
        getItemLayout={(_rows, index) => ({
          length: rowHeight,
          offset: rowHeight * index,
          index,
        })}
        initialNumToRender={20}
        windowSize={11}
        contentContainerStyle={previewStyles.content}
        ListHeaderComponent={
          showSummary ? (
            <View style={previewStyles.header}>
              {header}
              {grouped.total > channels.length && (
                <Text style={styles.muted}>
                  {t("player.routes.count", { count: grouped.total })}
                </Text>
              )}
              {grouped.http > 0 && (
                <Text style={previewStyles.warnText}>
                  {t("playlist.import.insecureRouteCount", {
                    count: grouped.http,
                  })}
                </Text>
              )}
              {unlabelled > 0 && (
                <View style={previewStyles.fillRow}>
                  <View style={previewStyles.fillText}>
                    {/* 知情许可提示只放在标题行。 */}
                    <Text style={styles.body}>
                      {t("playlist.import.enrichLanguages")}
                      <Text style={styles.muted}>
                        {" "}
                        {t("playlist.import.downloadSizeHint")}
                      </Text>
                    </Text>
                  </View>
                  <MobileSwitch
                    accessibilityLabel={t("playlist.import.enableEnrichment")}
                    accessibilityHint={t("playlist.import.enrichmentDownload")}
                    value={fillLanguages}
                    disabled={busy}
                    onValueChange={onFillLanguages}
                  />
                </View>
              )}
              {skipped > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: skippedOpen }}
                  onPress={() => setSkippedOpen((open) => !open)}
                  style={({ pressed }) => [
                    previewStyles.skippedToggle,
                    pressed && { opacity: controls.pressedOpacity },
                  ]}
                >
                  <Text style={styles.muted}>
                    {t("playlist.import.skippedCount", { count: skipped })}
                  </Text>
                  <Text style={styles.muted}>
                    {skippedOpen ? t("playlist.import.collapse") : "›"}
                  </Text>
                </Pressable>
              )}
              {skippedOpen &&
                Object.entries(preview.issueCounts).map(([reason, count]) => (
                  <Text key={reason} style={styles.muted}>
                    {t("common.labelValue", {
                      label: t(
                        IMPORT_ISSUE_LABELS[reason as ImportIssueReason],
                      ),
                      value: count,
                    })}
                  </Text>
                ))}
            </View>
          ) : undefined
        }
      />
      <View style={previewStyles.footer}>
        <Button
          style={previewStyles.footerButton}
          label={t("playlist.import.back")}
          secondary
          disabled={busy}
          onPress={onBack}
        />
        <Button
          style={previewStyles.footerButton}
          label={busy ? t("playlist.edit.saving") : t("playlist.import.import")}
          accessibilityLabel={t("playlist.import.importCount", {
            count: channels.length,
          })}
          disabled={busy || !stats.valid}
          onPress={onSave}
        />
      </View>
    </View>
  );
}

function PreviewRow({
  channel,
  routeCount,
  height,
}: {
  channel: ParsedChannel;
  routeCount: number;
  height: number;
}) {
  const { styles } = useTheme();
  const previewStyles = usePreviewStyles();
  return (
    <View style={[previewStyles.row, { height }]}>
      <View style={previewStyles.titleLine}>
        <Text style={previewStyles.name} numberOfLines={1}>
          {channel.name}
        </Text>
        {channel.qualityLabel && (
          <Text style={previewStyles.tag}>{qualityName(channel)}</Text>
        )}
      </View>
      <Text style={styles.caption} numberOfLines={1}>
        {[
          displayGroups(channel.groupName),
          routeCount > 1 && t("player.routes.count", { count: routeCount }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
    </View>
  );
}

const usePreviewStyles = createThemedStyles(({ colors, mode }) => ({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 },
  header: { gap: 8, paddingBottom: 12 },
  warnText: { ...type.body, color: colors.warn },
  fillRow: {
    minHeight: sizes.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  fillText: { flex: 1, gap: 2 },
  skippedToggle: {
    minHeight: sizes.touch,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  row: {
    justifyContent: "center",
    gap: 2,
    borderBottomWidth: 1,
    borderBottomColor: mobileColors[mode].divider,
  },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { ...type.rowTitle, color: colors.text, flexShrink: 1 },
  tag: {
    ...type.caption,
    color: colors.muted,
    backgroundColor: colors.raised,
    borderRadius: 6,
    paddingHorizontal: 6,
    overflow: "hidden",
  },
  footer: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: mobileColors[mode].divider,
    backgroundColor: colors.bg,
  },
  footerButton: { flex: 1 },
}));
