import { memo, useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { t } from "../../i18n/core";
import { useLanguage } from "../../i18n/react";
import { channelRowHeight } from "../../components/ChannelRow";
import { displayGroups, groupLabel } from "../../domain/channelLabels";
import {
  createThemedStyles,
  useTheme,
  type,
  sizes,
  controls,
} from "../../theme";
import { mobileColors } from "../../mobileTheme";
import type { SourceEdit } from "./useSourceEdit";
import { SourceEditActions } from "./SourceEditActions";
import {
  type SourceDraftChannel,
  filterBySourceCategories,
  groupSourceChannelChoices,
  toggleCategorySelection,
} from "./sourceChannelSelection";
import type { SourceDraftStatus } from "./sourceDraftCheck";

const DETECTION_STATUS_LABELS = {
  available: "playlist.check.available",
  unavailable: "playlist.check.temporarilyUnavailable",
} as const;

function getDetectionStatusText(status: SourceDraftStatus): string {
  if (status === "available") return t(DETECTION_STATUS_LABELS.available);
  if (status === "unavailable") return t(DETECTION_STATUS_LABELS.unavailable);
  return t("playlist.check.unknown");
}

function extractChannelKey(channel: SourceDraftChannel): string {
  return channel.groupKey;
}

export function ChannelSelection({
  edit,
  changed,
  finish,
  cancel,
  added,
  showAll,
  subscription,
}: {
  added?: ReadonlySet<string>;
  showAll: () => void;
  subscription: boolean;
  edit: SourceEdit;
  changed: boolean;
  finish: () => void;
  cancel: () => void;
}) {
  const { styles, colors } = useTheme();
  const sheet = useEditStyles();
  const { fontScale, height } = useWindowDimensions();
  const rowHeight = channelRowHeight(fontScale);
  const scrollHeader = fontScale >= 1.25 || height < 600;
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const categories = useMemo(
    () => groupSourceChannelChoices(edit.channels),
    [edit.channels],
  );
  const visible = useMemo(() => {
    const filtered = filterBySourceCategories(edit.filteredChannels, selected);
    return added ? filtered.filter((row) => added.has(row.groupKey)) : filtered;
  }, [edit.filteredChannels, selected, added]);
  const allSelected =
    visible.length > 0 &&
    visible.every((row) => !edit.hiddenGroupKeys.has(row.groupKey));
  const tabs = [
    { name: null, label: t("filter.all") },
    ...categories.map(({ name }) => ({ name, label: groupLabel(name) })),
  ];
  const header = (
    <View style={[sheet.header, scrollHeader && sheet.headerFlush]}>
      {added && (
        <Pressable
          accessibilityRole="button"
          onPress={showAll}
          style={[sheet.line, { minHeight: 44 }]}
        >
          <Text style={styles.muted}>{t("source.addedOnly")}</Text>
          <Text style={[styles.muted, { color: colors.accent }]}>
            {t("filter.all")}
          </Text>
        </Pressable>
      )}
      <View style={sheet.search}>
        <TextInput
          style={sheet.searchInput}
          accessibilityLabel={t("channel.search.placeholder")}
          placeholder={t("channel.search.placeholder")}
          placeholderTextColor={colors.muted}
          value={edit.query}
          onChangeText={edit.setQuery}
          autoCorrect={false}
        />
        {!!edit.query && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("channel.search.clear")}
            style={sheet.clear}
            onPress={() => edit.setQuery("")}
          >
            <Text style={[styles.muted, { color: colors.accent }]}>
              {t("settings.data.clear")}
            </Text>
          </Pressable>
        )}
      </View>
      {categories.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={sheet.categoryChips}
          keyboardShouldPersistTaps="handled"
        >
          {tabs.map(({ name, label }) => {
            const active = name === null ? !selected.size : selected.has(name);
            return (
              <Pressable
                key={name === null ? "all" : "group:" + name}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[sheet.tab, active && sheet.activeTab]}
                onPress={() =>
                  setSelected((prev) =>
                    name === null
                      ? new Set()
                      : toggleCategorySelection(prev, name),
                  )
                }
              >
                <Text style={[sheet.tabText, active && { color: colors.text }]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <View style={sheet.line}>
        <Text style={styles.caption}>
          {t("playlist.import.channelCount", { count: visible.length })}
        </Text>
        {!!visible.length && (
          <Pressable
            accessibilityRole="button"
            style={sheet.bulk}
            disabled={edit.busy}
            onPress={() =>
              edit.setChannelKeysVisible(
                visible.map((row) => row.groupKey),
                !allSelected,
              )
            }
          >
            <Text style={[styles.muted, { color: colors.accent }]}>
              {t(
                allSelected
                  ? "playlist.edit.clearResults"
                  : "playlist.edit.selectResults",
              )}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
  return (
    <>
      {!scrollHeader && header}
      <FlatList
        testID="source-edit-channel-list"
        style={sheet.root}
        data={visible}
        keyExtractor={extractChannelKey}
        ListHeaderComponent={scrollHeader ? header : undefined}
        getItemLayout={
          scrollHeader
            ? undefined
            : (_rows, index) => ({
                length: rowHeight,
                offset: index * rowHeight,
                index,
              })
        }
        renderItem={({ item }) => (
          <SourceChannelRow
            channel={item}
            selected={!edit.hiddenGroupKeys.has(item.groupKey)}
            status={edit.channelStatus.get(item.groupKey) ?? "unknown"}
            disabled={edit.busy}
            height={rowHeight}
            onToggle={edit.toggleChannel}
          />
        )}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={9}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={sheet.content}
        ListEmptyComponent={
          <Text style={styles.muted}>
            {t(
              edit.channels.length
                ? "playlist.selection.noMatches"
                : "playlist.selection.empty",
            )}
          </Text>
        }
      />
      <SourceEditActions
        onCancel={edit.busy ? undefined : cancel}
        onSubmit={finish}
        label={t("common.save")}
        disabled={!changed || edit.busy}
      >
        <Text style={styles.muted}>
          {edit.selectedCount === 0 && edit.channels.length
            ? t("playlist.check.hideAllWarning")
            : t("playlist.selection.selectedCount", {
                selected: edit.selectedCount,
                count: edit.channels.length,
              })}
        </Text>
        {subscription && changed && !edit.busy && (
          <Text style={styles.caption}>{t("source.saveBeforeRefresh")}</Text>
        )}
      </SourceEditActions>
    </>
  );
}

const SourceChannelRow = memo(function SourceChannelRow({
  channel,
  selected,
  status,
  disabled,
  height,
  onToggle,
}: {
  channel: SourceDraftChannel;
  selected: boolean;
  status: SourceDraftStatus;
  disabled: boolean;
  height: number;
  onToggle: (groupKey: string) => void;
}) {
  const { styles, colors } = useTheme();
  const editStyles = useEditStyles();
  useLanguage();
  const statusText = getDetectionStatusText(status);
  const accessibilityLabel = `${channel.name} · ${statusText}`;
  const groupSubtitle =
    displayGroups(channel.groupName) || t("category.ungrouped");
  const dotColor =
    status === "available"
      ? colors.accent
      : status === "unavailable"
        ? colors.warn
        : colors.muted;
  const checkboxStyle = [
    editStyles.checkbox,
    selected && editStyles.checkboxSelected,
    disabled && editStyles.checkboxDisabled,
  ];

  const handlePress = useCallback(() => {
    onToggle(channel.groupKey);
  }, [onToggle, channel.groupKey]);

  const getRowStyle = useCallback(
    ({ pressed }: { pressed: boolean }) => [
      editStyles.channelRow,
      { height, opacity: pressed ? 0.7 : 1 },
    ],
    [height, editStyles.channelRow],
  );

  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={handlePress}
      style={getRowStyle}
    >
      <View style={checkboxStyle}>
        {selected && <Text style={editStyles.checkmark}>✓</Text>}
      </View>
      <View style={editStyles.sourceTitle}>
        <Text numberOfLines={1} style={editStyles.channelName}>
          {channel.name}
        </Text>
        <Text numberOfLines={1} style={styles.caption}>
          {groupSubtitle} ·{" "}
          {t("player.routes.count", { count: channel.variants.length })}
        </Text>
      </View>
      <View style={editStyles.status}>
        <View style={[editStyles.dot, { backgroundColor: dotColor }]} />
        <Text numberOfLines={2} style={[styles.caption, editStyles.statusText]}>
          {statusText}
        </Text>
      </View>
    </Pressable>
  );
});

const useEditStyles = createThemedStyles(({ colors, mode }) => ({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8, gap: 8 },
  headerFlush: { paddingHorizontal: 0 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: mobileColors[mode].search,
    borderRadius: controls.radius,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: sizes.field,
    paddingHorizontal: 12,
    paddingVertical: 8,
    ...type.body,
    color: colors.text,
  },
  clear: {
    minHeight: sizes.field,
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  tab: {
    minHeight: sizes.chip,
    justifyContent: "center",
    borderRadius: controls.radius,
    paddingHorizontal: 13,
    paddingVertical: 5,
  },
  activeTab: { backgroundColor: mobileColors[mode].selectedGroup },
  tabText: { ...type.chip, color: colors.muted },
  bulk: { minHeight: 44, justifyContent: "center" },
  categoryChips: { flexDirection: "row", gap: 8, alignItems: "center" },
  line: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
    justifyContent: "space-between",
  },
  sourceTitle: { flex: 1, gap: 2 },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: mobileColors[mode].divider,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxSelected: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentBorder,
  },
  checkboxDisabled: { opacity: 0.5 },
  checkmark: {
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "600",
    color: colors.accent,
  },
  channelName: { ...type.rowTitle, color: colors.text },
  dot: { width: 8, height: 8, borderRadius: 4 },
  status: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    maxWidth: "42%",
  },
  statusText: { minWidth: 60, flexShrink: 1 },
}));
