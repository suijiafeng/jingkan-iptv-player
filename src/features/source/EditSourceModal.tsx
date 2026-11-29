import { t } from "../../i18n/core";
import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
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
import { displayGroups, groupLabel } from "../../domain/channelLabels";
import type { Source } from "../../domain/types";
import { colors, styles, type } from "../../theme";
import type { Repository } from "../../data/repository";
import { useSourceEdit, type SourceEditDeps } from "./useSourceEdit";
import {
  filterBySourceCategories,
  groupSourceChannelChoices,
  type SourceChannelChoice,
} from "./sourceChannelSelection";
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
  unavailable: "不可用",
} as const;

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
  const [removing, setRemoving] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const removePending = useRef(false);
  const { requestCloseRef } = props;
  const back = () => {
    if (removePending.current) return;
    if (options) setOptions(false);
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
  const allCategories = useMemo(
    () => groupSourceChannelChoices(edit.channels),
    [edit.channels],
  );
  const activeSelectedCategories = useMemo(() => {
    if (!selectedCategories.size) return selectedCategories;
    const available = new Set(allCategories.map((cat) => cat.name));
    const next = new Set<string>();
    for (const name of selectedCategories) {
      if (available.has(name)) next.add(name);
    }
    return next;
  }, [allCategories, selectedCategories]);
  const visibleChannels = useMemo(
    () =>
      filterBySourceCategories(
        edit.filteredChannels,
        activeSelectedCategories,
      ),
    [edit.filteredChannels, activeSelectedCategories],
  );
  const hasFilter = activeSelectedCategories.size > 0;
  const canSelect = visibleChannels.some((row) =>
    edit.hiddenGroupKeys.has(row.groupKey),
  );
  const canDeselect = visibleChannels.some(
    (row) => !edit.hiddenGroupKeys.has(row.groupKey),
  );
  const toggleCategoryFilter = useCallback((categoryName: string) => {
    setSelectedCategories((previous) => {
      const next = new Set(previous);
      if (next.has(categoryName)) next.delete(categoryName);
      else next.add(categoryName);
      return next;
    });
  }, []);

  const controls = (
    <View
      style={[editStyles.header, scrollControls && { paddingHorizontal: 0 }]}
    >
      <View style={editStyles.sourceLine}>
        <View style={editStyles.sourceTitle}>
          <Text numberOfLines={1} style={styles.heading}>
            {edit.name || props.source.name}
          </Text>
          {(ready || edit.dirty) && (
            <View style={editStyles.sourceMeta}>
              {ready && (
                <Text style={styles.caption} accessibilityLiveRegion="polite">
                  {t("已选 {value0}/{value1} 个频道", {
                    value0: edit.selectedCount,
                    value1: edit.channels.length,
                  })}
                </Text>
              )}
              {edit.dirty && <Text style={styles.caption}>{t("未保存")}</Text>}
            </View>
          )}
        </View>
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
          {allCategories.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={editStyles.categoryChips}
            >
              <Button
                label={t("全部")}
                compact
                secondary={activeSelectedCategories.size > 0}
                selected={activeSelectedCategories.size === 0}
                disabled={edit.busy}
                onPress={() => setSelectedCategories(new Set())}
              />
              {allCategories.map((category) => {
                const active = activeSelectedCategories.has(category.name);
                return (
                  <Button
                    key={category.name}
                    label={`${active ? "✓ " : ""}${groupLabel(category.name)} ${category.channels.length}`}
                    compact
                    secondary={!active}
                    selected={active}
                    disabled={edit.busy}
                    onPress={() => toggleCategoryFilter(category.name)}
                  />
                );
              })}
            </ScrollView>
          )}
          <View style={editStyles.line}>
            <Button
              label={t(hasFilter ? "选中当前结果" : "全选")}
              compact
              secondary
              disabled={edit.busy || !canSelect}
              onPress={() =>
                edit.setChannelKeysVisible(
                  visibleChannels.map((row) => row.groupKey),
                  true,
                )
              }
            />
            <Button
              label={t(hasFilter ? "取消当前结果" : "全不选")}
              accessibilityLabel={t(hasFilter ? "取消选中当前结果" : "全不选")}
              compact
              secondary
              disabled={edit.busy || !canDeselect}
              onPress={() =>
                edit.setChannelKeysVisible(
                  visibleChannels.map((row) => row.groupKey),
                  false,
                )
              }
            />
          </View>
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
              danger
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
              data={ready ? visibleChannels : []}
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
              {edit.phase ? (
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
              ) : (
                edit.needsLinkPreview && (
                  <Text style={styles.caption}>{t("请先读取新链接")}</Text>
                )
              )}
              <View style={[editStyles.line, editStyles.footerActions]}>
                <Button
                  label={
                    edit.phase
                      ? t("停止")
                      : t(props.source.kind === "url" ? "更新并检测" : "检测频道")
                  }
                  secondary
                  style={editStyles.footerAction}
                  disabled={!ready || edit.committing}
                  onPress={edit.phase ? edit.stopDetection : edit.detect}
                />
                <Button
                  label={t(edit.committing ? "正在保存…" : "保存")}
                  style={editStyles.footerAction}
                  disabled={!edit.canSave}
                  onPress={edit.save}
                />
              </View>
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
  const statusText =
    status === "available"
      ? t(STATUS.available)
      : status === "unavailable"
        ? t(STATUS.unavailable)
        : "";
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={
        statusText ? `${channel.name} · ${statusText}` : channel.name
      }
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
      {!!statusText && (
        <Text
          style={[
            styles.caption,
            status === "available"
              ? editStyles.available
              : editStyles.unavailable,
          ]}
        >
          {statusText}
        </Text>
      )}
    </Pressable>
  );
});

const editStyles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8, gap: 8 },
  options: { paddingHorizontal: 20, paddingTop: 16, gap: 12 },
  categoryChips: { flexDirection: "row", alignItems: "center", gap: 8 },
  line: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  sourceLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  sourceTitle: { flex: 1, gap: 2 },
  sourceMeta: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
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
    gap: 6,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    backgroundColor: colors.bg,
  },
  footerActions: { gap: 10 },
  footerAction: { flexBasis: 126, flexGrow: 1 },
});
