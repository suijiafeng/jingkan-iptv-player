import {
  forwardRef,
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useTVEventHandler,
  View,
  type LayoutChangeEvent,
  type ListRenderItemInfo,
  type TextStyle,
} from "react-native";
import * as Network from "expo-network";
import type { Repository } from "../../data/repository";
import { ImportIOError } from "../../data/importIO";
import { groupLabel } from "../../domain/channelLabels";
import type { Channel, Source } from "../../domain/types";
import { useSourceEdit, type SourceEdit } from "../source/useSourceEdit";
import {
  categorySelectionState,
  filterBySourceCategories,
  filterSourceChannelChoices,
  groupSourceChannelChoices,
  retainValidCategories,
  toggleCategorySelection,
  type SourceCategorySelectionState,
  type SourceChannelCategory,
} from "../source/sourceChannelSelection";
import type { SourceDraftStatus } from "../source/sourceDraftCheck";
import { isOffline } from "../player/playbackController";
import { getTvSourceRepository } from "./tvRepository";
import {
  tvSourceChoices,
  tvSourceChoiceState,
  type TvSourceChoice,
} from "./tvSourceChoices";
import { TvMarqueeText } from "./TvMarqueeText";
import {
  TvButton,
  TvDialog,
  TvLayoutContext,
  TvNotice,
  TvTextScaleContext,
  tvColors,
} from "./TvUi";

export interface TvSourceManagerHandle {
  back(): boolean;
  leave(action: () => void): void;
}

interface Props {
  repository: Repository;
  source: Source;
  currentSourceId?: string;
  onClose(): void;
  onChanged(): void;
  onModalChange(open: boolean): void;
}

interface ConfirmPrompt {
  title: string;
  message: string;
  acceptLabel: string;
  resolve(accepted: boolean): void;
}

const TOP_OFFSET = { x: 0, y: 0 };
const EMPTY_PROJECTED_ROWS: Channel[] = [];

function getTvProgressMessage(sourceEdit: SourceEdit): string {
  if (sourceEdit.phase === "reading") return "正在读取节目单…";
  if (sourceEdit.phase === "checking") {
    return sourceEdit.progress
      ? `正在检测 ${sourceEdit.progress.done}/${sourceEdit.progress.total}`
      : "正在准备检测…";
  }
  return sourceEdit.committing ? "正在保存…" : "";
}

function getDetectButtonTitle(
  sourceEdit: SourceEdit,
  sourceKind: Source["kind"],
): string {
  if (sourceEdit.phase) return "停止检测";
  if (sourceEdit.needsLinkPreview) return "读取新链接";
  return sourceKind === "url" ? "更新并检测" : "检测";
}

function getTvStatusLabel(status: SourceDraftStatus): string {
  if (status === "available") return "可用";
  if (status === "unavailable") return "不可用";
  return "";
}

function getCheckboxSymbol(checked: boolean | "mixed"): string {
  if (checked === "mixed") return "−";
  return checked ? "✓" : "○";
}

function extractTvChoiceKey(choice: TvSourceChoice): string {
  return choice.groupKey;
}

/** One shared draft, including while the source options page is open. */
export const TvSourceManager = forwardRef<TvSourceManagerHandle, Props>(
  function TvSourceManager(
    { repository, source, currentSourceId, onClose, onChanged, onModalChange },
    ref,
  ) {
    const textScale = useContext(TvTextScaleContext);
    const { compact } = useContext(TvLayoutContext);
    const sourceRepo = useMemo(
      () => getTvSourceRepository(repository),
      [repository],
    );
    const mountedRef = useRef(true);
    const enteredAtRef = useRef(0);
    const remoteAllowedRef = useRef(true);

    const [isOptionsView, setIsOptionsView] = useState(false);
    const [confirmPrompt, setConfirmPrompt] = useState<ConfirmPrompt | null>(
      null,
    );
    const confirmPromptRef = useRef<ConfirmPrompt | null>(null);
    const [isSavingSourceAction, setIsSavingSourceAction] = useState(false);
    const [operationError, setOperationError] = useState("");
    const groupingRequestKey = `${source.id}:${source.revision}`;
    const [groupingState, setGroupingState] = useState<{
      key: string;
      rows: Channel[];
      error: string;
    }>({ key: "", rows: EMPTY_PROJECTED_ROWS, error: "" });
    const isGroupingLoading = groupingState.key !== groupingRequestKey;
    const projectedRows = isGroupingLoading
      ? EMPTY_PROJECTED_ROWS
      : groupingState.rows;
    const groupingError = isGroupingLoading ? "" : groupingState.error;
    const [selectedCategories, setSelectedCategories] = useState<
      ReadonlySet<string>
    >(() => new Set());
    const [listViewportHeight, setListViewportHeight] = useState(0);

    const [focusedKey, setFocusedKey] = useState("search");
    const [shouldRequestFocus, setShouldRequestFocus] = useState(true);
    const focusFrameRef = useRef<number | null>(null);
    const focusedChannelKeyRef = useRef<string | null>(null);
    const focusBeforePromptRef = useRef("search");
    const previousPhaseRef = useRef<"reading" | "checking" | null>(null);
    const initialFocusPlacedRef = useRef(false);

    const searchFieldRef = useRef<FieldHandle>(null);
    const nameFieldRef = useRef<FieldHandle>(null);
    const addressFieldRef = useRef<FieldHandle>(null);

    const askConfirmation = (
      title: string,
      message: string,
      acceptLabel: string,
      restoreFocusKey = focusedKey,
    ) =>
      new Promise<boolean>((resolve) => {
        if (confirmPromptRef.current || !mountedRef.current) {
          resolve(false);
          return;
        }
        focusBeforePromptRef.current = restoreFocusKey;
        const nextPrompt = { title, message, acceptLabel, resolve };
        confirmPromptRef.current = nextPrompt;
        setConfirmPrompt(nextPrompt);
      });

    const resolveConfirmation = useCallback((accepted: boolean) => {
      const pending = confirmPromptRef.current;
      confirmPromptRef.current = null;
      setConfirmPrompt(null);
      setFocusedKey(focusBeforePromptRef.current);
      setShouldRequestFocus(true);
      pending?.resolve(accepted);
    }, []);

    useEffect(() => {
      mountedRef.current = true;
      enteredAtRef.current = Date.now();
      return () => {
        mountedRef.current = false;
        if (focusFrameRef.current !== null)
          cancelAnimationFrame(focusFrameRef.current);
        confirmPromptRef.current?.resolve(false);
        confirmPromptRef.current = null;
      };
    }, []);

    useEffect(() => {
      onModalChange(Boolean(confirmPrompt));
      return () => onModalChange(false);
    }, [confirmPrompt, onModalChange]);

    useEffect(() => {
      let isCurrent = true;
      void repository
        .listChannels({
          sourceId: source.id,
          includeVariants: true,
          includeInactive: true,
          includeHidden: true,
        })
        .then((rows) => {
          if (isCurrent) {
            setGroupingState({ key: groupingRequestKey, rows, error: "" });
          }
        })
        .catch(() => {
          if (isCurrent) {
            setGroupingState({
              key: groupingRequestKey,
              rows: EMPTY_PROJECTED_ROWS,
              error: "线路分组未能读取，请重新进入此播放源。",
            });
          }
        });
      return () => {
        isCurrent = false;
      };
    }, [repository, source.id, groupingRequestKey]);

    const sourceEdit = useSourceEdit({
      repo: sourceRepo,
      source,
      close: onClose,
      changed: onChanged,
      deps: {
        mounted: mountedRef,
        remoteRef: remoteAllowedRef,
        guardRemote: async (signal?: AbortSignal) => !signal?.aborted,
        checkNetwork: async (signal?: AbortSignal) => {
          const network = await Network.getNetworkStateAsync();
          if (signal?.aborted) return false;
          if (isOffline(network))
            throw new ImportIOError("当前没有可用网络，请连接后重试");
          return true;
        },
        // TvApp's revision reload reconciles the selected route and invalidates probes.
        reconcilePlayingSources: async () => {},
        reportPlaybackError: () => {
          if (mountedRef.current)
            setOperationError("来源已保存，请重新打开频道");
        },
        confirmDiscard: () =>
          askConfirmation(
            "放弃这次修改？",
            "尚未保存的修改和频道选择将被丢弃。",
            "放弃修改",
          ),
      },
    });

    const isInteractionDisabled =
      sourceEdit.busy ||
      isSavingSourceAction ||
      Boolean(confirmPrompt) ||
      isGroupingLoading;

    const closeActiveKeyboard = () =>
      searchFieldRef.current?.back() ||
      nameFieldRef.current?.back() ||
      addressFieldRef.current?.back();

    const focusTarget = useCallback((target: string) => {
      setFocusedKey(target);
      setShouldRequestFocus(true);
    }, []);

    const trackFocusTarget = useCallback(
      (target: string) => () => {
        setFocusedKey(target);
        setShouldRequestFocus(false);
      },
      [],
    );

    useEffect(() => {
      const wasReading = previousPhaseRef.current === "reading";
      previousPhaseRef.current = sourceEdit.phase;
      if (
        isGroupingLoading ||
        sourceEdit.channelsLoading ||
        sourceEdit.channelsError ||
        isOptionsView ||
        confirmPrompt ||
        sourceEdit.committing
      )
        return;
      if (
        !initialFocusPlacedRef.current ||
        (wasReading && sourceEdit.phase !== "reading")
      ) {
        initialFocusPlacedRef.current = true;
        const frame = requestAnimationFrame(() => {
          if (!mountedRef.current) return;
          setFocusedKey("search");
          setShouldRequestFocus(true);
        });
        return () => cancelAnimationFrame(frame);
      }
    }, [
      isGroupingLoading,
      sourceEdit.channelsLoading,
      sourceEdit.channelsError,
      isOptionsView,
      confirmPrompt,
      sourceEdit.phase,
      sourceEdit.committing,
    ]);

    useTVEventHandler((event) => {
      if (
        event.eventType !== "right" ||
        (event.eventKeyAction !== undefined &&
          Number(event.eventKeyAction) !== 1) ||
        isOptionsView ||
        isInteractionDisabled ||
        !sourceEdit.canSave ||
        !focusedChannelKeyRef.current
      )
        return;
      // Wait for Android's geometric focus move, then take the direct save path.
      if (focusFrameRef.current !== null)
        cancelAnimationFrame(focusFrameRef.current);
      focusFrameRef.current = requestAnimationFrame(() => {
        focusFrameRef.current = null;
        if (mountedRef.current) focusTarget("save");
      });
    });

    const handleLeave = async (action: () => void) => {
      if (isSavingSourceAction || confirmPromptRef.current) return;
      closeActiveKeyboard();
      if (await sourceEdit.confirmLeave()) action();
    };

    const handleBack = () => {
      if (confirmPromptRef.current) {
        resolveConfirmation(false);
        return true;
      }
      if (closeActiveKeyboard()) return true;
      if (isSavingSourceAction || sourceEdit.committing) return true;
      if (isOptionsView) {
        sourceEdit.stopDetection();
        setIsOptionsView(false);
        focusTarget("options");
        return true;
      }
      sourceEdit.cancel();
      return true;
    };

    useImperativeHandle(ref, () => ({
      back: handleBack,
      leave: (action) => {
        void handleLeave(action);
      },
    }));

    const handleToggleSourceEnabled = async () => {
      if (isInteractionDisabled) return;
      const isPlayingCurrentSource =
        source.enabled && currentSourceId === source.id;
      if (isPlayingCurrentSource) sourceEdit.stopDetection();
      const approved = isPlayingCurrentSource
        ? await askConfirmation(
            "停用正在播放的来源？",
            sourceEdit.dirty
              ? "当前播放可能停止，未保存的修改也会丢弃。"
              : "当前频道若没有其他可用线路，将停止播放。",
            "停用播放源",
            "source-enabled",
          )
        : await sourceEdit.confirmLeave();
      if (!approved || !mountedRef.current) return;
      setIsSavingSourceAction(true);
      setOperationError("");
      try {
        await sourceRepo.setSourceEnabled(source.id, !source.enabled);
        if (!mountedRef.current) return;
        onChanged();
        onClose();
      } catch {
        if (mountedRef.current) setOperationError("启停状态未保存，请重试。");
      } finally {
        if (mountedRef.current) setIsSavingSourceAction(false);
      }
    };

    const handleRemoveSource = async () => {
      if (isInteractionDisabled) return;
      sourceEdit.stopDetection();
      const approved = await askConfirmation(
        "移除播放源？",
        `移除“${source.name}”及其频道，尚未保存的修改也会丢弃。`,
        "移除播放源",
        "source-remove",
      );
      if (!approved || !mountedRef.current) return;
      setIsSavingSourceAction(true);
      setOperationError("");
      try {
        await sourceRepo.deleteSource(source.id);
        if (!mountedRef.current) return;
        onChanged();
        onClose();
      } catch {
        if (mountedRef.current) setOperationError("播放源未能移除，请重试。");
      } finally {
        if (mountedRef.current) setIsSavingSourceAction(false);
      }
    };

    const rowHeight = Math.round((compact ? 42 : 50) * textScale);
    const captionTextStyle = useMemo<TextStyle>(
      () => ({ fontSize: 11 * textScale, lineHeight: 16 * textScale }),
      [textScale],
    );
    const clearSearchButtonStyle = useMemo(
      () => ({ minWidth: 60 * textScale }),
      [textScale],
    );

    const choices = useMemo(
      () => tvSourceChoices(source.id, sourceEdit.channels, projectedRows),
      [source.id, sourceEdit.channels, projectedRows],
    );
    const allCategories = useMemo(
      () => groupSourceChannelChoices(choices),
      [choices],
    );
    const activeSelectedCategories = useMemo(
      () => retainValidCategories(selectedCategories, allCategories),
      [allCategories, selectedCategories],
    );
    const listResetKey = `${sourceEdit.query}:${[...activeSelectedCategories].sort().join(",")}`;
    const choiceStates = useMemo(
      () =>
        new Map(
          choices.map((choice) => [
            choice.groupKey,
            tvSourceChoiceState(
              choice,
              sourceEdit.hiddenGroupKeys,
              sourceEdit.channelStatus,
            ),
          ]),
        ),
      [choices, sourceEdit.hiddenGroupKeys, sourceEdit.channelStatus],
    );
    const filteredChoices = useMemo(
      () =>
        filterBySourceCategories(
          filterSourceChannelChoices(choices, sourceEdit.query),
          activeSelectedCategories,
        ),
      [choices, sourceEdit.query, activeSelectedCategories],
    );

    const selectedChannelCount = choices.filter(
      (choice) => choiceStates.get(choice.groupKey)!.selected > 0,
    ).length;
    const hasActiveFilter =
      Boolean(sourceEdit.query) || activeSelectedCategories.size > 0;

    const handleClearCategoryFilters = useCallback(() => {
      setSelectedCategories(new Set());
    }, []);
    const handleToggleCategoryFilter = useCallback((categoryName: string) => {
      setSelectedCategories((previous) =>
        toggleCategorySelection(previous, categoryName),
      );
    }, []);
    const handleToggleCategoryVisibility = useCallback(
      (category: SourceChannelCategory<TvSourceChoice>, visible: boolean) => {
        sourceEdit.setChannelKeysVisible(
          category.channels.flatMap((choice) => choice.rawKeys),
          visible,
        );
      },
      [sourceEdit],
    );
    const handleOpenOptions = useCallback(() => {
      setIsOptionsView(true);
      focusTarget("name");
    }, [focusTarget]);
    const handleCloseOptions = useCallback(() => {
      setIsOptionsView(false);
      focusTarget("options");
    }, [focusTarget]);
    const handleClearSearch = useCallback(() => {
      sourceEdit.setQuery("");
      focusTarget("search");
    }, [sourceEdit, focusTarget]);
    const handleDetectPress = () => {
      // The OK release that opened this page must not also start a network task.
      if (Date.now() - enteredAtRef.current < 250) return;
      focusTarget("detect");
      if (sourceEdit.phase) sourceEdit.stopDetection();
      else sourceEdit.detect();
    };
    const handleViewportLayout = useCallback(
      ({ nativeEvent }: LayoutChangeEvent) => {
        setListViewportHeight(Math.max(0, nativeEvent.layout.height));
      },
      [],
    );
    const handleChannelFocus = useCallback((groupKey: string) => {
      focusedChannelKeyRef.current = groupKey;
      setFocusedKey(groupKey);
      setShouldRequestFocus(false);
    }, []);
    const handleChannelBlur = useCallback((groupKey: string) => {
      if (focusedChannelKeyRef.current === groupKey)
        focusedChannelKeyRef.current = null;
    }, []);
    const handleChannelToggle = useCallback(
      (rawKeys: string[], visible: boolean) => {
        sourceEdit.setChannelKeysVisible(rawKeys, visible);
      },
      [sourceEdit],
    );

    const getChannelItemLayout = useCallback(
      (_data: ArrayLike<TvSourceChoice> | null | undefined, index: number) => ({
        length: rowHeight,
        offset: rowHeight * index,
        index,
      }),
      [rowHeight],
    );

    const renderChannelItem = ({
      item,
    }: ListRenderItemInfo<TvSourceChoice>) => {
      const choiceState = choiceStates.get(item.groupKey)!;
      return (
        <TvChannelRow
          choice={item}
          checked={choiceState.checked}
          status={choiceState.status}
          disabled={isInteractionDisabled}
          rowHeight={rowHeight}
          textScale={textScale}
          captionTextStyle={captionTextStyle}
          preferredFocus={shouldRequestFocus && focusedKey === item.groupKey}
          onFocusChannel={handleChannelFocus}
          onBlurChannel={handleChannelBlur}
          onToggleChannel={handleChannelToggle}
        />
      );
    };

    const formValidationError = !sourceEdit.name.trim() ? "请输入来源名称" : "";
    const bannerErrorMessage =
      operationError ||
      sourceEdit.error ||
      formValidationError ||
      groupingError;
    const progressMessage = getTvProgressMessage(sourceEdit);
    const showProgressBanner = Boolean(progressMessage) || isSavingSourceAction;
    const progressBannerLabel = isSavingSourceAction
      ? "正在保存…"
      : progressMessage;
    const isProgressFocusable = sourceEdit.committing || isSavingSourceAction;
    const detectButtonTitle = getDetectButtonTitle(sourceEdit, source.kind);
    const isDetectButtonDisabled =
      isSavingSourceAction ||
      Boolean(confirmPrompt) ||
      isGroupingLoading ||
      sourceEdit.channelsLoading ||
      Boolean(sourceEdit.channelsError) ||
      sourceEdit.committing ||
      (!sourceEdit.phase && sourceEdit.busy);
    const selectionSummaryText = hasActiveFilter
      ? `本来源已选 ${selectedChannelCount}/${choices.length} · 当前 ${filteredChoices.length}`
      : `本来源已选 ${selectedChannelCount}/${choices.length}`;
    const showEmptySelectionWarning =
      choices.length > 0 && selectedChannelCount === 0;
    const isListLoading = sourceEdit.channelsLoading || isGroupingLoading;
    const fullRows = Math.floor(listViewportHeight / rowHeight);
    const listHeight = fullRows > 0 ? fullRows * rowHeight : listViewportHeight;
    const isSaveButtonDisabled = isInteractionDisabled || !sourceEdit.canSave;
    const listExtraData = useMemo(
      () => ({
        hidden: sourceEdit.hiddenGroupKeys,
        statuses: sourceEdit.channelStatus,
        disabled: isInteractionDisabled,
        shouldRequestFocus,
        focusedKey,
      }),
      [
        sourceEdit.hiddenGroupKeys,
        sourceEdit.channelStatus,
        isInteractionDisabled,
        shouldRequestFocus,
        focusedKey,
      ],
    );

    const handleOptionsToggleEnabled = () => {
      void handleToggleSourceEnabled();
    };
    const handleOptionsRemove = () => {
      void handleRemoveSource();
    };
    const handleCancelPrompt = useCallback(
      () => resolveConfirmation(false),
      [resolveConfirmation],
    );
    const handleAcceptPrompt = useCallback(
      () => resolveConfirmation(true),
      [resolveConfirmation],
    );

    const searchControls = (
      <>
        <TvSourceField
          ref={searchFieldRef}
          label="搜索频道"
          value={sourceEdit.query}
          onChange={sourceEdit.setQuery}
          disabled={isInteractionDisabled}
          onFocus={trackFocusTarget("search")}
          preferred={shouldRequestFocus && focusedKey === "search"}
          compact
        />
        {sourceEdit.query ? (
          <TvButton
            title="清空"
            style={[clearSearchButtonStyle, compact && styles.denseButton]}
            disabled={isInteractionDisabled}
            onPress={handleClearSearch}
          />
        ) : null}
      </>
    );

    return (
      <View style={[styles.root, compact && styles.denseRoot]}>
        <View
          style={[styles.root, compact && styles.denseRoot]}
          pointerEvents={confirmPrompt ? "none" : "auto"}
          importantForAccessibility={
            confirmPrompt ? "no-hide-descendants" : "auto"
          }
        >
          <View style={styles.pageHead}>
            <View style={styles.grow}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.pageTitle,
                  {
                    fontSize: (compact ? 22 : 26) * textScale,
                    lineHeight: (compact ? 27 : 32) * textScale,
                  },
                ]}
              >
                {isOptionsView ? "来源选项" : "频道管理"}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.secondary, captionTextStyle]}
                accessibilityLabel={source.name}
              >
                {source.name}
              </Text>
            </View>
          </View>
          {bannerErrorMessage ? (
            <TvNotice error>{bannerErrorMessage}</TvNotice>
          ) : null}
          {showProgressBanner ? (
            <View
              style={styles.progress}
              focusable={isProgressFocusable}
              hasTVPreferredFocus={isProgressFocusable && !confirmPrompt}
            >
              <ActivityIndicator size="small" color={tvColors.accent} />
              <Text style={[styles.secondary, captionTextStyle]}>
                {progressBannerLabel}
              </Text>
            </View>
          ) : null}
          {isOptionsView ? (
            <TvSourceOptionsPanel
              sourceKind={source.kind}
              sourceEnabled={source.enabled}
              name={sourceEdit.name}
              url={sourceEdit.url}
              fileName={sourceEdit.fileName}
              nameFieldRef={nameFieldRef}
              addressFieldRef={addressFieldRef}
              disabled={isInteractionDisabled}
              canSave={sourceEdit.canSave}
              captionTextStyle={captionTextStyle}
              shouldRequestFocus={shouldRequestFocus}
              focusedKey={focusedKey}
              onTrackFocus={trackFocusTarget}
              onChangeName={sourceEdit.setName}
              onChangeUrl={sourceEdit.setUrl}
              detectAction={
                <TvButton
                  title={detectButtonTitle}
                  compactAction
                  style={styles.updateOptionAction}
                  disabled={isDetectButtonDisabled}
                  preferred={shouldRequestFocus && focusedKey === "detect"}
                  onFocus={trackFocusTarget("detect")}
                  onPress={handleDetectPress}
                />
              }
              onToggleEnabled={handleOptionsToggleEnabled}
              onRemove={handleOptionsRemove}
              onBackToChannels={handleCloseOptions}
              onSave={sourceEdit.save}
            />
          ) : (
            <>
              <View style={styles.toolbar}>
                {searchControls}
                <TvButton
                  title="来源选项"
                  style={compact ? styles.denseButton : styles.quietButton}
                  disabled={isInteractionDisabled}
                  preferred={shouldRequestFocus && focusedKey === "options"}
                  onFocus={trackFocusTarget("options")}
                  onPress={handleOpenOptions}
                />
              </View>
              <TvCategoryFilterBar
                categories={allCategories}
                selectedCategories={activeSelectedCategories}
                choiceStates={choiceStates}
                disabled={isInteractionDisabled}
                shouldRequestFocus={shouldRequestFocus}
                focusedKey={focusedKey}
                onTrackFocus={trackFocusTarget}
                onClearAll={handleClearCategoryFilters}
                onToggleCategoryFilter={handleToggleCategoryFilter}
                onToggleCategoryVisibility={handleToggleCategoryVisibility}
              />
              {showEmptySelectionWarning ? (
                <Text style={[styles.secondary, captionTextStyle]}>
                  未勾选频道，保存后此来源不会显示频道。
                </Text>
              ) : null}
              <View style={styles.viewport} onLayout={handleViewportLayout}>
                {isListLoading ? (
                  <View style={styles.message}>
                    <ActivityIndicator color={tvColors.accent} />
                  </View>
                ) : sourceEdit.channelsError ? (
                  <View style={styles.message}>
                    <TvNotice error>{sourceEdit.channelsError}</TvNotice>
                    {sourceEdit.channelsRetryable ? (
                      <TvButton
                        title="重试"
                        onPress={sourceEdit.reloadChannels}
                      />
                    ) : null}
                  </View>
                ) : !filteredChoices.length ? (
                  <View
                    style={styles.message}
                    focusable
                    accessibilityLabel="没有匹配的频道"
                  >
                    <Text style={[styles.secondary, captionTextStyle]}>
                      没有匹配的频道
                    </Text>
                  </View>
                ) : listViewportHeight > 0 ? (
                  <FlatList
                    key={listResetKey}
                    style={{ height: listHeight }}
                    showsVerticalScrollIndicator={false}
                    data={filteredChoices}
                    contentOffset={TOP_OFFSET}
                    keyExtractor={extractTvChoiceKey}
                    extraData={listExtraData}
                    getItemLayout={getChannelItemLayout}
                    initialNumToRender={12}
                    maxToRenderPerBatch={12}
                    windowSize={7}
                    removeClippedSubviews={false}
                    renderItem={renderChannelItem}
                  />
                ) : null}
              </View>
              <View style={styles.footerBar}>
                <Text
                  numberOfLines={1}
                  style={[styles.grow, styles.secondary, captionTextStyle]}
                >
                  {selectionSummaryText}
                </Text>
                <TvButton
                  title="返回"
                  compactAction
                  style={compact && styles.denseButton}
                  onPress={() => {
                    handleBack();
                  }}
                />
                <TvButton
                  style={[styles.saveAction, compact && styles.denseButton]}
                  title="保存"
                  compactAction
                  disabled={isSaveButtonDisabled}
                  preferred={shouldRequestFocus && focusedKey === "save"}
                  onFocus={trackFocusTarget("save")}
                  onPress={sourceEdit.save}
                />
              </View>
            </>
          )}
        </View>
        {confirmPrompt ? (
          <TvConfirmDialog
            prompt={confirmPrompt}
            onCancel={handleCancelPrompt}
            onAccept={handleAcceptPrompt}
          />
        ) : null}
      </View>
    );
  },
);

type TvChoiceStateMap = ReadonlyMap<
  string,
  ReturnType<typeof tvSourceChoiceState>
>;

const TvCategoryFilterBar = memo(function TvCategoryFilterBar({
  categories,
  selectedCategories,
  choiceStates,
  disabled,
  shouldRequestFocus,
  focusedKey,
  onTrackFocus,
  onClearAll,
  onToggleCategoryFilter,
  onToggleCategoryVisibility,
}: {
  categories: readonly SourceChannelCategory<TvSourceChoice>[];
  selectedCategories: ReadonlySet<string>;
  choiceStates: TvChoiceStateMap;
  disabled: boolean;
  shouldRequestFocus: boolean;
  focusedKey: string;
  onTrackFocus: (target: string) => () => void;
  onClearAll: () => void;
  onToggleCategoryFilter: (categoryName: string) => void;
  onToggleCategoryVisibility: (
    category: SourceChannelCategory<TvSourceChoice>,
    visible: boolean,
  ) => void;
}) {
  if (categories.length <= 1) return null;
  const isAllSelected = selectedCategories.size === 0;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.categoryFilterBar}
      contentContainerStyle={styles.categoryFilterContent}
    >
      <TvButton
        title="全部"
        active={isAllSelected}
        disabled={disabled}
        onFocus={onTrackFocus("cat-filter:all")}
        preferred={shouldRequestFocus && focusedKey === "cat-filter:all"}
        onPress={onClearAll}
      />
      {categories.map((category) => (
        <TvCategoryFilterChip
          key={category.name}
          category={category}
          selectionState={categorySelectionState(
            category.channels,
            (choice) => choiceStates.get(choice.groupKey)!.checked,
          )}
          active={selectedCategories.has(category.name)}
          disabled={disabled}
          shouldRequestFocus={shouldRequestFocus}
          focusedKey={focusedKey}
          onTrackFocus={onTrackFocus}
          onToggleFilter={onToggleCategoryFilter}
          onToggleVisibility={onToggleCategoryVisibility}
        />
      ))}
    </ScrollView>
  );
});

const TvCategoryFilterChip = memo(function TvCategoryFilterChip({
  category,
  selectionState,
  active,
  disabled,
  shouldRequestFocus,
  focusedKey,
  onTrackFocus,
  onToggleFilter,
  onToggleVisibility,
}: {
  category: SourceChannelCategory<TvSourceChoice>;
  selectionState: SourceCategorySelectionState;
  active: boolean;
  disabled: boolean;
  shouldRequestFocus: boolean;
  focusedKey: string;
  onTrackFocus: (target: string) => () => void;
  onToggleFilter: (categoryName: string) => void;
  onToggleVisibility: (
    category: SourceChannelCategory<TvSourceChoice>,
    visible: boolean,
  ) => void;
}) {
  const focusKey = `cat-filter:${category.name}`;
  const checkboxSymbol = getCheckboxSymbol(selectionState.checked);
  const chipTitle = `${checkboxSymbol} ${groupLabel(category.name)}`;
  const handlePress = useCallback(() => {
    onToggleFilter(category.name);
  }, [onToggleFilter, category.name]);
  const handleLongPress = useCallback(() => {
    onToggleVisibility(category, selectionState.checked !== true);
  }, [onToggleVisibility, category, selectionState.checked]);

  return (
    <TvButton
      title={chipTitle}
      active={active}
      disabled={disabled}
      onFocus={onTrackFocus(focusKey)}
      preferred={shouldRequestFocus && focusedKey === focusKey}
      onPress={handlePress}
      onLongPress={handleLongPress}
    />
  );
});

const TvChannelRow = memo(function TvChannelRow({
  choice,
  checked,
  status,
  disabled,
  rowHeight,
  textScale,
  captionTextStyle,
  preferredFocus,
  onFocusChannel,
  onBlurChannel,
  onToggleChannel,
}: {
  choice: TvSourceChoice;
  checked: boolean | "mixed";
  status: SourceDraftStatus;
  disabled: boolean;
  rowHeight: number;
  textScale: number;
  captionTextStyle: TextStyle;
  preferredFocus: boolean;
  onFocusChannel: (groupKey: string) => void;
  onBlurChannel: (groupKey: string) => void;
  onToggleChannel: (rawKeys: string[], visible: boolean) => void;
}) {
  const statusLabel = getTvStatusLabel(status);
  const checkboxSymbol = getCheckboxSymbol(checked);
  const isPartiallySelected = checked === "mixed";
  const accessibilityLabel = `${choice.name}${statusLabel ? `，${statusLabel}` : ""}${isPartiallySelected ? "，部分选中" : ""}`;
  const nameFontStyle = useMemo(
    () => ({ fontSize: 17 * textScale }),
    [textScale],
  );
  const statusColorStyle =
    status === "available" ? styles.statusAvailable : styles.statusUnavailable;

  const handleFocus = useCallback(() => {
    onFocusChannel(choice.groupKey);
  }, [onFocusChannel, choice.groupKey]);

  const handleBlur = useCallback(() => {
    onBlurChannel(choice.groupKey);
  }, [onBlurChannel, choice.groupKey]);

  const handlePress = useCallback(() => {
    onToggleChannel(choice.rawKeys, checked !== true);
  }, [onToggleChannel, choice.rawKeys, checked]);

  const getRowStyle = useCallback(
    ({ focused }: { focused: boolean }) => [
      styles.channel,
      { height: rowHeight },
      focused && styles.focused,
    ],
    [rowHeight],
  );

  return (
    <Pressable
      focusable={!disabled}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={accessibilityLabel}
      hasTVPreferredFocus={preferredFocus}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onPress={handlePress}
      style={getRowStyle}
    >
      {({ focused }) => (
        <View
          style={styles.channelContent}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={[styles.check, focused && styles.focusedText]}>
            {checkboxSymbol}
          </Text>
          <View style={styles.grow}>
            <TvMarqueeText
              text={choice.name}
              focused={focused}
              style={[
                styles.name,
                nameFontStyle,
                focused && styles.focusedText,
              ]}
            />
            {isPartiallySelected ? (
              <Text
                style={[
                  styles.secondary,
                  captionTextStyle,
                  focused && styles.focusedSecondary,
                ]}
              >
                部分选中
              </Text>
            ) : null}
          </View>
          {statusLabel ? (
            <Text
              style={[
                captionTextStyle,
                styles.status,
                statusColorStyle,
                focused && styles.focusedText,
              ]}
            >
              {statusLabel}
            </Text>
          ) : null}
        </View>
      )}
    </Pressable>
  );
});

function TvSourceOptionsPanel({
  sourceKind,
  sourceEnabled,
  name,
  url,
  fileName,
  nameFieldRef,
  addressFieldRef,
  disabled,
  canSave,
  captionTextStyle,
  shouldRequestFocus,
  focusedKey,
  onTrackFocus,
  onChangeName,
  onChangeUrl,
  detectAction,
  onToggleEnabled,
  onRemove,
  onBackToChannels,
  onSave,
}: {
  sourceKind: Source["kind"];
  sourceEnabled: boolean;
  name: string;
  url: string;
  fileName: string;
  nameFieldRef: React.RefObject<FieldHandle | null>;
  addressFieldRef: React.RefObject<FieldHandle | null>;
  disabled: boolean;
  canSave: boolean;
  captionTextStyle: TextStyle;
  shouldRequestFocus: boolean;
  focusedKey: string;
  onTrackFocus: (target: string) => () => void;
  onChangeName: (value: string) => void;
  onChangeUrl: (value: string) => void;
  detectAction: React.ReactNode;
  onToggleEnabled: () => void;
  onRemove: () => void;
  onBackToChannels: () => void;
  onSave: () => void;
}) {
  const toggleEnabledTitle = sourceEnabled ? "停用播放源" : "启用播放源";
  const isSaveDisabled = disabled || !canSave;

  return (
    <View style={styles.root} testID="tv-source-options">
      <ScrollView
        style={styles.optionScroll}
        contentContainerStyle={styles.optionContent}
      >
        <TvSourceField
          ref={nameFieldRef}
          label="名称"
          value={name}
          onChange={onChangeName}
          disabled={disabled}
          preferred={shouldRequestFocus && focusedKey === "name"}
          onFocus={onTrackFocus("name")}
        />
        {sourceKind === "url" ? (
          <TvSourceField
            ref={addressFieldRef}
            label="节目单地址"
            value={url}
            onChange={onChangeUrl}
            url
            disabled={disabled}
            preferred={shouldRequestFocus && focusedKey === "url"}
            onFocus={onTrackFocus("url")}
          />
        ) : (
          <Text style={[styles.secondary, captionTextStyle]}>{fileName}</Text>
        )}
        <View style={styles.optionsActionGroup}>
          {detectAction}
          <TvButton
            compactAction
            style={styles.secondaryAction}
            title={toggleEnabledTitle}
            danger={sourceEnabled ? "subtle" : false}
            disabled={disabled}
            preferred={shouldRequestFocus && focusedKey === "source-enabled"}
            onFocus={onTrackFocus("source-enabled")}
            onPress={onToggleEnabled}
          />
          <TvButton
            compactAction
            danger="strong"
            title="移除播放源"
            disabled={disabled}
            preferred={shouldRequestFocus && focusedKey === "source-remove"}
            onFocus={onTrackFocus("source-remove")}
            onPress={onRemove}
          />
        </View>
      </ScrollView>
      <View style={[styles.footerBar, styles.optionsFooter]}>
        <TvButton
          compactAction
          title="返回频道管理"
          disabled={disabled}
          onPress={onBackToChannels}
        />
        <TvButton
          compactAction
          style={styles.primaryAction}
          title="保存"
          disabled={isSaveDisabled}
          onPress={onSave}
        />
      </View>
    </View>
  );
}

function TvConfirmDialog({
  prompt,
  onCancel,
  onAccept,
}: {
  prompt: ConfirmPrompt;
  onCancel: () => void;
  onAccept: () => void;
}) {
  const cancelTitle = prompt.acceptLabel === "放弃修改" ? "继续编辑" : "保留";
  return (
    <TvDialog
      inset
      title={prompt.title}
      actions={
        <>
          <TvButton
            title={cancelTitle}
            style={styles.dialogAction}
            compactAction
            titleLines={2}
            preferred
            onPress={onCancel}
          />
          <TvButton
            title={prompt.acceptLabel}
            danger
            style={styles.dialogAction}
            compactAction
            titleLines={2}
            onPress={onAccept}
          />
        </>
      }
    >
      <TvNotice>{prompt.message}</TvNotice>
    </TvDialog>
  );
}

interface FieldHandle {
  back(): boolean;
}
const TvSourceField = forwardRef<
  FieldHandle,
  {
    label: string;
    value: string;
    onChange(value: string): void;
    disabled?: boolean;
    url?: boolean;
    compact?: boolean;
    preferred?: boolean;
    onFocus(): void;
  }
>(function TvSourceField(
  { label, value, onChange, disabled, url, compact, preferred, onFocus },
  ref,
) {
  const scale = useContext(TvTextScaleContext);
  const { compact: compactFrame } = useContext(TvLayoutContext);
  const [editing, setEditing] = useState(false);
  const [session, setSession] = useState(0);
  const [preferButton, setPreferButton] = useState(false);
  const sequence = useRef(0);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const blurFrame = useRef<number | undefined>(undefined);
  const finish = (dismiss: boolean) => {
    ++sequence.current;
    if (blurFrame.current !== undefined)
      cancelAnimationFrame(blurFrame.current);
    if (dismiss) {
      Keyboard.dismiss();
      input.current?.blur();
    }
    setEditing(false);
    setPreferButton(dismiss);
  };
  useImperativeHandle(ref, () => ({
    back: () => {
      if (!editing) return false;
      const keyboardVisible = Keyboard.isVisible();
      finish(true);
      // Android IMEs may consume the first Back while keeping the field focused.
      return keyboardVisible;
    },
  }));
  useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => {
      if (sequence.current === session) input.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [editing, session]);
  useEffect(
    () => () => {
      ++sequence.current;
      if (blurFrame.current !== undefined)
        cancelAnimationFrame(blurFrame.current);
    },
    [],
  );
  return (
    <View style={compact ? styles.grow : styles.field}>
      {!compact ? (
        <Text style={[styles.secondary, { fontSize: 12 * scale }]}>
          {label}
        </Text>
      ) : null}
      {editing ? (
        <TextInput
          ref={input}
          value={value}
          onChangeText={onChange}
          accessibilityLabel={label}
          placeholder={label}
          placeholderTextColor={tvColors.secondary}
          editable={!disabled}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={url ? "url" : "default"}
          maxLength={url ? 8192 : compact ? 120 : 60}
          returnKeyType="done"
          style={[styles.input, { fontSize: 14 * scale }]}
          onSubmitEditing={() => finish(true)}
          onBlur={() => {
            if (sequence.current !== session) return;
            blurFrame.current = requestAnimationFrame(() => {
              if (sequence.current === session && !input.current?.isFocused())
                finish(false);
            });
          }}
        />
      ) : (
        <TvButton
          title={value || label}
          marquee
          style={[styles.inputButton, compactFrame && styles.denseButton]}
          disabled={disabled}
          preferred={preferred || preferButton}
          onFocus={() => {
            setPreferButton(false);
            onFocus();
          }}
          onPress={() => {
            setSession(++sequence.current);
            setEditing(true);
          }}
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, minWidth: 0, minHeight: 0, gap: 5 },
  denseRoot: { gap: 4 },
  pageHead: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 0,
    marginBottom: 4,
  },
  pageTitle: { color: tvColors.text, fontWeight: "700" },
  footerBar: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 0,
    gap: 8,
    borderTopWidth: 1,
    borderColor: tvColors.subtleBorder,
    paddingTop: 5,
  },
  quietButton: { paddingHorizontal: 12 },
  saveAction: { paddingHorizontal: 16, backgroundColor: tvColors.panel },
  toolbar: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    flexShrink: 0,
  },
  denseButton: { paddingHorizontal: 8, paddingVertical: 4, minHeight: 36 },
  secondaryAction: {
    borderColor: tvColors.subtleBorder,
    backgroundColor: tvColors.panel,
  },
  updateOptionAction: { borderColor: "#36536b", backgroundColor: "#1a3044" },
  primaryAction: {
    borderColor: tvColors.border,
    backgroundColor: tvColors.selected,
  },
  dialogAction: { backgroundColor: tvColors.sidebar },
  optionScroll: { flex: 1, minHeight: 0 },
  optionsActionGroup: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  optionsFooter: { justifyContent: "flex-end", flexWrap: "wrap" },
  categoryFilterBar: { flexGrow: 0 },
  categoryFilterContent: { flexDirection: "row", gap: 3, alignItems: "center" },
  grow: { flex: 1, minWidth: 0 },
  viewport: { flex: 1, minHeight: 0 },
  message: { flex: 1, justifyContent: "center", alignItems: "center", gap: 8 },
  progress: { flexDirection: "row", alignItems: "center", gap: 7 },
  secondary: { color: tvColors.secondary },
  channel: {
    justifyContent: "center",
    paddingHorizontal: 11,
    borderRadius: 10,
  },
  channelContent: { flexDirection: "row", alignItems: "center", gap: 8 },
  check: {
    fontSize: 18,
    width: 24,
    textAlign: "center",
    color: tvColors.secondary,
  },
  name: { color: tvColors.text, fontWeight: "500", flexShrink: 1 },
  status: { fontWeight: "600" },
  statusAvailable: { color: tvColors.accent },
  statusUnavailable: { color: tvColors.warning },
  focused: { backgroundColor: tvColors.focus, borderColor: tvColors.focus },
  focusedText: { color: tvColors.ink, fontWeight: "600" },
  focusedSecondary: { color: tvColors.focusSecondary },
  optionContent: { gap: 10, paddingBottom: 10, width: "100%", maxWidth: 580 },
  field: { gap: 4 },
  inputButton: {
    borderWidth: 1,
    borderColor: tvColors.border,
    minHeight: 34,
  },
  input: {
    minHeight: 34,
    borderRadius: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: tvColors.accent,
    color: tvColors.text,
  },
});
