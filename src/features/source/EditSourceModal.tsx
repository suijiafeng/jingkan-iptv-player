import { t } from "../../i18n/core";
import { useLanguage } from "../../i18n/react";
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
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ConsentDialog, type ConsentRequest } from "../common/ConsentDialog";
import { ScreenModal } from "../common/ScreenModal";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import { channelRowHeight } from "../../components/ChannelRow";
import { displayGroups, groupLabel } from "../../domain/channelLabels";
import type { Source } from "../../domain/types";
import { createThemedStyles, useTheme, controls, type } from "../../theme";
import { mobileColors } from "../../mobileTheme";
import type { Repository } from "../../data/repository";
import { useSourceEdit, type SourceEditDeps } from "./useSourceEdit";
import {
  categorySelectionState,
  filterBySourceCategories,
  groupSourceChannelChoices,
  retainValidCategories,
  toggleCategorySelection,
  type SourceCategorySelectionState,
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
  available: "playlist.check.available",
  unavailable: "playlist.check.unavailable",
} as const;

function getDetectionStatusText(status: SourceDraftStatus): string {
  if (status === "available") return t(DETECTION_STATUS_LABELS.available);
  if (status === "unavailable") return t(DETECTION_STATUS_LABELS.unavailable);
  return "";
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
  const { styles, colors } = useTheme();
  const editStyles = useEditStyles();
  const {
    source,
    close,
    onRemove,
    operationError,
    dismissOperationError,
    requestCloseRef,
  } = props;
  const [savePrompt, setSavePrompt] = useState<{
    request: ConsentRequest;
    resolve: (save: boolean) => void;
  } | null>(null);
  useEffect(() => () => savePrompt?.resolve(false), [savePrompt]);
  const sourceEdit = useSourceEdit({
    ...props,
    deps: {
      ...props.deps,
      confirmSaveWhileChecking: (title, message, action, cancel) =>
        new Promise<boolean>((resolve) => {
          setSavePrompt({
            request: {
              title,
              points: [message],
              actions: [
                { label: cancel, value: "continue" },
                { label: action, value: "save" },
              ],
              dismissValue: "continue",
            },
            resolve,
          });
        }),
    },
  });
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

  const handleCloseOptions = () => {
    Keyboard.dismiss();
    setIsOptionsView(false);
  };
  const handleBack = () => {
    if (isRemovalPendingRef.current) return;
    if (isOptionsView) handleCloseOptions();
    else sourceEdit.cancel();
  };

  useEffect(() => {
    requestCloseRef.current = handleBack;
  });

  const handleRemoveSource = async () => {
    if (
      isRemovalPendingRef.current ||
      sourceEdit.phase ||
      sourceEdit.committing
    )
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
  const handleOpenOptions = useCallback(() => setIsOptionsView(true), []);
  const handleClearCategoryFilters = useCallback(
    () => setSelectedCategories(new Set()),
    [],
  );
  const handleToggleCategoryFilter = useCallback((categoryName: string) => {
    setSelectedCategories((previous) =>
      toggleCategorySelection(previous, categoryName),
    );
  }, []);
  const handleToggleCategoryVisibility = useCallback(
    (category: SourceChannelCategory, visible: boolean) => {
      sourceEdit.setChannelKeysVisible(
        category.channels.map((channel) => channel.groupKey),
        visible,
      );
    },
    [sourceEdit],
  );
  const handleChooseReplacementFile = () => {
    setIsOptionsView(false);
    sourceEdit.chooseFile();
  };
  const handleRemoveButtonPress = () => {
    void handleRemoveSource();
  };
  const handleDetect = () => {
    Keyboard.dismiss();
    sourceEdit.detect(() => setIsOptionsView(false));
  };
  const displayError = sourceEdit.error || operationError;
  const dismissError = sourceEdit.error
    ? sourceEdit.dismissError
    : dismissOperationError;

  const getChannelItemLayout = shouldScrollHeaderWithList
    ? undefined
    : (
        _rows: ArrayLike<SourceChannelChoice> | null | undefined,
        index: number,
      ) => ({
        index,
        length: rowHeight,
        offset: rowHeight * index,
      });

  const renderChannelItem = ({
    item,
  }: ListRenderItemInfo<SourceChannelChoice>) => (
    <SourceChannelRow
      channel={item}
      selected={!sourceEdit.hiddenGroupKeys.has(item.groupKey)}
      status={sourceEdit.channelStatus.get(item.groupKey) ?? "unknown"}
      disabled={sourceEdit.busy}
      height={rowHeight}
      onToggle={sourceEdit.toggleChannel}
    />
  );

  const screenTitle = isOptionsView
    ? t("playlist.edit.options")
    : t("playlist.edit.channels");
  const sourceDisplayName = sourceEdit.name || source.name;
  const selectedSummaryText = t("playlist.selection.selectedCount", {
    selected: sourceEdit.selectedCount,
    count: sourceEdit.channels.length,
  });
  const showSourceMeta = isChannelListReady || sourceEdit.dirty;
  const showMissingNameHint = !sourceEdit.name.trim();
  const isOptionsButtonDisabled = sourceEdit.busy;
  const emptyListMessage = t(
    sourceEdit.channels.length
      ? "playlist.selection.noMatches"
      : "playlist.selection.empty",
  );
  const isRefreshing = sourceEdit.phase === "refreshing";
  const updateAction = {
    label: t(isRefreshing ? "update.cancel" : "playlist.check.updateAndCheck"),
    disabled: isRefreshing ? sourceEdit.committing : !sourceEdit.canRefresh,
    onPress: isRefreshing
      ? sourceEdit.stopTask
      : () => {
          Keyboard.dismiss();
          sourceEdit.refreshAndDetect();
        },
  };
  const saveButtonLabel = t(
    sourceEdit.committing ? "playlist.edit.saving" : "common.save",
  );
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
                <Text style={styles.caption}>{t("playlist.edit.unsaved")}</Text>
              )}
            </View>
          )}
        </View>
        <Button
          label={t("playlist.edit.options")}
          secondary
          compact
          disabled={isOptionsButtonDisabled}
          onPress={handleOpenOptions}
        />
      </View>
      {isChannelListReady &&
        sourceEdit.channels.length > 0 &&
        sourceEdit.selectedCount === 0 && (
          <Text style={styles.caption}>
            {t("playlist.check.hideAllWarning")}
          </Text>
        )}
      {showMissingNameHint && (
        <Text style={styles.caption}>{t("playlist.edit.missingName")}</Text>
      )}
      {sourceEdit.channelsError ? (
        <>
          <ErrorNotice message={sourceEdit.channelsError} />
          {sourceEdit.channelsRetryable && (
            <Button
              label={t("library.retry")}
              secondary
              onPress={sourceEdit.reloadChannels}
            />
          )}
        </>
      ) : sourceEdit.channelsLoading ? (
        <View style={editStyles.line}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.caption}>{t("library.loading")}</Text>
        </View>
      ) : (
        <SourceCategoryFilterBar
          categories={allCategories}
          selectedCategories={activeSelectedCategories}
          hiddenGroupKeys={sourceEdit.hiddenGroupKeys}
          disabled={sourceEdit.busy}
          onClearAll={handleClearCategoryFilters}
          onToggleCategoryFilter={handleToggleCategoryFilter}
          onToggleCategoryVisibility={handleToggleCategoryVisibility}
        />
      )}
    </View>
  );

  const emptyListElement = isChannelListReady ? (
    <Text style={[styles.muted, editStyles.empty]}>{emptyListMessage}</Text>
  ) : undefined;

  return (
    <SafeAreaView style={styles.screen}>
      <BackBar title={screenTitle} onBack={handleBack} />
      <KeyboardAvoidingView style={editStyles.root} behavior={keyboardBehavior}>
        {isOptionsView ? (
          <SourceOptionsForm
            sourceKind={source.kind}
            name={sourceEdit.name}
            url={sourceEdit.url}
            fileName={sourceEdit.fileName}
            operationError={displayError}
            statusMessage={sourceEdit.statusMessage}
            canDetect={sourceEdit.canDetect}
            isRemoving={isRemovingSource}
            isLocked={
              isRemovingSource ||
              Boolean(sourceEdit.phase) ||
              sourceEdit.committing
            }
            onDismissError={dismissError}
            onChangeName={sourceEdit.setName}
            onChangeUrl={sourceEdit.setUrl}
            onChooseFile={handleChooseReplacementFile}
            onDetect={handleDetect}
            onBack={handleCloseOptions}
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
              {Boolean(displayError) && (
                <View style={editStyles.errorBanner}>
                  <Text
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    style={editStyles.errorMessage}
                  >
                    {displayError}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("common.dismiss")}
                    onPress={dismissError}
                    style={({ pressed }) => [
                      editStyles.dismissError,
                      pressed && editStyles.pressed,
                    ]}
                  >
                    <Text style={editStyles.dismissMark}>×</Text>
                  </Pressable>
                </View>
              )}
              {!sourceEdit.committing && Boolean(sourceEdit.statusMessage) && (
                <Text style={styles.caption} accessibilityLiveRegion="polite">
                  {sourceEdit.statusMessage}
                </Text>
              )}
              <View style={[editStyles.line, editStyles.footerActions]}>
                {sourceEdit.phase === "checking" ? (
                  <Button
                    label={t("playlist.check.stop")}
                    secondary
                    style={editStyles.footerAction}
                    onPress={sourceEdit.stopTask}
                  />
                ) : source.kind === "url" ? (
                  <Button
                    secondary
                    style={editStyles.footerAction}
                    {...updateAction}
                  />
                ) : null}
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
      {savePrompt && (
        <ConsentDialog
          visible
          request={savePrompt.request}
          onAnswer={(value) => {
            savePrompt.resolve(value === "save");
            setSavePrompt(null);
          }}
        />
      )}
    </SafeAreaView>
  );
}

function getCategoryCheckboxMark(checked: boolean | "mixed"): string {
  if (checked === true) return "✓";
  if (checked === "mixed") return "−";
  return "";
}

const SourceCategoryFilterBar = memo(function SourceCategoryFilterBar({
  categories,
  selectedCategories,
  hiddenGroupKeys,
  disabled,
  onClearAll,
  onToggleCategoryFilter,
  onToggleCategoryVisibility,
}: {
  categories: readonly SourceChannelCategory[];
  selectedCategories: ReadonlySet<string>;
  hiddenGroupKeys: ReadonlySet<string>;
  disabled: boolean;
  onClearAll: () => void;
  onToggleCategoryFilter: (categoryName: string) => void;
  onToggleCategoryVisibility: (
    category: SourceChannelCategory,
    visible: boolean,
  ) => void;
}) {
  const editStyles = useEditStyles();
  useLanguage();
  if (categories.length <= 1) return null;
  const isAllSelected = selectedCategories.size === 0;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={editStyles.categoryChips}
    >
      <Button
        label={t("filter.all")}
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
          selectionState={categorySelectionState(
            category.channels,
            (channel) => !hiddenGroupKeys.has(channel.groupKey),
          )}
          isFilterActive={selectedCategories.has(category.name)}
          disabled={disabled}
          onToggleFilter={onToggleCategoryFilter}
          onToggleVisibility={onToggleCategoryVisibility}
        />
      ))}
    </ScrollView>
  );
});

const CategoryFilterChip = memo(function CategoryFilterChip({
  category,
  selectionState,
  isFilterActive,
  disabled,
  onToggleFilter,
  onToggleVisibility,
}: {
  category: SourceChannelCategory;
  selectionState: SourceCategorySelectionState;
  isFilterActive: boolean;
  disabled: boolean;
  onToggleFilter: (categoryName: string) => void;
  onToggleVisibility: (
    category: SourceChannelCategory,
    visible: boolean,
  ) => void;
}) {
  const editStyles = useEditStyles();
  useLanguage();
  const categoryTitle = groupLabel(category.name);
  const countLabel = `${selectionState.selected}/${selectionState.total}`;
  const isAnyChannelSelected = selectionState.checked !== false;
  const checkboxMark = getCategoryCheckboxMark(selectionState.checked);
  const isDimmed = !isAnyChannelSelected && !isFilterActive;

  const chipContainerStyle = [
    editStyles.categoryChip,
    isFilterActive && editStyles.categoryChipActive,
    isDimmed && editStyles.categoryChipDimmed,
    disabled && editStyles.categoryChipDisabled,
  ];
  const checkboxStyle = isAnyChannelSelected
    ? [editStyles.chipCheckbox, editStyles.chipCheckboxSelected]
    : editStyles.chipCheckbox;
  const labelStyle = isFilterActive
    ? [editStyles.chipLabel, editStyles.chipLabelActive]
    : editStyles.chipLabel;
  const countStyle = isFilterActive
    ? [editStyles.chipCount, editStyles.chipLabelActive]
    : editStyles.chipCount;

  const handlePressCheckbox = useCallback(() => {
    onToggleVisibility(category, selectionState.checked !== true);
  }, [onToggleVisibility, category, selectionState.checked]);

  const handlePressFilter = useCallback(() => {
    onToggleFilter(category.name);
  }, [onToggleFilter, category.name]);

  const getSegmentStyle = useCallback(
    ({ pressed }: { pressed: boolean }) =>
      pressed ? editStyles.pressed : undefined,
    [editStyles.pressed],
  );

  return (
    <View style={chipContainerStyle}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${categoryTitle} ${countLabel}`}
        accessibilityState={{ checked: selectionState.checked, disabled }}
        disabled={disabled}
        onPress={handlePressCheckbox}
        style={({ pressed }) => [
          editStyles.chipCheckArea,
          pressed && editStyles.pressed,
        ]}
      >
        <View style={checkboxStyle}>
          {Boolean(checkboxMark) && (
            <Text style={editStyles.chipCheckmark}>{checkboxMark}</Text>
          )}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${categoryTitle} ${countLabel}`}
        accessibilityState={{ selected: isFilterActive, disabled }}
        disabled={disabled}
        onPress={handlePressFilter}
        style={getSegmentStyle}
      >
        <View style={editStyles.chipTextArea}>
          <Text numberOfLines={1} style={labelStyle}>
            {categoryTitle}
          </Text>
          <Text numberOfLines={1} style={countStyle}>
            {countLabel}
          </Text>
        </View>
      </Pressable>
    </View>
  );
});

function SourceOptionsForm({
  sourceKind,
  name,
  url,
  fileName,
  operationError,
  statusMessage,
  canDetect,
  isRemoving,
  isLocked,
  onDismissError,
  onChangeName,
  onChangeUrl,
  onChooseFile,
  onDetect,
  onBack,
  onRemove,
}: {
  sourceKind: Source["kind"];
  name: string;
  url: string;
  fileName: string;
  operationError: string;
  statusMessage: string;
  canDetect: boolean;
  isRemoving: boolean;
  isLocked: boolean;
  onDismissError: () => void;
  onChangeName: (value: string) => void;
  onChangeUrl: (value: string) => void;
  onChooseFile: () => void;
  onDetect: () => void;
  onBack: () => void;
  onRemove: () => void;
}) {
  const { styles, mode } = useTheme();
  const editStyles = useEditStyles();
  const locationLabel = t(
    sourceKind === "file" ? "playlist.edit.file" : "playlist.edit.link",
  );
  const replaceFileLabel = t("playlist.edit.replaceNamedFile", {
    fileName: fileName,
  });
  const isEditable = !isLocked;

  return (
    <ScrollView
      contentContainerStyle={editStyles.options}
      keyboardShouldPersistTaps="handled"
    >
      <ErrorNotice message={operationError} onDismiss={onDismissError} />
      <Text style={styles.fieldLabel}>{t("playlist.edit.name")}</Text>
      <TextInput
        accessibilityLabel={t("playlist.edit.sourceName")}
        style={styles.input}
        value={name}
        editable={isEditable}
        keyboardAppearance={mode}
        onChangeText={onChangeName}
        maxLength={100}
      />
      <Text style={styles.fieldLabel}>{locationLabel}</Text>
      {sourceKind === "file" ? (
        <Button
          label={replaceFileLabel}
          secondary
          disabled={isLocked}
          onPress={onChooseFile}
        />
      ) : (
        <TextInput
          accessibilityLabel={t("playlist.edit.url")}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          keyboardAppearance={mode}
          style={styles.input}
          value={url}
          editable={isEditable}
          onChangeText={onChangeUrl}
        />
      )}
      {Boolean(statusMessage) && (
        <Text style={styles.caption} accessibilityLiveRegion="polite">
          {statusMessage}
        </Text>
      )}
      <View style={editStyles.availabilityAction}>
        <Button
          label={t("playlist.check.checkAvailability")}
          disabled={!canDetect || isRemoving}
          onPress={onDetect}
        />
        <Text style={styles.caption}>{t("playlist.check.progressHint")}</Text>
      </View>
      <Button
        label={t("playlist.edit.backToChannels")}
        secondary
        onPress={onBack}
        disabled={isRemoving}
      />
      <Button
        label={t("playlist.edit.deleteSource")}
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
  const { styles } = useTheme();
  const editStyles = useEditStyles();
  useLanguage();
  const statusText = getDetectionStatusText(status);
  const accessibilityLabel = statusText
    ? `${channel.name} · ${statusText}`
    : channel.name;
  const groupSubtitle =
    displayGroups(channel.groupName) || t("category.ungrouped");
  const statusTextStyle =
    status === "available"
      ? [styles.caption, editStyles.available]
      : [styles.caption, editStyles.unavailable];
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
          {groupSubtitle}
        </Text>
      </View>
      {Boolean(statusText) && <Text style={statusTextStyle}>{statusText}</Text>}
    </Pressable>
  );
});

const useEditStyles = createThemedStyles(({ colors, mode }) => ({
  root: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 16 },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 8, gap: 8 },
  headerFlush: { paddingHorizontal: 0 },
  options: { paddingHorizontal: 20, paddingTop: 16, gap: 12 },
  availabilityAction: { gap: 8 },
  categoryChips: { flexDirection: "row", alignItems: "center", gap: 8 },
  categoryChip: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 34,
    borderRadius: controls.radius,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.raised,
  },
  categoryChipActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accentBorder,
  },
  categoryChipDimmed: { opacity: 0.65 },
  categoryChipDisabled: { opacity: 0.45 },
  chipCheckArea: {
    minHeight: 34,
    paddingLeft: 9,
    paddingRight: 5,
    justifyContent: "center",
    alignItems: "center",
  },
  chipCheckbox: {
    width: 17,
    height: 17,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: colors.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  chipCheckboxSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accentBorder,
  },
  chipCheckmark: {
    fontSize: 12,
    lineHeight: 14,
    fontWeight: "700",
    color: colors.ink,
  },
  chipTextArea: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingLeft: 2,
    paddingRight: 10,
  },
  chipLabel: { ...type.chip, color: colors.text },
  chipCount: { ...type.caption, color: colors.muted },
  chipLabelActive: { color: colors.accent },
  pressed: { opacity: controls.pressedOpacity },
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
    backgroundColor: colors.accent,
    borderColor: colors.accentBorder,
  },
  checkboxDisabled: { opacity: 0.5 },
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
    borderTopWidth: 1,
    borderTopColor: mobileColors[mode].divider,
    backgroundColor: colors.bg,
  },
  footerActions: { gap: 10 },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 12,
    borderLeftWidth: 3,
    borderColor: colors.bad,
    borderRadius: controls.radius,
    backgroundColor: colors.surface,
  },
  errorMessage: { ...type.muted, flex: 1, paddingVertical: 8, color: colors.text },
  dismissError: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  dismissMark: { ...type.heading, color: colors.muted },
  footerAction: { flexBasis: 126, flexGrow: 1 },
}));
