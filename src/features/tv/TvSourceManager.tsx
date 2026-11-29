import {
  forwardRef,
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
  TVFocusGuideView,
  useTVEventHandler,
  View,
} from "react-native";
import * as Network from "expo-network";
import type { Repository } from "../../data/repository";
import { ImportIOError } from "../../data/importIO";
import { groupLabel } from "../../domain/channelLabels";
import type { Channel, Source } from "../../domain/types";
import { useSourceEdit } from "../source/useSourceEdit";
import {
  filterBySourceCategories,
  filterSourceChannelChoices,
  groupSourceChannelChoices,
} from "../source/sourceChannelSelection";
import { isOffline } from "../player/playbackController";
import { getTvSourceRepository } from "./tvRepository";
import { tvSourceChoices, tvSourceChoiceState } from "./tvSourceChoices";
import { TvMarqueeText } from "./TvMarqueeText";
import { TvButton, TvNotice, TvTextScaleContext, tvColors } from "./TvUi";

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
type Prompt = {
  title: string;
  message: string;
  accept: string;
  resolve(value: boolean): void;
};
const TOP_OFFSET = { x: 0, y: 0 };

/** One shared draft, including while the source options page is open. */
export const TvSourceManager = forwardRef<TvSourceManagerHandle, Props>(
  function TvSourceManager(
    { repository, source, currentSourceId, onClose, onChanged, onModalChange },
    ref,
  ) {
    const scale = useContext(TvTextScaleContext);
    const repo = useMemo(() => getTvSourceRepository(repository), [repository]);
    const mounted = useRef(true);
    const enteredAt = useRef(Date.now());
    const remoteRef = useRef(true);
    const [options, setOptions] = useState(false);
    const [prompt, setPrompt] = useState<Prompt | null>(null);
    const promptRef = useRef<Prompt | null>(null);
    const [mutating, setMutating] = useState(false);
    const [operationError, setOperationError] = useState("");
    const [projectedRows, setProjectedRows] = useState<Channel[]>([]);
    const [groupingLoading, setGroupingLoading] = useState(true);
    const [groupingError, setGroupingError] = useState("");
    const [selectedCategories, setSelectedCategories] = useState<
      ReadonlySet<string>
    >(() => new Set());
    const [height, setHeight] = useState(0);
    const [focus, setFocus] = useState("detect");
    const [requestFocus, setRequestFocus] = useState(true);
    const focusFrame = useRef<number | null>(null);
    const focusedChannel = useRef<string | null>(null);
    const focusBeforePrompt = useRef("detect");
    const previousPhase = useRef<"reading" | "checking" | null>(null);
    const initialFocusPlaced = useRef(false);
    const detectButton = useRef<
      ComponentRef<typeof View> & { requestTVFocus?: () => void }
    >(null);
    const search = useRef<FieldHandle>(null);
    const name = useRef<FieldHandle>(null);
    const address = useRef<FieldHandle>(null);
    const ask = (title: string, message: string, accept: string) =>
      new Promise<boolean>((resolve) => {
        if (promptRef.current || !mounted.current) {
          resolve(false);
          return;
        }
        focusBeforePrompt.current = focus;
        const next = { title, message, accept, resolve };
        promptRef.current = next;
        setPrompt(next);
      });
    const answer = (accepted: boolean) => {
      const pending = promptRef.current;
      promptRef.current = null;
      setPrompt(null);
      setFocus(focusBeforePrompt.current);
      setRequestFocus(true);
      pending?.resolve(accepted);
    };
    useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
        if (focusFrame.current !== null)
          cancelAnimationFrame(focusFrame.current);
        promptRef.current?.resolve(false);
        promptRef.current = null;
      };
    }, []);
    useEffect(() => {
      onModalChange(!!prompt);
      return () => onModalChange(false);
    }, [prompt, onModalChange]);
    useEffect(() => {
      let current = true;
      setGroupingLoading(true);
      setGroupingError("");
      void repository
        .listChannels({
          sourceId: source.id,
          includeVariants: true,
          includeInactive: true,
          includeHidden: true,
        })
        .then((rows) => {
          if (current) setProjectedRows(rows);
        })
        .catch(() => {
          if (!current) return;
          setProjectedRows([]);
          setGroupingError("线路分组未能读取，请重新进入此播放源。");
        })
        .finally(() => {
          if (current) setGroupingLoading(false);
        });
      return () => {
        current = false;
      };
    }, [repository, source.id, source.revision]);

    const edit = useSourceEdit({
      repo,
      source,
      close: onClose,
      changed: onChanged,
      deps: {
        mounted,
        remoteRef,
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
          if (mounted.current) setOperationError("来源已保存，请重新打开频道");
        },
        confirmDiscard: () =>
          ask(
            "放弃这次修改？",
            "尚未保存的修改和频道选择将被丢弃。",
            "放弃修改",
          ),
      },
    });
    const blocked = edit.busy || mutating || !!prompt || groupingLoading;
    const closeKeyboard = () =>
      search.current?.back() || name.current?.back() || address.current?.back();
    const focusOn = (target: string) => {
      setFocus(target);
      setRequestFocus(true);
    };
    const track = (target: string) => () => {
      setFocus(target);
      setRequestFocus(false);
    };
    useEffect(() => {
      const wasReading = previousPhase.current === "reading";
      previousPhase.current = edit.phase;
      if (
        groupingLoading ||
        edit.channelsLoading ||
        edit.channelsError ||
        options ||
        prompt ||
        edit.committing
      )
        return;
      if (
        !initialFocusPlaced.current ||
        (wasReading && edit.phase !== "reading")
      ) {
        initialFocusPlaced.current = true;
        setFocus("detect");
        setRequestFocus(true);
        const frame = requestAnimationFrame(() =>
          detectButton.current?.requestTVFocus?.(),
        );
        return () => cancelAnimationFrame(frame);
      }
    }, [
      groupingLoading,
      edit.channelsLoading,
      edit.channelsError,
      options,
      prompt,
      edit.phase,
      edit.committing,
    ]);
    useTVEventHandler((event) => {
      if (
        event.eventType !== "right" ||
        (event.eventKeyAction !== undefined &&
          Number(event.eventKeyAction) !== 1) ||
        options ||
        blocked ||
        !edit.canSave ||
        !focusedChannel.current
      )
        return;
      // Wait for Android's geometric focus move, then take the direct save path.
      if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
      focusFrame.current = requestAnimationFrame(() => {
        focusFrame.current = null;
        if (mounted.current) focusOn("save");
      });
    });
    const leave = async (action: () => void) => {
      if (mutating || promptRef.current) return;
      closeKeyboard();
      if (await edit.confirmLeave()) action();
    };
    const back = () => {
      if (promptRef.current) {
        answer(false);
        return true;
      }
      if (closeKeyboard()) return true;
      if (mutating || edit.committing) return true;
      if (options) {
        edit.stopDetection();
        setOptions(false);
        focusOn(edit.needsLinkPreview ? "detect" : "options");
        return true;
      }
      edit.cancel();
      return true;
    };
    useImperativeHandle(ref, () => ({
      back,
      leave: (action) => {
        void leave(action);
      },
    }));

    const changeEnabled = async () => {
      if (blocked) return;
      const playing = source.enabled && currentSourceId === source.id;
      if (playing) edit.stopDetection();
      const approved = playing
        ? await ask(
            "停用正在播放的来源？",
            edit.dirty
              ? "当前播放可能停止，未保存的修改也会丢弃。"
              : "当前频道若没有其他可用线路，将停止播放。",
            "停用播放源",
          )
        : await edit.confirmLeave();
      if (!approved || !mounted.current) return;
      setMutating(true);
      setOperationError("");
      try {
        await repo.setSourceEnabled(source.id, !source.enabled);
        if (!mounted.current) return;
        onChanged();
        onClose();
      } catch {
        if (mounted.current) setOperationError("启停状态未保存，请重试。");
      } finally {
        if (mounted.current) setMutating(false);
      }
    };
    const remove = async () => {
      if (blocked) return;
      edit.stopDetection();
      if (
        !(await ask(
          "移除播放源？",
          `移除“${source.name}”及其频道，尚未保存的修改也会丢弃。`,
          "移除播放源",
        )) ||
        !mounted.current
      )
        return;
      setMutating(true);
      setOperationError("");
      try {
        await repo.deleteSource(source.id);
        if (!mounted.current) return;
        onChanged();
        onClose();
      } catch {
        if (mounted.current) setOperationError("播放源未能移除，请重试。");
      } finally {
        if (mounted.current) setMutating(false);
      }
    };
    const rowHeight = Math.round(46 * scale);
    const small = { fontSize: 11 * scale, lineHeight: 16 * scale };
    const progress =
      edit.phase === "reading"
        ? "正在读取节目单…"
        : edit.phase === "checking"
          ? edit.progress
            ? `正在检测 ${edit.progress.done}/${edit.progress.total}`
            : "正在准备检测…"
          : edit.committing
            ? "正在保存…"
            : "";
    const choices = useMemo(
      () => tvSourceChoices(source.id, edit.channels, projectedRows),
      [source.id, edit.channels, projectedRows],
    );
    const allCategories = useMemo(
      () => groupSourceChannelChoices(choices),
      [choices],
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
    const listKey = `${edit.query}:${[...activeSelectedCategories].sort().join(",")}`;
    const choiceStates = useMemo(
      () =>
        new Map(
          choices.map((row) => [
            row.groupKey,
            tvSourceChoiceState(row, edit.hiddenGroupKeys, edit.channelStatus),
          ]),
        ),
      [choices, edit.hiddenGroupKeys, edit.channelStatus],
    );
    const filteredChoices = useMemo(
      () =>
        filterBySourceCategories(
          filterSourceChannelChoices(choices, edit.query),
          activeSelectedCategories,
        ),
      [choices, edit.query, activeSelectedCategories],
    );
    const toggleCategoryFilter = (categoryName: string) => {
      setSelectedCategories((previous) => {
        const next = new Set(previous);
        if (next.has(categoryName)) next.delete(categoryName);
        else next.add(categoryName);
        return next;
      });
    };
    const selectedCount = choices.filter(
      (row) => choiceStates.get(row.groupKey)!.selected > 0,
    ).length;
    const allFilteredVisible =
      filteredChoices.length > 0 &&
      filteredChoices.every(
        (row) => choiceStates.get(row.groupKey)!.checked === true,
      );
    const formError = !edit.name.trim() ? "请输入来源名称" : "";

    return (
      <View style={styles.root}>
        <View
          style={styles.root}
          pointerEvents={prompt ? "none" : "auto"}
          importantForAccessibility={prompt ? "no-hide-descendants" : "auto"}
        >
          {operationError || edit.error || formError || groupingError ? (
            <TvNotice error>
              {operationError || edit.error || formError || groupingError}
            </TvNotice>
          ) : null}
          {progress || mutating ? (
            <View
              style={styles.progress}
              focusable={edit.committing || mutating}
              hasTVPreferredFocus={(edit.committing || mutating) && !prompt}
            >
              <ActivityIndicator size="small" color={tvColors.accent} />
              <Text style={[styles.secondary, small]}>
                {mutating ? "正在保存…" : progress}
              </Text>
            </View>
          ) : null}
          {options ? (
            <ScrollView
              style={styles.root}
              contentContainerStyle={styles.optionContent}
            >
              <TvSourceField
                ref={name}
                label="名称"
                value={edit.name}
                onChange={edit.setName}
                disabled={blocked}
                preferred={requestFocus && focus === "name"}
                onFocus={track("name")}
              />
              {source.kind === "url" ? (
                <TvSourceField
                  ref={address}
                  label="节目单地址"
                  value={edit.url}
                  onChange={edit.setUrl}
                  url
                  disabled={blocked}
                  preferred={requestFocus && focus === "url"}
                  onFocus={track("url")}
                />
              ) : (
                <Text style={[styles.secondary, small]}>{edit.fileName}</Text>
              )}
              <TvButton
                title={source.enabled ? "停用播放源" : "启用播放源"}
                disabled={blocked}
                onPress={() => void changeEnabled()}
              />
              <TvButton
                title="移除播放源"
                disabled={blocked}
                onPress={() => void remove()}
              />
              <TvButton
                title="返回频道管理"
                disabled={blocked}
                onPress={() => {
                  setOptions(false);
                  focusOn(edit.needsLinkPreview ? "detect" : "options");
                }}
              />
              <TvButton
                title="保存"
                disabled={blocked || !edit.canSave}
                onPress={edit.save}
              />
            </ScrollView>
          ) : (
            <>
              <View style={styles.toolbar}>
                <TvButton
                  buttonRef={detectButton}
                  style={styles.grow}
                  title={
                    edit.phase
                      ? "停止检测"
                      : edit.needsLinkPreview
                        ? "读取新链接"
                        : source.kind === "url"
                          ? "更新并检测"
                          : "检测"
                  }
                  disabled={
                    mutating ||
                    !!prompt ||
                    groupingLoading ||
                    edit.channelsLoading ||
                    !!edit.channelsError ||
                    edit.committing ||
                    (!edit.phase && edit.busy)
                  }
                  preferred={requestFocus && focus === "detect"}
                  onFocus={track("detect")}
                  onPress={() => {
                    // The OK release that opened this page must not also start a network task.
                    if (Date.now() - enteredAt.current < 250) return;
                    focusOn("detect");
                    if (edit.phase) edit.stopDetection();
                    else edit.detect();
                  }}
                />
                <TvButton
                  title="来源选项"
                  style={{ minWidth: 100 * scale }}
                  disabled={blocked}
                  preferred={requestFocus && focus === "options"}
                  onFocus={track("options")}
                  onPress={() => {
                    setOptions(true);
                    focusOn("name");
                  }}
                />
              </View>
              <View style={styles.toolbar}>
                <TvSourceField
                  ref={search}
                  label="搜索频道"
                  value={edit.query}
                  onChange={edit.setQuery}
                  disabled={blocked}
                  onFocus={track("search")}
                  preferred={requestFocus && focus === "search"}
                  compact
                />
                {edit.query ? (
                  <TvButton
                    title="清空"
                    style={{ minWidth: 60 * scale }}
                    disabled={blocked}
                    onPress={() => {
                      edit.setQuery("");
                      focusOn("search");
                    }}
                  />
                ) : null}
              </View>
              {allCategories.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.categoryFilterBar}
                  contentContainerStyle={styles.categoryFilterContent}
                >
                  <TvButton
                    title="全部"
                    active={activeSelectedCategories.size === 0}
                    disabled={blocked}
                    onFocus={track("cat-filter:all")}
                    preferred={requestFocus && focus === "cat-filter:all"}
                    onPress={() => setSelectedCategories(new Set())}
                  />
                  {allCategories.map((category) => {
                    const key = `cat-filter:${category.name}`;
                    const active = activeSelectedCategories.has(category.name);
                    return (
                      <TvButton
                        key={key}
                        title={`${active ? "✓ " : ""}${groupLabel(category.name)} ${category.channels.length}`}
                        active={active}
                        disabled={blocked}
                        onFocus={track(key)}
                        preferred={requestFocus && focus === key}
                        onPress={() => toggleCategoryFilter(category.name)}
                      />
                    );
                  })}
                </ScrollView>
              ) : null}
              <Text
                style={[styles.secondary, small]}
              >{`本来源已选 ${selectedCount}/${choices.length}${
                edit.query || activeSelectedCategories.size > 0
                  ? ` · 当前 ${filteredChoices.length}`
                  : ""
              }`}</Text>
              {choices.length > 0 && selectedCount === 0 ? (
                <Text style={[styles.secondary, small]}>
                  未勾选频道，保存后此来源不会显示频道。
                </Text>
              ) : null}
              <View
                style={styles.viewport}
                onLayout={({ nativeEvent }) =>
                  setHeight(Math.max(0, nativeEvent.layout.height))
                }
              >
                {edit.channelsLoading || groupingLoading ? (
                  <View style={styles.message}>
                    <ActivityIndicator color={tvColors.accent} />
                  </View>
                ) : edit.channelsError ? (
                  <View style={styles.message}>
                    <TvNotice error>{edit.channelsError}</TvNotice>
                    {edit.channelsRetryable ? (
                      <TvButton title="重试" onPress={edit.reloadChannels} />
                    ) : null}
                  </View>
                ) : !filteredChoices.length ? (
                  <View
                    style={styles.message}
                    focusable
                    accessibilityLabel="没有匹配的频道"
                  >
                    <Text style={[styles.secondary, small]}>
                      没有匹配的频道
                    </Text>
                  </View>
                ) : height > 0 ? (
                  <FlatList
                    key={listKey}
                    style={{ height }}
                    data={filteredChoices}
                    contentOffset={TOP_OFFSET}
                    keyExtractor={(row) => row.groupKey}
                    extraData={{
                      hidden: edit.hiddenGroupKeys,
                      statuses: edit.channelStatus,
                      blocked,
                      requestFocus,
                      focus,
                    }}
                    getItemLayout={(_data, index) => ({
                      length: rowHeight,
                      offset: rowHeight * index,
                      index,
                    })}
                    initialNumToRender={12}
                    maxToRenderPerBatch={12}
                    windowSize={7}
                    removeClippedSubviews={false}
                    renderItem={({ item }) => {
                      const { checked, status } = choiceStates.get(
                        item.groupKey,
                      )!;
                      const statusLabel =
                        status === "available"
                          ? "可用"
                          : status === "unavailable"
                            ? "不可用"
                            : "";
                      return (
                        <Pressable
                          focusable={!blocked}
                          disabled={blocked}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked, disabled: blocked }}
                          accessibilityLabel={`${item.name}${statusLabel ? `，${statusLabel}` : ""}${checked === "mixed" ? "，部分选中" : ""}`}
                          hasTVPreferredFocus={
                            requestFocus && focus === item.groupKey
                          }
                          onFocus={() => {
                            focusedChannel.current = item.groupKey;
                            track(item.groupKey)();
                          }}
                          onBlur={() => {
                            if (focusedChannel.current === item.groupKey)
                              focusedChannel.current = null;
                          }}
                          onPress={() =>
                            edit.setChannelKeysVisible(
                              item.rawKeys,
                              checked !== true,
                            )
                          }
                          style={({ focused }) => [
                            styles.channel,
                            { height: rowHeight },
                            focused && styles.focused,
                          ]}
                        >
                          {({ focused }) => (
                            <View
                              style={styles.channelContent}
                              accessibilityElementsHidden
                              importantForAccessibility="no-hide-descendants"
                            >
                              <Text
                                style={[
                                  styles.check,
                                  focused && styles.focusedText,
                                ]}
                              >
                                {checked === "mixed"
                                  ? "▣"
                                  : checked
                                    ? "☑"
                                    : "☐"}
                              </Text>
                              <View style={styles.grow}>
                                <TvMarqueeText
                                  text={item.name}
                                  focused={focused}
                                  style={[
                                    styles.name,
                                    { fontSize: 15 * scale },
                                    focused && styles.focusedText,
                                  ]}
                                />
                                {checked === "mixed" ? (
                                  <Text
                                    style={[
                                      styles.secondary,
                                      small,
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
                                    small,
                                    styles.status,
                                    status === "available"
                                      ? styles.statusAvailable
                                      : styles.statusUnavailable,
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
                    }}
                  />
                ) : null}
              </View>
              <View style={styles.toolbar}>
                <TvButton
                  style={styles.grow}
                  title={
                    edit.query || activeSelectedCategories.size > 0
                      ? allFilteredVisible
                        ? "取消结果"
                        : "选中结果"
                      : allFilteredVisible
                        ? "全不选"
                        : "全选"
                  }
                  disabled={blocked || !filteredChoices.length}
                  onPress={() =>
                    edit.setChannelKeysVisible(
                      filteredChoices.flatMap((row) => row.rawKeys),
                      !allFilteredVisible,
                    )
                  }
                />
                <TvButton
                  style={styles.grow}
                  title="保存"
                  disabled={blocked || !edit.canSave}
                  preferred={requestFocus && focus === "save"}
                  onFocus={track("save")}
                  onPress={edit.save}
                />
              </View>
            </>
          )}
        </View>
        {prompt ? (
          <TVFocusGuideView
            autoFocus
            trapFocusUp
            trapFocusDown
            trapFocusLeft
            trapFocusRight
            style={styles.overlay}
            accessibilityViewIsModal
          >
            <View style={styles.dialog}>
              <Text style={[styles.name, { fontSize: 18 * scale }]}>
                {prompt.title}
              </Text>
              <TvNotice>{prompt.message}</TvNotice>
              <TvButton
                title={prompt.accept === "放弃修改" ? "继续编辑" : "保留"}
                preferred
                onPress={() => answer(false)}
              />
              <TvButton title={prompt.accept} onPress={() => answer(true)} />
            </View>
          </TVFocusGuideView>
        ) : null}
      </View>
    );
  },
);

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
          style={styles.inputButton}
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
  root: { flex: 1, minWidth: 0, gap: 5 },
  toolbar: { flexDirection: "row", gap: 3, alignItems: "center" },
  categoryFilterBar: { flexGrow: 0 },
  categoryFilterContent: { flexDirection: "row", gap: 3, alignItems: "center" },
  grow: { flex: 1, minWidth: 0 },
  viewport: { flex: 1, minHeight: 60 },
  message: { flex: 1, justifyContent: "center", alignItems: "center", gap: 8 },
  progress: { flexDirection: "row", alignItems: "center", gap: 7 },
  secondary: { color: tvColors.secondary },
  channel: { justifyContent: "center", paddingHorizontal: 10, borderRadius: 7 },
  channelContent: { flexDirection: "row", alignItems: "center", gap: 8 },
  check: { fontSize: 20, color: tvColors.text },
  name: { color: tvColors.text, fontWeight: "500", flexShrink: 1 },
  status: { fontWeight: "600" },
  statusAvailable: { color: tvColors.accent },
  statusUnavailable: { color: tvColors.warning },
  focused: { backgroundColor: tvColors.focus },
  focusedText: { color: tvColors.ink, fontWeight: "600" },
  focusedSecondary: { color: "#285153" },
  optionContent: { gap: 10, paddingBottom: 10 },
  field: { gap: 4 },
  inputButton: {
    borderWidth: 1,
    borderColor: "rgba(234,243,244,0.3)",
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
  overlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    padding: 8,
    backgroundColor: "rgba(6,14,19,0.96)",
  },
  dialog: { gap: 10 },
});
