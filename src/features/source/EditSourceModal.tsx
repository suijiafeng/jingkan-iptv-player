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
  type ListRenderItemInfo,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import { channelRowHeight } from "../../components/ChannelRow";
import { displayGroups, groupLabel } from "../../domain/channelLabels";
import type { Source } from "../../domain/types";
import { colors, styles, type } from "../../theme";
import type { Repository } from "../../data/repository";
import {
  useSourceEdit,
  type SourceEdit,
  type SourceEditDeps,
} from "./useSourceEdit";
import {
  filterBySourceCategories,
  groupSourceChannelChoices,
  retainValidCategories,
  toggleCategorySelection,
  type SourceChannelCategory,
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

const DETECTION_STATUS_LABELS = {
  available: "可用",
  unavailable: "不可用",
} as const;

function getDetectionStatusText(status: SourceDraftStatus): string {
  if (status === "available") return t(DETECTION_STATUS_LABELS.available);
  if (status === "unavailable") return t(DETECTION_STATUS_LABELS.unavailable);
  return "";
}

function getFooterStatusText(sourceEdit: SourceEdit): string {
  if (sourceEdit.phase) {
    if (sourceEdit.progress) {
      return t("正在检测 {value0}/{value1}", {
        value0: sourceEdit.progress.done,
        value1: sourceEdit.progress.total,
      });
    }
    return t(
      sourceEdit.phase === "reading"
        ? "正在读取节目单…"
        : "正在读取待测试频道…",
    );
  }
  return sourceEdit.needsLinkPreview ? t("请先读取新链接") : "";
}

function extractChannelKey(channel: SourceChannelChoice): string {
  return channel.groupKey;
}

export function EditSourceModal(props: Props) {
  const requestCloseRef = useRef(props.close);
  const handleRequestClose = useCallback(() => {
    requestCloseRef.current();
  }, []);

  return (
    <ScreenModal
      testID="source-edit-modal"
      visible={Boolean(props.source)}
      animationType="slide"
      onRequestClose={handleRequestClose}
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
  const {
    source,
    close,
    onRemove,
    operationError,
    dismissOperationError,
    requestCloseRef,
  } = props;
  const sourceEdit = useSourceEdit(props);
  const { fontScale } = useWindowDimensions();
  const rowHeight = channelRowHeight(fontScale);
  const shouldScrollHeaderWithList =
    fontScale >= 1.25 || Dimensions.get("screen").height < 600;

  const [isOptionsView, setIsOptionsView] = useState(false);
  const [isRemovingSource, setIsRemovingSource] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<
    ReadonlySet<string>
  >(() => new Set());
  const isRemovalPendingRef = useRef(false);

  const handleBack = () => {
    if (isRemovalPendingRef.current) return;
    if (isOptionsView) setIsOptionsView(false);
    else sourceEdit.cancel();
  };

  useEffect(() => {
    requestCloseRef.current = handleBack;
  });

  const handleRemoveSource = async () => {
    if (isRemovalPendingRef.current || sourceEdit.phase || sourceEdit.committing)
      return;
    isRemovalPendingRef.current = true;
    setIsRemovingSource(true);
    try {
      const removed = await onRemove(source);
      if (removed) close();
    } finally {
      isRemovalPendingRef.current = false;
      setIsRemovingSource(false);
    }
  };

  const isChecking = sourceEdit.phase === "checking";
  const isChannelListReady =
    !sourceEdit.channelsLoading && !sourceEdit.channelsError;
  const allCategories = useMemo(
    () => groupSourceChannelChoices(sourceEdit.channels),
    [sourceEdit.channels],
  );
  const activeSelectedCategories = useMemo(
    () => retainValidCategories(selectedCategories, allCategories),
    [allCategories, selectedCategories],
  );
  const visibleChannels = useMemo(
    () =>
      filterBySourceCategories(
        sourceEdit.filteredChannels,
        activeSelectedCategories,
      ),
    [sourceEdit.filteredChannels, activeSelectedCategories],
  );
  const hasCategoryFilter = activeSelectedCategories.size > 0;
  const canSelectVisibleChannels = visibleChannels.some((channel) =>
    sourceEdit.hiddenGroupKeys.has(channel.groupKey),
  );
  const canDeselectVisibleChannels = visibleChannels.some(
    (channel) => !sourceEdit.hiddenGroupKeys.has(channel.groupKey),
  );

  const handleOpenOptions = useCallback(() => setIsOptionsView(true), []);
  const handleCloseOptions = useCallback(() => setIsOptionsView(false), []);
  const handleClearCategoryFilters = useCallback(
    () => setSelectedCategories(new Set()),
    [],
  );
  const handleToggleCategoryFilter = useCallback((categoryName: string) => {
    setSelectedCategories((previous) =>
      toggleCategorySelection(previous, categoryName),
    );
  }, []);
  const handleSelectVisibleChannels = () => {
    sourceEdit.setChannelKeysVisible(
      visibleChannels.map((channel) => channel.groupKey),
      true,
    );
  };
  const handleDeselectVisibleChannels = () => {
    sourceEdit.setChannelKeysVisible(
      visibleChannels.map((channel) => channel.groupKey),
      false,
    );
  };
  const handleChooseReplacementFile = () => {
    setIsOptionsView(false);
    sourceEdit.chooseFile();
  };
  const handleRemoveButtonPress = () => {
    void handleRemoveSource();
  };
  const handleDetectAction = sourceEdit.phase
    ? sourceEdit.stopDetection
    : sourceEdit.detect;

  const getChannelItemLayout = shouldScrollHeaderWithList
    ? undefined
    : (_rows: ArrayLike<SourceChannelChoice> | null | undefined, index: number) => ({
        index,
        length: rowHeight,
        offset: rowHeight * index,
      });

  const renderChannelItem = ({ item }: ListRenderItemInfo<SourceChannelChoice>) => (
    <SourceChannelRow
      channel={item}
      selected={!sourceEdit.hiddenGroupKeys.has(item.groupKey)}
      status={sourceEdit.channelStatus.get(item.groupKey) ?? "unknown"}
      disabled={sourceEdit.busy}
      height={rowHeight}
      onToggle={sourceEdit.toggleChannel}
    />
  );

  const screenTitle = isOptionsView ? t("来源选项") : t("频道管理");
  const sourceDisplayName = sourceEdit.name || source.name;
  const selectedSummaryText = t("已选 {value0}/{value1} 个频道", {
    value0: sourceEdit.selectedCount,
    value1: sourceEdit.channels.length,
  });
  const showSourceMeta = isChannelListReady || sourceEdit.dirty;
  const showMissingNameHint = !sourceEdit.name.trim();
  const isOptionsButtonDisabled = sourceEdit.busy || isChecking;
  const selectAllLabel = t(hasCategoryFilter ? "选中当前结果" : "全选");
  const deselectAllLabel = t(hasCategoryFilter ? "取消当前结果" : "全不选");
  const deselectAllAccessibilityLabel = t(
    hasCategoryFilter ? "取消选中当前结果" : "全不选",
  );
  const emptyListMessage = t(
    sourceEdit.channels.length ? "没有匹配的频道" : "此来源没有可选频道",
  );
  const footerStatusText = getFooterStatusText(sourceEdit);
  const detectButtonLabel = sourceEdit.phase
    ? t("停止")
    : t(source.kind === "url" ? "更新并检测" : "检测频道");
  const isDetectButtonDisabled = !isChannelListReady || sourceEdit.committing;
  const saveButtonLabel = t(sourceEdit.committing ? "正在保存…" : "保存");
  const listData = isChannelListReady ? visibleChannels : [];
  const headerContainerStyle = shouldScrollHeaderWithList
    ? [editStyles.header, editStyles.headerFlush]
    : editStyles.header;
  const keyboardBehavior = Platform.OS === "ios" ? "padding" : undefined;

  const headerControls = (
    <View style={headerContainerStyle}>
      <View style={editStyles.sourceLine}>
        <View style={editStyles.sourceTitle}>
          <Text numberOfLines={1} style={styles.heading}>
            {sourceDisplayName}
          </Text>
          {showSourceMeta && (
            <View style={editStyles.sourceMeta}>
              {isChannelListReady && (
                <Text style={styles.caption} accessibilityLiveRegion="polite">
                  {selectedSummaryText}
                </Text>
              )}
              {sourceEdit.dirty && (
                <Text style={styles.caption}>{t("未保存")}</Text>
              )}
            </View>
          )}
        </View>
        <Button
          label={t("来源选项")}
          secondary
          compact
          disabled={isOptionsButtonDisabled}
          onPress={handleOpenOptions}
        />
      </View>
      <ErrorNotice
        message={sourceEdit.error}
        onDismiss={sourceEdit.dismissError}
      />
      {showMissingNameHint && (
        <Text style={styles.caption}>{t("请填写名称")}</Text>
      )}
      {sourceEdit.channelsError ? (
        <>
          <ErrorNotice message={sourceEdit.channelsError} />
          {sourceEdit.channelsRetryable && (
            <Button
              label={t("重新读取频道")}
              secondary
              onPress={sourceEdit.reloadChannels}
            />
          )}
        </>
      ) : sourceEdit.channelsLoading ? (
        <View style={editStyles.line}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.caption}>{t("正在读取频道…")}</Text>
        </View>
      ) : (
        <>
          <SourceCategoryFilterBar
            categories={allCategories}
            selectedCategories={activeSelectedCategories}
            disabled={sourceEdit.busy}
            onClearAll={handleClearCategoryFilters}
            onToggleCategory={handleToggleCategoryFilter}
          />
          <View style={editStyles.line}>
            <Button
              label={selectAllLabel}
              compact
              secondary
              disabled={sourceEdit.busy || !canSelectVisibleChannels}
              onPress={handleSelectVisibleChannels}
            />
            <Button
              label={deselectAllLabel}
              accessibilityLabel={deselectAllAccessibilityLabel}
              compact
              secondary
              disabled={sourceEdit.busy || !canDeselectVisibleChannels}
              onPress={handleDeselectVisibleChannels}
            />
          </View>
        </>
      )}
    </View>
  );

  const emptyListElement = isChannelListReady ? (
    <Text style={[styles.muted, editStyles.empty]}>{emptyListMessage}</Text>
  ) : undefined;

  return (
    <SafeAreaView style={styles.screen}>
      <BackBar title={screenTitle} onBack={handleBack} />
      <KeyboardAvoidingView
        style={editStyles.root}
        behavior={keyboardBehavior}
      >
        {isOptionsView ? (
          <SourceOptionsForm
            sourceKind={source.kind}
            name={sourceEdit.name}
            url={sourceEdit.url}
            fileName={sourceEdit.fileName}
            operationError={operationError}
            isRemoving={isRemovingSource}
            isLocked={isRemovingSource || Boolean(sourceEdit.phase) || sourceEdit.committing}
            onDismissError={dismissOperationError}
            onChangeName={sourceEdit.setName}
            onChangeUrl={sourceEdit.setUrl}
            onChooseFile={handleChooseReplacementFile}
            onDone={handleCloseOptions}
            onRemove={handleRemoveButtonPress}
          />
        ) : (
          <>
            {!shouldScrollHeaderWithList && headerControls}
            <FlatList
              testID="source-edit-channel-list"
              style={editStyles.root}
              data={listData}
              keyExtractor={extractChannelKey}
              ListHeaderComponent={
                shouldScrollHeaderWithList ? headerControls : undefined
              }
              getItemLayout={getChannelItemLayout}
              renderItem={renderChannelItem}
              initialNumToRender={16}
              maxToRenderPerBatch={16}
              windowSize={9}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={editStyles.content}
              ListEmptyComponent={emptyListElement}
            />
            <View style={editStyles.footer}>
              {Boolean(footerStatusText) && (
                <Text style={styles.caption} accessibilityLiveRegion="polite">
                  {footerStatusText}
                </Text>
              )}
              <View style={[editStyles.line, editStyles.footerActions]}>
                <Button
                  label={detectButtonLabel}
                  secondary
                  style={editStyles.footerAction}
                  disabled={isDetectButtonDisabled}
                  onPress={handleDetectAction}
                />
                <Button
                  label={saveButtonLabel}
                  style={editStyles.footerAction}
                  disabled={!sourceEdit.canSave}
                  onPress={sourceEdit.save}
                />
              </View>
            </View>
          </>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const SourceCategoryFilterBar = memo(function SourceCategoryFilterBar({
  categories,
  selectedCategories,
  disabled,
  onClearAll,
  onToggleCategory,
}: {
  categories: readonly SourceChannelCategory[];
  selectedCategories: ReadonlySet<string>;
  disabled: boolean;
  onClearAll: () => void;
  onToggleCategory: (categoryName: string) => void;
}) {
  if (categories.length <= 1) return null;
  const isAllSelected = selectedCategories.size === 0;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={editStyles.categoryChips}
    >
      <Button
        label={t("全部")}
        compact
        secondary={!isAllSelected}
        selected={isAllSelected}
        disabled={disabled}
        onPress={onClearAll}
      />
      {categories.map((category) => (
        <CategoryFilterChip
          key={category.name}
          category={category}
          selected={selectedCategories.has(category.name)}
          disabled={disabled}
          onToggle={onToggleCategory}
        />
      ))}
    </ScrollView>
  );
});

const CategoryFilterChip = memo(function CategoryFilterChip({
  category,
  selected,
  disabled,
  onToggle,
}: {
  category: SourceChannelCategory;
  selected: boolean;
  disabled: boolean;
  onToggle: (categoryName: string) => void;
}) {
  const handlePress = useCallback(() => {
    onToggle(category.name);
  }, [onToggle, category.name]);
  const chipLabel = `${selected ? "✓ " : ""}${groupLabel(category.name)} ${category.channels.length}`;

  return (
    <Button
      label={chipLabel}
      compact
      secondary={!selected}
      selected={selected}
      disabled={disabled}
      onPress={handlePress}
    />
  );
});

function SourceOptionsForm({
  sourceKind,
  name,
  url,
  fileName,
  operationError,
  isRemoving,
  isLocked,
  onDismissError,
  onChangeName,
  onChangeUrl,
  onChooseFile,
  onDone,
  onRemove,
}: {
  sourceKind: Source["kind"];
  name: string;
  url: string;
  fileName: string;
  operationError: string;
  isRemoving: boolean;
  isLocked: boolean;
  onDismissError: () => void;
  onChangeName: (value: string) => void;
  onChangeUrl: (value: string) => void;
  onChooseFile: () => void;
  onDone: () => void;
  onRemove: () => void;
}) {
  const locationLabel = t(sourceKind === "file" ? "文件" : "链接");
  const replaceFileLabel = t("更换文件，当前 {value0}", { value0: fileName });
  const isEditable = !isLocked;

  return (
    <ScrollView
      contentContainerStyle={editStyles.options}
      keyboardShouldPersistTaps="handled"
    >
      <ErrorNotice message={operationError} onDismiss={onDismissError} />
      <Text style={styles.caption}>{t("名称")}</Text>
      <TextInput
        accessibilityLabel={t("来源名称")}
        style={styles.input}
        value={name}
        editable={isEditable}
        onChangeText={onChangeName}
        maxLength={100}
      />
      <Text style={styles.caption}>{locationLabel}</Text>
      {sourceKind === "file" ? (
        <Button
          label={replaceFileLabel}
          secondary
          disabled={isLocked}
          onPress={onChooseFile}
        />
      ) : (
        <TextInput
          accessibilityLabel={t("节目单链接")}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={styles.input}
          value={url}
          editable={isEditable}
          onChangeText={onChangeUrl}
        />
      )}
      <Button label={t("完成")} onPress={onDone} disabled={isRemoving} />
      <Button
        label={t("删除来源")}
        secondary
        danger
        disabled={isLocked}
        onPress={onRemove}
      />
    </ScrollView>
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
  channel: SourceChannelChoice;
  selected: boolean;
  status: SourceDraftStatus;
  disabled: boolean;
  height: number;
  onToggle: (groupKey: string) => void;
}) {
  const statusText = getDetectionStatusText(status);
  const accessibilityLabel = statusText
    ? `${channel.name} · ${statusText}`
    : channel.name;
  const groupSubtitle = displayGroups(channel.groupName) || t("未分组");
  const statusTextStyle =
    status === "available"
      ? [styles.caption, editStyles.available]
      : [styles.caption, editStyles.unavailable];
  const checkboxStyle = selected
    ? [editStyles.checkbox, editStyles.checkboxSelected]
    : editStyles.checkbox;

  const handlePress = useCallback(() => {
    onToggle(channel.groupKey);
  }, [onToggle, channel.groupKey]);

  const getRowStyle = useCallback(
    ({ pressed }: { pressed: boolean }) => [
      editStyles.channelRow,
      { height, opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
    ],
    [height, disabled],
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
          {groupSubtitle}
        </Text>
      </View>
      {Boolean(statusText) && <Text style={statusTextStyle}>{statusText}</Text>}
    </Pressable>
  );
});

const editStyles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8, gap: 8 },
  headerFlush: { paddingHorizontal: 0 },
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
