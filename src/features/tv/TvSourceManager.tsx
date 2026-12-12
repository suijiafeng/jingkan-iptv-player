import { zhHans } from "../../i18n/zhHans";
import { createTvStyles, useTvTheme } from "./tvTheme";
import {
  Children,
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
  findNodeHandle,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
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
  cancelLabel: string;
  danger: boolean | "strong";
  resolve(accepted: boolean): void;
}

const TOP_OFFSET = { x: 0, y: 0 };
const EMPTY_PROJECTED_ROWS: Channel[] = [];
const UPDATE_AND_CHECK = "更新节目单并检测";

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
    {
      repository,
      source,
      currentSourceId,
      onClose,
      onChanged,
      onModalChange,
    },
    ref,
  ) {
    const { tvColors } = useTvTheme();
    const styles = useStyles();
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
    const [saveFocusTag, setSaveFocusTag] = useState<number>();
    const [sourceTaskFocusTag, setSourceTaskFocusTag] = useState<number>();
    const focusBeforePromptRef = useRef("search");
    const previousPhaseRef = useRef<SourceEdit["phase"]>(null);
    const initialFocusPlacedRef = useRef(false);

    const searchFieldRef = useRef<FieldHandle>(null);
    const nameFieldRef = useRef<FieldHandle>(null);
    const addressFieldRef = useRef<FieldHandle>(null);

    const askConfirmation = (
      title: string,
      message: string,
      acceptLabel: string,
      {
        restoreFocusKey = focusedKey,
        cancelLabel = acceptLabel === "放弃修改" ? "继续编辑" : "保留",
        danger = true,
      }: {
        restoreFocusKey?: string;
        cancelLabel?: string;
        danger?: ConfirmPrompt["danger"];
      } = {},
    ) =>
      new Promise<boolean>((resolve) => {
        if (confirmPromptRef.current || !mountedRef.current) {
          resolve(false);
          return;
        }
        focusBeforePromptRef.current = restoreFocusKey;
        const nextPrompt = {
          title,
          message,
          acceptLabel,
          cancelLabel,
          danger,
          resolve,
        };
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
        confirmSaveWhileChecking: (title, message, acceptLabel, cancelLabel) =>
          askConfirmation(zhHans[title], zhHans[message], zhHans[acceptLabel], {
            restoreFocusKey: "save",
            cancelLabel: zhHans[cancelLabel],
            danger: false,
          }),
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
    const setSaveButton = useCallback(
      (button: ComponentRef<typeof View> | null) => {
        setSaveFocusTag(findNodeHandle(button) ?? undefined);
      },
      [],
    );
    const setSourceTaskButton = useCallback(
      (button: ComponentRef<typeof View> | null) => {
        setSourceTaskFocusTag(findNodeHandle(button) ?? undefined);
      },
      [],
    );

    useEffect(() => {
      if (sourceEdit.phase) previousPhaseRef.current = sourceEdit.phase;
      if (
        isGroupingLoading ||
        sourceEdit.channelsLoading ||
        sourceEdit.channelsError ||
        confirmPrompt ||
        sourceEdit.busy
      )
        return;
      const finishedTask = previousPhaseRef.current !== null;
      previousPhaseRef.current = null;
      if (!initialFocusPlacedRef.current || finishedTask) {
        initialFocusPlacedRef.current = true;
        const frame = requestAnimationFrame(() => {
          if (!mountedRef.current) return;
          focusTarget(isOptionsView ? "availability" : "search");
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
      sourceEdit.busy,
      focusTarget,
    ]);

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
      const approved = isPlayingCurrentSource
        ? await askConfirmation(
            "停用正在播放的来源？",
            sourceEdit.dirty
              ? "当前播放可能停止，未保存的修改也会丢弃。"
              : "当前频道若没有其他可用线路，将停止播放。",
            "停用播放源",
            { restoreFocusKey: "source-enabled" },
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
      const approved = await askConfirmation(
        "移除播放源？",
        `移除“${source.name}”及其频道，尚未保存的修改也会丢弃。`,
        "移除播放源",
        { restoreFocusKey: "source-remove", danger: "strong" },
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
    const handleAvailabilityPress = () => {
      // The OK release that opened this page must not also start a network task.
      if (Date.now() - enteredAtRef.current < 250) return;
      closeActiveKeyboard();
      sourceEdit.detect(() => {
        setIsOptionsView(false);
        focusTarget("source-task");
      });
    };
    const handleSourceTaskPress = () => {
      if (Date.now() - enteredAtRef.current < 250) return;
      closeActiveKeyboard();
      focusTarget("source-task");
      if (sourceEdit.phase) sourceEdit.stopTask();
      else sourceEdit.refreshAndDetect();
    };
    const handleViewportLayout = useCallback(
      ({ nativeEvent }: LayoutChangeEvent) => {
        setListViewportHeight(Math.max(0, nativeEvent.layout.height));
      },
      [],
    );
    const handleChannelFocus = useCallback((groupKey: string) => {
      setFocusedKey(groupKey);
      setShouldRequestFocus(false);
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
          nextFocusRight={channelRightFocusTag}
          onFocusChannel={handleChannelFocus}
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
    const showProgressBanner = sourceEdit.busy || isSavingSourceAction;
    const progressBannerLabel = isSavingSourceAction
      ? "正在保存…"
      : sourceEdit.statusMessage;
    const pendingSave = [
      sourceEdit.hasPendingPlaylist && "节目单",
      sourceEdit.hasPendingCheckResults && "检测结果",
    ]
      .filter(Boolean)
      .join("和");
    const statusMessage = sourceEdit.needsLinkUpdate
      ? `在频道管理底部按「${UPDATE_AND_CHECK}」读取新链接`
      : !sourceEdit.statusMessage && sourceEdit.canSave && pendingSave
        ? `${pendingSave}待保存`
        : sourceEdit.statusMessage;
    const isProgressFocusable = sourceEdit.committing || isSavingSourceAction;
    const canStopTask =
      !sourceEdit.committing &&
      (sourceEdit.phase === "refreshing" || sourceEdit.phase === "checking");
    const showSourceTask =
      !isOptionsView && (source.kind === "url" || sourceEdit.phase === "checking");
    const sourceTaskTitle = canStopTask
      ? sourceEdit.phase === "checking"
        ? "停止检测"
        : "取消更新"
      : UPDATE_AND_CHECK;
    const isSourceTaskDisabled =
      isSavingSourceAction ||
      Boolean(confirmPrompt) ||
      isGroupingLoading ||
      (!canStopTask && !sourceEdit.canRefresh);
    const showEmptySelectionWarning =
      choices.length > 0 && selectedChannelCount === 0;
    const isListLoading = sourceEdit.channelsLoading || isGroupingLoading;
    const fullRows = Math.floor(listViewportHeight / rowHeight);
    const listHeight = fullRows > 0 ? fullRows * rowHeight : listViewportHeight;
    const isSaveButtonDisabled =
      isSavingSourceAction ||
      Boolean(confirmPrompt) ||
      isGroupingLoading ||
      (isOptionsView && sourceEdit.busy) ||
      !sourceEdit.canSave;
    const updateFocusTag = isSourceTaskDisabled ? undefined : sourceTaskFocusTag;
    const channelRightFocusTag = isSaveButtonDisabled
      ? updateFocusTag
      : saveFocusTag;
    const showChannelFocusHint =
      !isOptionsView &&
      !isInteractionDisabled &&
      filteredChoices.length > 0 &&
      channelRightFocusTag !== undefined;
    const jumpTarget = isSaveButtonDisabled ? "更新" : "保存";
    const listExtraData = useMemo(
      () => ({
        hidden: sourceEdit.hiddenGroupKeys,
        statuses: sourceEdit.channelStatus,
        disabled: isInteractionDisabled,
        shouldRequestFocus,
        focusedKey,
        channelRightFocusTag,
      }),
      [
        sourceEdit.hiddenGroupKeys,
        sourceEdit.channelStatus,
        isInteractionDisabled,
        shouldRequestFocus,
        focusedKey,
        channelRightFocusTag,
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
          ) : statusMessage ? (
            <TvNotice>{statusMessage}</TvNotice>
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
              captionTextStyle={captionTextStyle}
              shouldRequestFocus={shouldRequestFocus}
              focusedKey={focusedKey}
              onTrackFocus={trackFocusTarget}
              onChangeName={sourceEdit.setName}
              onChangeUrl={sourceEdit.setUrl}
              canDetect={sourceEdit.canDetect}
              onDetect={handleAvailabilityPress}
              onToggleEnabled={handleOptionsToggleEnabled}
              onRemove={handleOptionsRemove}
            />
          ) : (
            <>
              <View style={styles.toolbar}>
                {searchControls}
                <TvButton
                  title="来源选项"
                  compactAction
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
                captionTextStyle={captionTextStyle}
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
                  <View style={[styles.message, styles.progress]}>
                    <ActivityIndicator
                      accessible={false}
                      color={tvColors.accent}
                      size="small"
                    />
                    <TvNotice>正在读取频道…</TvNotice>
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
            </>
          )}
          <TvSourceFooter
            jumpTarget={showChannelFocusHint ? jumpTarget : undefined}
            captionTextStyle={captionTextStyle}
          >
            <TvButton
              title="返回"
              compactAction
              style={styles.footerButton}
              disabled={isOptionsView && isInteractionDisabled}
              preferred={shouldRequestFocus && focusedKey === "back"}
              onFocus={trackFocusTarget("back")}
              onPress={isOptionsView ? handleCloseOptions : handleBack}
            />
            {showSourceTask && (
              <TvButton
                title={sourceTaskTitle}
                compactAction
                style={[styles.footerButton, styles.sourceTaskButton]}
                disabled={isSourceTaskDisabled}
                buttonRef={setSourceTaskButton}
                preferred={shouldRequestFocus && focusedKey === "source-task"}
                onFocus={trackFocusTarget("source-task")}
                onPress={handleSourceTaskPress}
              />
            )}
            <TvButton
              title="保存"
              compactAction
              primaryAction
              style={styles.footerButton}
              disabled={isSaveButtonDisabled}
              buttonRef={setSaveButton}
              preferred={shouldRequestFocus && focusedKey === "save"}
              onFocus={trackFocusTarget("save")}
              onPress={sourceEdit.save}
            />
          </TvSourceFooter>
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

const FOOTER_BUTTON_WIDTH = 132;
const FOOTER_ACTION_GAP = 10;

function TvSourceFooter({
  jumpTarget,
  captionTextStyle,
  children,
}: {
  jumpTarget?: string;
  captionTextStyle: TextStyle;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { compact } = useContext(TvLayoutContext);
  const scale = useContext(TvTextScaleContext);
  const actions = Children.toArray(children);
  const actionsWidth =
    actions.length * Math.round(FOOTER_BUTTON_WIDTH * scale) +
    (actions.length - 1) * FOOTER_ACTION_GAP;
  return (
    <View style={[styles.footerBar, { paddingBottom: compact ? 12 : 16 }]}>
      {jumpTarget && (
        <Text style={[styles.secondary, captionTextStyle]}>
          {`频道上按 →\n跳到${jumpTarget}`}
        </Text>
      )}
      <View style={[styles.footerActions, { width: actionsWidth }]}>
        {actions}
      </View>
    </View>
  );
}

type TvChoiceStateMap = ReadonlyMap<
  string,
  ReturnType<typeof tvSourceChoiceState>
>;

const TvCategoryFilterBar = memo(function TvCategoryFilterBar({
  categories,
  selectedCategories,
  choiceStates,
  captionTextStyle,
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
  captionTextStyle: TextStyle;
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
  const styles = useStyles();
  if (categories.length <= 1) return null;
  const isAllSelected = selectedCategories.size === 0;

  return (
    <View style={styles.categoryFilters}>
      <Text style={[styles.secondary, captionTextStyle, styles.categoryHint]}>
        短按 OK 筛选 · 长按 OK 勾选或取消整组
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.categoryFilterBar}
        contentContainerStyle={styles.categoryFilterContent}
      >
        <TvButton
          title="全部"
          accessibilityHint="清除分类筛选"
          active={isAllSelected}
          disabled={disabled}
          onFocus={onTrackFocus("cat-filter:all")}
          preferred={shouldRequestFocus && focusedKey === "cat-filter:all"}
          onPress={onClearAll}
          style={styles.categoryButton}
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
    </View>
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
  const styles = useStyles();
  const focusKey = `cat-filter:${category.name}`;
  const title = groupLabel(category.name);
  const checked = selectionState.checked;
  const checkedLabel =
    checked === "mixed"
      ? "组内频道部分勾选"
      : checked
        ? "组内频道已全选"
        : "组内频道未勾选";
  const handlePress = useCallback(() => {
    onToggleFilter(category.name);
  }, [onToggleFilter, category.name]);
  const handleLongPress = useCallback(() => {
    onToggleVisibility(category, checked !== true);
  }, [onToggleVisibility, category, checked]);

  return (
    <TvButton
      title={title}
      detail={getCheckboxSymbol(checked)}
      detailStyle={styles.categoryCheck}
      accessibilityLabel={`${title}，${checkedLabel}`}
      accessibilityHint="短按确定筛选，长按确定勾选或取消整组"
      active={active}
      disabled={disabled}
      onFocus={onTrackFocus(focusKey)}
      preferred={shouldRequestFocus && focusedKey === focusKey}
      onPress={handlePress}
      onLongPress={handleLongPress}
      style={styles.categoryButton}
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
  nextFocusRight,
  onFocusChannel,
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
  nextFocusRight?: number;
  onFocusChannel: (groupKey: string) => void;
  onToggleChannel: (rawKeys: string[], visible: boolean) => void;
}) {
  const styles = useStyles();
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


  const handlePress = useCallback(() => {
    onToggleChannel(choice.rawKeys, checked !== true);
  }, [onToggleChannel, choice.rawKeys, checked]);

  const getRowStyle = useCallback(
    ({ focused }: { focused: boolean }) => [
      styles.channel,
      { height: rowHeight },
      focused && styles.focused,
    ],
    [rowHeight, styles.channel, styles.focused],
  );

  return (
    <Pressable
      focusable={!disabled}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={accessibilityLabel}
      hasTVPreferredFocus={preferredFocus}
      nextFocusRight={nextFocusRight}
      onFocus={handleFocus}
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
  captionTextStyle,
  shouldRequestFocus,
  focusedKey,
  onTrackFocus,
  onChangeName,
  onChangeUrl,
  canDetect,
  onDetect,
  onToggleEnabled,
  onRemove,
}: {
  sourceKind: Source["kind"];
  sourceEnabled: boolean;
  name: string;
  url: string;
  fileName: string;
  nameFieldRef: React.RefObject<FieldHandle | null>;
  addressFieldRef: React.RefObject<FieldHandle | null>;
  disabled: boolean;
  captionTextStyle: TextStyle;
  shouldRequestFocus: boolean;
  focusedKey: string;
  onTrackFocus: (target: string) => () => void;
  onChangeName: (value: string) => void;
  onChangeUrl: (value: string) => void;
  canDetect: boolean;
  onDetect: () => void;
  onToggleEnabled: () => void;
  onRemove: () => void;
}) {
  const styles = useStyles();
  const toggleEnabledTitle = sourceEnabled ? "停用播放源" : "启用播放源";
  const [detectFocusTag, setDetectFocusTag] = useState<number>();
  const setDetectButton = useCallback(
    (button: ComponentRef<typeof View> | null) => {
      setDetectFocusTag(findNodeHandle(button) ?? undefined);
    },
    [],
  );
  const detectDisabled = disabled || !canDetect;
  const nextFocusDown = detectDisabled ? undefined : detectFocusTag;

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
          nextFocusDown={sourceKind === "url" ? undefined : nextFocusDown}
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
            nextFocusDown={nextFocusDown}
            preferred={shouldRequestFocus && focusedKey === "url"}
            onFocus={onTrackFocus("url")}
          />
        ) : (
          <Text style={[styles.secondary, captionTextStyle]}>{fileName}</Text>
        )}
        <View style={styles.optionsActionGroup}>
          <TvButton
            title="检测现有线路"
            compactAction
            style={styles.optionsAction}
            buttonRef={setDetectButton}
            disabled={detectDisabled}
            preferred={shouldRequestFocus && focusedKey === "availability"}
            onFocus={onTrackFocus("availability")}
            onPress={onDetect}
          />
          <TvButton
            compactAction
            title={toggleEnabledTitle}
            style={styles.optionsAction}
            disabled={disabled}
            preferred={shouldRequestFocus && focusedKey === "source-enabled"}
            onFocus={onTrackFocus("source-enabled")}
            onPress={onToggleEnabled}
          />
          <TvButton
            compactAction
            title="移除播放源"
            style={styles.optionsAction}
            disabled={disabled}
            preferred={shouldRequestFocus && focusedKey === "source-remove"}
            onFocus={onTrackFocus("source-remove")}
            onPress={onRemove}
          />
        </View>
      </ScrollView>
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
  return (
    <TvDialog
      inset
      title={prompt.title}
      actions={
        <>
          <TvButton
            title={prompt.cancelLabel}
            compactAction
            titleLines={2}
            preferred
            onPress={onCancel}
          />
          <TvButton
            title={prompt.acceptLabel}
            danger={prompt.danger}
            primaryAction={!prompt.danger}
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
    nextFocusDown?: number;
    onFocus(): void;
  }
>(function TvSourceField(
  {
    label,
    value,
    onChange,
    disabled,
    url,
    compact,
    preferred,
    nextFocusDown,
    onFocus,
  },
  ref,
) {
  const { tvColors } = useTvTheme();
  const styles = useStyles();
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
          nextFocusDown={nextFocusDown}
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

const useStyles = createTvStyles(
  ({ tvColors, tvFocusSurface, tvFocusOutline }) => ({
    root: { flex: 1, minWidth: 0, minHeight: 0, gap: 5 },
    denseRoot: { gap: 4 },
    pageHead: {
      flexShrink: 0,
      marginBottom: 4,
    },
    pageTitle: { color: tvColors.text, fontWeight: "700" },
    footerBar: {
      flexDirection: "row",
      flexWrap: "wrap",
      flexShrink: 0,
      alignItems: "center",
      justifyContent: "flex-end",
      columnGap: 8,
      rowGap: 4,
      borderTopWidth: 1,
      borderColor: tvColors.subtleBorder,
      paddingTop: 10,
    },
    footerActions: {
      flexDirection: "row",
      alignSelf: "center",
      gap: FOOTER_ACTION_GAP,
      maxWidth: "100%",
    },
    footerButton: {
      flex: 1,
      minWidth: 0,
      alignSelf: "stretch",
      paddingHorizontal: 8,
    },
    sourceTaskButton: { flex: 1.4 },
    quietButton: { paddingHorizontal: 12 },
    toolbar: {
      flexDirection: "row",
      gap: 6,
      alignItems: "center",
      flexShrink: 0,
    },
    denseButton: { paddingHorizontal: 8, paddingVertical: 4, minHeight: 36 },
    optionScroll: { flex: 1, minHeight: 0 },
    optionsActionGroup: { flexDirection: "row", gap: 8 },
    optionsAction: {
      flex: 1,
      minWidth: 0,
      alignSelf: "stretch",
      paddingHorizontal: 8,
    },
    categoryFilters: { flexShrink: 0 },
    categoryHint: { paddingHorizontal: 8, marginTop: 2 },
    categoryFilterBar: { flexGrow: 0 },
    categoryFilterContent: {
      flexDirection: "row",
      gap: 3,
      alignItems: "center",
    },
    categoryButton: { minHeight: 38, paddingHorizontal: 10, paddingVertical: 4 },
    categoryCheck: { width: 16, flexShrink: 0, textAlign: "center" },
    grow: { flex: 1, minWidth: 0 },
    viewport: { flex: 1, minHeight: 0 },
    message: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      gap: 8,
    },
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
    focused: tvFocusSurface,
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
      ...tvFocusOutline,
      minHeight: 34,
      borderRadius: 7,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderWidth: 1,
      borderColor: tvColors.focusOutline,
      color: tvColors.text,
    },
  }),
);
