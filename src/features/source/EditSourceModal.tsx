import { t } from "../../i18n/core";
import React, {
  memo,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import { channelRowHeight } from "../../components/ChannelRow";
import { displayGroups } from "../../domain/channelLabels";
import type { Source } from "../../domain/types";
import { colors, styles, type } from "../../theme";
import type { Repository } from "../../data/repository";
import { useSourceEdit, type SourceEditDeps } from "./useSourceEdit";
import type { SourceChannelChoice } from "./sourceChannelSelection";
import type { SourceDraftStatus } from "./sourceDraftCheck";

interface Props {
  source: Source | null;
  repo: Repository;
  close: () => void;
  changed: () => void;
  deps: SourceEditDeps;
  onRemove: (source: Source) => Promise<boolean>;
  operationError: string;
  dismissOperationError: () => void;
}

const STATUS = {
  available: "可用",
  unavailable: "暂不可用",
  unknown: "未确认",
} as const;
const FILTERS = ["all", "available", "unavailable", "unknown"] as const;

export function EditSourceModal(props: Props) {
  const requestCloseRef = useRef(props.close);
  return (
    <ScreenModal
      testID="source-edit-modal"
      visible={!!props.source}
      animationType="slide"
      onRequestClose={() => requestCloseRef.current()}
    >
      {props.source && (
        <EditSourceScreen
          {...props}
          key={props.source.id}
          source={props.source}
          requestCloseRef={requestCloseRef}
        />
      )}
    </ScreenModal>
  );
}

function EditSourceScreen(
  props: Omit<Props, "source"> & {
    source: Source;
    requestCloseRef: MutableRefObject<() => void>;
  },
) {
  const edit = useSourceEdit(props);
  const { fontScale } = useWindowDimensions();
  const rowHeight = channelRowHeight(fontScale);
  const scrollControls =
    fontScale >= 1.25 || Dimensions.get("screen").height < 600;
  const [options, setOptions] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const removePending = useRef(false);
  const { requestCloseRef } = props;
  const back = () => {
    if (removePending.current) return;
    if (options) setOptions(false);
    else if (bulkOpen) setBulkOpen(false);
    else edit.cancel();
  };
  useEffect(() => {
    requestCloseRef.current = back;
  });

  const remove = async () => {
    if (removePending.current || edit.phase || edit.committing) return;
    removePending.current = true;
    setRemoving(true);
    try {
      if (await props.onRemove(props.source)) props.close();
    } finally {
      removePending.current = false;
      setRemoving(false);
    }
  };

  const checking = edit.phase === "checking";
  const ready = !edit.channelsLoading && !edit.channelsError;
  const hasFilter = !!edit.query.trim() || edit.statusFilter !== "all";
  const canHideUnavailable = edit.filteredChannels.some(
    (row) =>
      !edit.hiddenGroupKeys.has(row.groupKey) &&
      edit.channelStatus.get(row.groupKey) === "unavailable",
  );

  const controls = (
    <View
      style={[editStyles.header, scrollControls && { paddingHorizontal: 0 }]}
    >
      <View style={editStyles.sourceLine}>
        <View style={editStyles.sourceTitle}>
          <Text numberOfLines={1} style={styles.heading}>
            {edit.name || props.source.name}
          </Text>
          {ready && (
            <Text style={styles.caption} accessibilityLiveRegion="polite">
              {t("已选 {value0}/{value1} 个频道", {
                value0: edit.selectedCount,
                value1: edit.channels.length,
              })}
            </Text>
          )}
        </View>
        {edit.dirty && <Text style={styles.caption}>{t("未保存")}</Text>}
        <Button
          label={t("来源选项")}
          secondary
          compact
          disabled={edit.busy || checking}
          onPress={() => setOptions(true)}
        />
      </View>
      <ErrorNotice message={edit.error} onDismiss={edit.dismissError} />
      {!edit.name.trim() && (
        <Text style={styles.caption}>{t("请填写名称")}</Text>
      )}
      {edit.channelsError ? (
        <>
          <ErrorNotice message={edit.channelsError} />
          {edit.channelsRetryable && (
            <Button
              label={t("重新读取频道")}
              secondary
              onPress={edit.reloadChannels}
            />
          )}
        </>
      ) : edit.channelsLoading ? (
        <View style={editStyles.line}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.caption}>{t("正在读取频道…")}</Text>
        </View>
      ) : (
        <>
          <View style={editStyles.line}>
            <Button
              label={
                edit.phase
                  ? t("停止")
                  : t(props.source.kind === "url" ? "更新并检测" : "检测频道")
              }
              secondary
              compact
              disabled={edit.committing}
              onPress={() => {
                Keyboard.dismiss();
                if (edit.phase) edit.stopDetection();
                else {
                  setBulkOpen(false);
                  edit.detect();
                }
              }}
            />
            {edit.phase && (
              <Text style={styles.caption} accessibilityLiveRegion="polite">
                {edit.progress
                  ? t("正在检测 {value0}/{value1}", {
                      value0: edit.progress.done,
                      value1: edit.progress.total,
                    })
                  : t(
                      edit.phase === "reading"
                        ? "正在读取节目单…"
                        : "正在读取待测试频道…",
                    )}
              </Text>
            )}
            {!edit.phase && edit.needsLinkPreview && (
              <Text style={styles.caption}>{t("请先读取新链接")}</Text>
            )}
          </View>
          <View style={editStyles.search}>
            <TextInput
              accessibilityLabel={t("搜索频道名称")}
              placeholder={t("搜索频道名称")}
              placeholderTextColor={colors.muted}
              style={[styles.input, editStyles.searchInput]}
              value={edit.query}
              onChangeText={edit.setQuery}
              editable={!edit.committing}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              onSubmitEditing={Keyboard.dismiss}
            />
            {!!edit.query && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("清除搜索")}
                onPress={() => edit.setQuery("")}
                style={editStyles.clearSearch}
              >
                <Text style={editStyles.clearIcon}>×</Text>
              </Pressable>
            )}
          </View>
          <View style={editStyles.line}>
            {FILTERS.map((filter) => (
              <Pressable
                key={filter}
                accessibilityRole="button"
                accessibilityState={{
                  selected: edit.statusFilter === filter,
                  disabled: checking,
                }}
                disabled={checking}
                onPress={() => edit.setStatusFilter(filter)}
                style={[
                  editStyles.filter,
                  edit.statusFilter === filter && editStyles.filterActive,
                ]}
              >
                <Text
                  style={
                    edit.statusFilter === filter
                      ? editStyles.filterTextActive
                      : styles.caption
                  }
                >
                  {filter === "all"
                    ? t("全部")
                    : `${t(STATUS[filter])} ${edit.statusCounts[filter]}`}
                </Text>
              </Pressable>
            ))}
            <Button
              label={t("批量选择")}
              secondary
              compact
              disabled={edit.busy || !edit.filteredChannels.length}
              onPress={() => {
                Keyboard.dismiss();
                setBulkOpen((open) => !open);
              }}
            />
          </View>
          {bulkOpen && (
            <View style={editStyles.line}>
              <Button
                label={t(hasFilter ? "选中当前结果" : "全选")}
                secondary
                compact
                disabled={edit.busy || !edit.filteredChannels.length}
                onPress={() => {
                  edit.setFilteredVisible(true);
                  setBulkOpen(false);
                }}
              />
              <Button
                label={t(hasFilter ? "取消选中当前结果" : "全不选")}
                secondary
                compact
                disabled={edit.busy || !edit.filteredChannels.length}
                onPress={() => {
                  edit.setFilteredVisible(false);
                  setBulkOpen(false);
                }}
              />
              {canHideUnavailable && (
                <Button
                  label={t("取消勾选暂不可用")}
                  secondary
                  compact
                  disabled={edit.busy || checking}
                  onPress={() => {
                    edit.hideUnavailable();
                    setBulkOpen(false);
                  }}
                />
              )}
            </View>
          )}
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen}>
      <BackBar title={options ? t("来源选项") : t("频道管理")} onBack={back} />
      <KeyboardAvoidingView
        style={editStyles.root}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {options ? (
          <ScrollView
            contentContainerStyle={editStyles.options}
            keyboardShouldPersistTaps="handled"
          >
            <ErrorNotice
              message={props.operationError}
              onDismiss={props.dismissOperationError}
            />
            <Text style={styles.caption}>{t("名称")}</Text>
            <TextInput
              accessibilityLabel={t("来源名称")}
              style={styles.input}
              value={edit.name}
              editable={!removing && !edit.phase && !edit.committing}
              onChangeText={edit.setName}
              maxLength={100}
            />
            <Text style={styles.caption}>
              {t(props.source.kind === "file" ? "文件" : "链接")}
            </Text>
            {props.source.kind === "file" ? (
              <Button
                label={t("更换文件，当前 {value0}", {
                  value0: edit.fileName,
                })}
                secondary
                disabled={removing || !!edit.phase || edit.committing}
                onPress={() => {
                  setOptions(false);
                  edit.chooseFile();
                }}
              />
            ) : (
              <TextInput
                accessibilityLabel={t("节目单链接")}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={styles.input}
                value={edit.url}
                editable={!removing && !edit.phase && !edit.committing}
                onChangeText={edit.setUrl}
              />
            )}
            <Button
              label={t("完成")}
              onPress={() => setOptions(false)}
              disabled={removing}
            />
            <Button
              label={t("删除来源")}
              secondary
              disabled={removing || !!edit.phase || edit.committing}
              onPress={() => void remove()}
            />
          </ScrollView>
        ) : (
          <>
            {!scrollControls && controls}
            <FlatList
              testID="source-edit-channel-list"
              style={editStyles.root}
              data={ready ? edit.filteredChannels : []}
              keyExtractor={(channel) => channel.groupKey}
              ListHeaderComponent={scrollControls ? controls : undefined}
              getItemLayout={
                scrollControls
                  ? undefined
                  : (_rows, index) => ({
                      index,
                      length: rowHeight,
                      offset: rowHeight * index,
                    })
              }

              renderItem={({ item }) => (
                <SourceChannelRow
                  channel={item}
                  selected={!edit.hiddenGroupKeys.has(item.groupKey)}
                  status={edit.channelStatus.get(item.groupKey) ?? "unknown"}
                  disabled={edit.busy}
                  height={rowHeight}
                  toggle={edit.toggleChannel}
                />
              )}
              initialNumToRender={16}
              maxToRenderPerBatch={16}
              windowSize={9}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={editStyles.content}
              ListEmptyComponent={
                ready ? (
                  <Text style={[styles.muted, editStyles.empty]}>
                    {t(
                      edit.channels.length
                        ? "没有匹配的频道"
                        : "此来源没有可选频道",
                    )}
                  </Text>
                ) : undefined
              }
            />
            <View style={editStyles.footer}>
              <Button
                label={t(edit.committing ? "正在保存…" : "保存")}
                disabled={!edit.canSave}
                onPress={edit.save}
              />
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const SourceChannelRow = memo(function SourceChannelRow({
  channel,
  selected,
  status,
  disabled,
  height,
  toggle,
}: {
  channel: SourceChannelChoice;
  selected: boolean;
  status: SourceDraftStatus;
  disabled: boolean;
  height: number;
  toggle: (groupKey: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={`${channel.name} · ${t(STATUS[status])}`}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={() => toggle(channel.groupKey)}
      style={({ pressed }) => [
        editStyles.channelRow,
        { height, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
      ]}
    >
      <View
        style={[editStyles.checkbox, selected && editStyles.checkboxSelected]}
      >
        {selected && <Text style={editStyles.checkmark}>✓</Text>}
      </View>
      <View style={editStyles.sourceTitle}>
        <Text numberOfLines={1} style={editStyles.channelName}>
          {channel.name}
        </Text>
        <Text numberOfLines={1} style={styles.caption}>
          {displayGroups(channel.groupName) || t("未分组")}
        </Text>
      </View>
      <Text
        style={[
          styles.caption,
          status === "available" && editStyles.available,
          status === "unavailable" && editStyles.unavailable,
        ]}
      >
        {t(STATUS[status])}
      </Text>
    </Pressable>
  );
});

const editStyles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8, gap: 8 },
  options: { paddingHorizontal: 20, paddingTop: 16, gap: 12 },
  line: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  sourceLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  sourceTitle: { flex: 1, gap: 2 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    backgroundColor: colors.raised,
  },
  searchInput: { flex: 1 },
  clearSearch: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  clearIcon: { fontSize: 26, lineHeight: 30, color: colors.muted },
  filter: {
    minHeight: 38,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 19,
    backgroundColor: colors.surface,
  },
  filterActive: { backgroundColor: colors.accent },
  filterTextActive: { ...type.caption, color: colors.ink },
  empty: { paddingVertical: 20 },
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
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
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  checkmark: {
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "700",
    color: colors.ink,
  },
  channelName: { ...type.rowTitle, color: colors.text },
  available: { color: colors.accent },
  unavailable: { color: colors.bad },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
});
