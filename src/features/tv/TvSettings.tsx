import { SLEEP_TIMER_ENTRY_ENABLED } from "../player/sleepTimer";
import { SleepTimerPanel, useSleepStatus } from "../player/SleepTimerPanel";
import type { SleepTimer } from "../player/useSleepTimer";
import { createTvStyles, useTvTheme } from "./tvTheme";
import {
  forwardRef,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useMemo,
  useState,
  type ComponentRef,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TVFocusGuideView,
  View,
} from "react-native";
import {
  groupSourceSubscriptions,
  subscriptionUrlKey,
} from "../../domain/sourceSubscriptions";
import { sourceChoiceLabels } from "../source/sourceChoiceLabels";
import { downloadPlaylist, ImportIOError } from "../../data/importIO";
import { RepositoryError, type Repository } from "../../data/repository";
import { M3UParseError, parseM3U } from "../../domain/m3u";
import type { Source } from "../../domain/types";
import {
  normalizeRemoteUrl,
  safeHostname,
  UrlValidationError,
} from "../../domain/url";
import {
  TvButton,
  TvDialog,
  TvLayoutContext,
  TvNotice,
  TvPanelFooter,
  TvTextScaleContext,
} from "./TvUi";
import { TvSourceManager, type TvSourceManagerHandle } from "./TvSourceManager";
import type { TvPreferences } from "./tvPreferences";
import { useThemePreference } from "../settings/ThemeRuntime";
import { zhHans } from "../../i18n/zhHans";
import { themeLabels, themeOptions } from "../settings/themePreference";
import {
  UpdatePanel,
  type UpdatePanelBackMode,
  type UpdatePanelHandle,
} from "../update/UpdatePanel";
import {
  clearDiagnostics,
  exportDiagnostics,
  hasDiagnostics,
} from "../settings/diagnostics";
import {
  pressDiagnosticVersion,
  resetDiagnosticVersionPresses,
  useDiagnosticAccess,
} from "../settings/diagnosticAccess";

type Section = "sources" | "playback" | "display" | "about" | "diagnostics";
type Page = "list" | "channels" | "add";
type Confirmation = { kind: "discard" | "clearDiagnostics" };
type Task = {
  controller: AbortController;
  committing: boolean;
  sourceId?: string;
};
type TaskContext = {
  signal: AbortSignal;
  current: () => boolean;
  commit: () => boolean;
  refreshSource: (id: string) => void;
};

export interface TvSettingsHandle {
  back: () => boolean;
}

interface TvSettingsProps {
  sleepTimer: SleepTimer;
  repository: Repository;
  sources: Source[];
  initialPage?: "sources" | "add";
  currentSourceId?: string;
  preferences: TvPreferences;
  onPreferencesChange: (patch: Partial<TvPreferences>) => Promise<void>;
  onChanged: () => void;
  onClose: () => void;
  onImported?: (source: Source) => void;
}

const sections: { id: Section; label: string }[] = [
  { id: "sources", label: "播放源" },
  { id: "playback", label: "播放" },
  { id: "display", label: "显示" },
  { id: "diagnostics", label: "日志" },
  { id: "about", label: "关于" },
];

function errorMessage(cause: unknown): string {
  if (
    cause instanceof UrlValidationError &&
    cause.code === "relative_without_base"
  ) {
    return "请输入以 http:// 或 https:// 开头的完整地址。";
  }
  return cause instanceof ImportIOError ||
    cause instanceof M3UParseError ||
    cause instanceof UrlValidationError ||
    cause instanceof RepositoryError
    ? cause.message
    : "操作未完成，请稍后重试。";
}

/** This sheet never owns the channel chooser's idle timer. */
export const TvSettings = forwardRef<TvSettingsHandle, TvSettingsProps>(
  function TvSettings(
    {
      sleepTimer,
      repository,
      sources,
      initialPage = "sources",
      currentSourceId,
      preferences,
      onPreferencesChange,
      onChanged,
      onClose,
      onImported,
    },
    ref,
  ) {
    const { tvColors } = useTvTheme();
    const styles = useStyles();
    const scale = useContext(TvTextScaleContext);
    const { preference: themePreference, savePreference: saveTheme } =
      useThemePreference();
    const { compact } = useContext(TvLayoutContext);
    const [section, setSection] = useState<Section>("sources");
    // Only request focus when crossing columns. Reasserting it on each
    // preview can pull focus back to an older row during rapid key repeats.
    const [focusArea, setFocusArea] = useState<
      "toSidebar" | "sidebar" | "toContent" | "content"
    >(initialPage === "add" ? "content" : "toSidebar");
    const inSidebar = focusArea === "sidebar" || focusArea === "toSidebar";
    const [aboutEntered, setAboutEntered] = useState(false);
    const diagnosticsVisible = useDiagnosticAccess();
    useEffect(() => {
      if (section === "about") return resetDiagnosticVersionPresses;
    }, [section]);
    const [page, setPage] = useState<Page>(
      initialPage === "add" ? "add" : "list",
    );
    const addOpenedFromWelcome = useRef(initialPage === "add");
    const [sourceFocus, setSourceFocus] = useState<"add" | "source" | null>(
      null,
    );
    const [expandedSource, setExpandedSource] = useState<string | null>(null);
    const subscriptions = useMemo(
      () => groupSourceSubscriptions(sources),
      [sources],
    );
    const sourceLabels = useMemo(() => sourceChoiceLabels(sources), [sources]);
    const [sourceSnapshot, setSourceSnapshot] = useState<Source | null>(null);
    const [draftName, setDraftName] = useState("");
    const [draftUrl, setDraftUrl] = useState("");
    const [original, setOriginal] = useState({ name: "", url: "" });
    const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
    const [sleepOpen, setSleepOpen] = useState(false);
    const sleepStatus = useSleepStatus(sleepTimer.deadline);
    const closeSleep = () => {
      setSleepOpen(false);
      setFocusArea("toContent");
    };
    const [themePickerOpen, setThemePickerOpen] = useState(false);
    const [busy, setBusy] = useState("");
    const [committing, setCommitting] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const updatePanel = useRef<UpdatePanelHandle>(null);
    const [updateBackMode, setUpdateBackMode] =
      useState<UpdatePanelBackMode>("navigate");
    const sourceManager = useRef<TvSourceManagerHandle>(null);
    const [managerModal, setManagerModal] = useState(false);
    const [focusVersion, setFocusVersion] = useState(0);
    const [focusedInput, setFocusedInput] = useState<"name" | "url" | null>(
      null,
    );
    const [keyboardVisible, setKeyboardVisible] = useState(false);
    const [inputSession, setInputSession] = useState(0);
    const inputSequence = useRef(0);
    const blurFrame = useRef<number | null>(null);
    const [formFocus, setFormFocus] = useState<"name" | "url" | "save">("url");
    const task = useRef<Task | null>(null);
    const alive = useRef(true);
    const keyboardShown = useRef(false);
    const afterDiscard = useRef<(() => void) | null>(null);
    const nameInput = useRef<ComponentRef<typeof TextInput>>(null);
    const urlInput = useRef<ComponentRef<typeof TextInput>>(null);
    // Keep the just-committed detail while the parent reloads its source list.
    const selected = sourceSnapshot;
    const dirty =
      page === "add" &&
      (draftName !== original.name || draftUrl !== original.url);

    useEffect(() => {
      alive.current = true;
      const show = Keyboard.addListener("keyboardDidShow", () => {
        keyboardShown.current = true;
        setKeyboardVisible(true);
      });
      const hide = Keyboard.addListener("keyboardDidHide", () => {
        keyboardShown.current = false;
        setKeyboardVisible(false);
        // IME 切换或硬件输入也会隐藏键盘，不能据此卸载正在编辑的输入框。
      });
      return () => {
        alive.current = false;
        show.remove();
        hide.remove();
        if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
        const current = task.current;
        current?.controller.abort();
        if (current?.sourceId && !current.committing)
          repository.cancelRefresh(current.sourceId);
      };
    }, [repository]);

    useEffect(() => {
      if (!focusedInput) return;
      const frame = requestAnimationFrame(() => {
        if (inputSequence.current === inputSession)
          (focusedInput === "url" ? urlInput : nameInput).current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }, [focusedInput, inputSession]);

    const clearMessage = () => {
      setError("");
      setNotice("");
    };
    const restoreFocus = () => {
      // Keep Android from picking the first group while the dialog unmounts.
      setFocusArea("toContent");
      setFocusVersion((value) => value + 1);
    };
    const closeThemePicker = () => {
      setThemePickerOpen(false);
      clearMessage();
      setFocusArea("toContent");
    };
    const beginInput = (field: "name" | "url") => {
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      blurFrame.current = null;
      setInputSession(++inputSequence.current);
      setFormFocus(field);
      setFocusedInput(field);
    };
    const blurInput = (field: "name" | "url", session: number) => {
      if (inputSequence.current !== session) return;
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      // 等待本帧焦点交接完成；旧输入框的迟到事件不能关闭新编辑会话。
      blurFrame.current = requestAnimationFrame(() => {
        blurFrame.current = null;
        if (!alive.current || inputSequence.current !== session) return;
        const input = (field === "url" ? urlInput : nameInput).current;
        if (input?.isFocused()) return;
        ++inputSequence.current;
        setFocusedInput(null);
      });
    };
    const dismissKeyboard = () => {
      ++inputSequence.current;
      if (blurFrame.current !== null) cancelAnimationFrame(blurFrame.current);
      blurFrame.current = null;
      Keyboard.dismiss();
      nameInput.current?.blur();
      urlInput.current?.blur();
      keyboardShown.current = false;
      setKeyboardVisible(false);
      setFocusedInput(null);
    };

    const run = (
      label: string | null,
      action: (context: TaskContext) => Promise<void>,
      suffix = "",
    ) => {
      if (task.current) return;
      const owned: Task = {
        controller: new AbortController(),
        committing: false,
      };
      task.current = owned;
      clearMessage();
      if (label) setBusy(label);
      const current = () =>
        alive.current &&
        task.current === owned &&
        !owned.controller.signal.aborted;
      const context: TaskContext = {
        signal: owned.controller.signal,
        current,
        commit: () => {
          if (!current()) return false;
          owned.committing = true;
          if (label) {
            setCommitting(true);
            setBusy("正在保存…");
          }
          return true;
        },
        refreshSource: (id) => {
          owned.sourceId = id;
        },
      };
      void action(context)
        .catch((cause: unknown) => {
          if (!alive.current || task.current !== owned) return;
          if (!owned.controller.signal.aborted)
            setError(`${errorMessage(cause)}${suffix}`);
        })
        .finally(() => {
          if (task.current !== owned) return;
          task.current = null;
          if (alive.current) {
            setBusy("");
            setCommitting(false);
          }
        });
    };

    const navigate = (action: () => void) => {
      if (task.current) return;
      if (page === "channels" && sourceManager.current) {
        sourceManager.current.leave(action);
        return;
      }
      dismissKeyboard();
      if (dirty) {
        afterDiscard.current = action;
        setConfirmation({ kind: "discard" });
      } else action();
    };

    const closeForm = () => {
      if (addOpenedFromWelcome.current) {
        onClose();
        return;
      }
      setSourceFocus("add");
      setPage("list");
      clearMessage();
      restoreFocus();
    };

    const back = () => {
      if (sleepOpen) {
        closeSleep();
        return true;
      }
      if (section === "sources" && page === "channels" && sourceManager.current)
        return sourceManager.current.back();
      const keyboardVisible = keyboardShown.current || Keyboard.isVisible();
      if (focusedInput || keyboardVisible) {
        dismissKeyboard();
        // 系统可能先消费返回键收起 IME；再次返回不额外停留在输入框层。
        if (keyboardVisible) return true;
      }
      if (task.current) {
        if (!task.current.committing) {
          task.current.controller.abort();
          if (task.current.sourceId)
            repository.cancelRefresh(task.current.sourceId);
          setBusy("正在取消…");
          setNotice("已取消，输入内容已保留。");
        }
        return true;
      }
      if (themePickerOpen) {
        closeThemePicker();
        return true;
      }
      if (confirmation) {
        setConfirmation(null);
        afterDiscard.current = null;
        restoreFocus();
        return true;
      }
      if (section === "about" && updatePanel.current?.back()) return true;
      if (section === "sources" && page === "add") {
        navigate(closeForm);
      } else if (!inSidebar) {
        setFocusArea("toSidebar");
      } else onClose();
      return true;
    };
    useImperativeHandle(ref, () => ({ back }));

    const previewSection = (next: Section) => {
      setFocusArea("sidebar");
      setSourceFocus(null);
      if (section === next) return;
      setSection(next);
      setAboutEntered(false);
      clearMessage();
    };

    const openAdd = () => {
      addOpenedFromWelcome.current = false;
      setDraftName("");
      setDraftUrl("");
      setOriginal({ name: "", url: "" });
      setFormFocus("url");
      setPage("add");
      clearMessage();
    };
    const openSource = (source: Source) => {
      setSourceFocus("source");
      setSourceSnapshot(source);
      setPage("channels");
      clearMessage();
    };
    const readDraft = () => {
      dismissKeyboard();
      const showAddressError = (message: string) => {
        setError(message);
        setFormFocus("url");
        restoreFocus();
      };
      if (!draftUrl.trim()) {
        showAddressError("请输入节目单地址。");
        return;
      }
      let address: string;
      try {
        address = normalizeRemoteUrl(draftUrl);
      } catch (cause) {
        showAddressError(errorMessage(cause));
        return;
      }
      setFormFocus("save");
      run("正在读取节目单…", async (context) => {
        const existing = await repository.findSourceByUrl(address);
        if (!context.current()) return;
        if (existing) {
          openSource(existing);
          return;
        }
        const downloaded = await downloadPlaylist(
          address,
          context.signal,
          true,
        );
        const preview = await parseM3U(downloaded.text, {
          baseUrl: downloaded.url,
          signal: context.signal,
        });
        if (!context.current()) return;
        if (!preview.channels.length) {
          setError("节目单中没有可导入的频道。");
          return;
        }
        if (!context.commit()) return;
        const source = await repository.importSource({
          name: draftName.trim() || safeHostname(address),
          kind: "url",
          location: address,
          preview,
        });
        if (!context.current()) return;
        if (source.alreadyExists) {
          openSource(source);
          onChanged();
          return;
        }
        setSourceSnapshot(source);
        setOriginal({ name: draftName, url: draftUrl });
        setSourceFocus("source");
        setPage("list");
        if (!onImported) setNotice(`已添加 ${source.channelCount} 个频道。`);
        onChanged();
        onImported?.(source);
      });
    };

    const savePreference = (patch: Partial<TvPreferences>) => {
      // Local writes must not move focus to a transient progress indicator.
      run(null, async (context) => {
        if (!context.commit()) return;
        await onPreferencesChange(patch);
      });
    };

    const managingSource =
      section === "sources" && page === "channels" && !!selected;
    const listingSources = section === "sources" && page === "list";
    const restoreSourceFocus = sources.some(
      (source) => source.id === sourceSnapshot?.id,
    );
    const title =
      section === "sources"
        ? page === "list"
          ? "播放源"
          : page === "add"
            ? "添加播放源"
            : "频道管理"
        : section === "playback"
          ? "播放设置"
          : section === "display"
            ? "显示设置"
            : section === "diagnostics"
              ? "日志"
              : "关于静看 TV";
    const bodyText = { fontSize: 16 * scale, lineHeight: 24 * scale };
    const smallText = { fontSize: 14 * scale, lineHeight: 21 * scale };
    const settingDetail = { fontSize: (compact ? 15 : 16) * scale };
    const panelInset = compact ? 12 : 16;
    const dialogOpen = !!confirmation || themePickerOpen || sleepOpen;
    const baseDisabled = !!busy || dialogOpen || managerModal;
    const addingSource = section === "sources" && page === "add";
    const lockSidebar =
      baseDisabled ||
      addingSource ||
      (section === "about" && updateBackMode !== "navigate");
    const sidebarDisabled = lockSidebar || focusArea === "toContent";
    const backAction = keyboardVisible
      ? "收起键盘"
      : busy
        ? "取消操作"
        : section === "about" &&
            updateBackMode !== "navigate" &&
            updateBackMode !== "blocked"
          ? zhHans[updateBackMode]
          : page === "list"
            ? inSidebar
              ? "关闭设置"
              : "回到分组"
            : undefined;
    const hideBackHint =
      dialogOpen ||
      managerModal ||
      committing ||
      (!!busy && task.current?.controller.signal.aborted) ||
      (section === "about" && updateBackMode === "blocked");

    const sourceButton = (source: Source, initial = false) => (
      <TvButton
        style={styles.sourceRow}
        titleLines={2}
        key={source.id}
        title={sourceLabels.get(source.id) ?? source.name}
        subtitle={`${source.channelCount} 个频道`}
        detail={source.enabled ? "已启用" : "已停用"}
        preferred={
          sourceFocus === "source" &&
          (initial || source.id === sourceSnapshot?.id)
        }
        disabled={baseDisabled}
        onPress={() => openSource(source)}
      />
    );

    return (
      <View style={styles.root}>
        <View
          style={[
            styles.layout,
            {
              padding: panelInset,
              paddingBottom: 0,
            },
          ]}
          pointerEvents={dialogOpen ? "none" : "auto"}
          importantForAccessibility={
            dialogOpen ? "no-hide-descendants" : "auto"
          }
        >
          {!managingSource && (
            <TVFocusGuideView
              style={[styles.sidebar, compact && styles.compactSidebar]}
              autoFocus
              focusable={!sidebarDisabled}
              trapFocusUp
              trapFocusDown
            >
              <Text style={[styles.settingsLabel, { fontSize: 21 * scale }]}>
                设置
              </Text>
              {sections
                .filter(
                  (item) => item.id !== "diagnostics" || diagnosticsVisible,
                )
                .map((item) => (
                  <TvButton
                    key={item.id}
                    title={item.label}
                    active={section === item.id}
                    preferred={focusArea === "toSidebar" && section === item.id}
                    disabled={sidebarDisabled}
                    onFocus={
                      sidebarDisabled
                        ? undefined
                        : () => previewSection(item.id)
                    }
                    onPress={() => setFocusArea("toContent")}
                  />
                ))}
            </TVFocusGuideView>
          )}
          <TVFocusGuideView
            key={`${section}:${page}:${sourceSnapshot?.id ?? ""}:${focusVersion}`}
            style={[
              styles.main,
              compact && styles.compactMain,
              managingSource && styles.managerMain,
            ]}
            autoFocus
            hasTVPreferredFocus={focusArea === "toContent"}
            onFocusEnter={() => {
              setFocusArea("content");
              if (section === "about") setAboutEntered(true);
            }}
            trapFocusLeft={lockSidebar}
            trapFocusRight
          >
            {!managingSource && !listingSources && (
              <Text
                numberOfLines={2}
                style={[
                  styles.title,
                  {
                    fontSize: (compact ? 21 : 25) * scale,
                    lineHeight: (compact ? 25 : 31) * scale,
                  },
                  compact && styles.compactTitle,
                ]}
              >
                {title}
              </Text>
            )}
            {section === "sources" && page === "channels" && selected ? (
              <TvSourceManager
                ref={sourceManager}
                repository={repository}
                source={selected}
                currentSourceId={currentSourceId}
                onChanged={onChanged}
                onModalChange={setManagerModal}
                onClose={() => {
                  setPage("list");
                  clearMessage();
                  restoreFocus();
                }}
              />
            ) : (
              <ScrollView
                style={styles.scroll}
                contentContainerStyle={[
                  styles.content,
                  compact && styles.compactContent,
                  listingSources && styles.sourceContent,
                  compact &&
                    section === "sources" &&
                    page === "add" &&
                    styles.compactAddForm,
                  section === "sources" && page === "add" && styles.shortForm,
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
              >
                {busy ? (
                  <View
                    style={styles.progress}
                    focusable={!dialogOpen}
                    hasTVPreferredFocus={!dialogOpen}
                    accessibilityRole="progressbar"
                    accessibilityLabel={
                      !committing && !task.current?.controller.signal.aborted
                        ? `${busy}，按返回键取消`
                        : busy
                    }
                  >
                    <ActivityIndicator color={tvColors.accent} />
                    <Text style={[styles.text, bodyText, styles.progressText]}>
                      {busy}
                    </Text>
                  </View>
                ) : null}
                {error && !dialogOpen ? (
                  <TvNotice error>{error}</TvNotice>
                ) : null}
                {notice && !busy ? <TvNotice>{notice}</TvNotice> : null}

                {listingSources ? (
                  <>
                    <View style={styles.sourceHeader}>
                      <View style={styles.sourceHeading}>
                        <Text
                          accessibilityRole="header"
                          style={[
                            styles.sourceTitle,
                            { fontSize: (compact ? 22 : 29) * scale },
                          ]}
                        >
                          播放源
                        </Text>
                        {sources.length > 0 && (
                          <Text style={[styles.secondary, smallText]}>
                            {sources.length} 个播放源
                          </Text>
                        )}
                      </View>
                      <TvButton
                        title="添加播放源"
                        compactAction
                        preferred={
                          sourceFocus === "add" ||
                          (sourceFocus === "source" && !sources.length)
                        }
                        disabled={baseDisabled}
                        onPress={openAdd}
                      />
                    </View>
                    {!sources.length ? (
                      <Text
                        style={[styles.secondary, bodyText, styles.sourceEmpty]}
                      >
                        尚未添加播放源
                      </Text>
                    ) : (
                      <View style={styles.sourceList}>
                        {subscriptions.map(({ source, duplicates }, index) => {
                          const key =
                            source.kind === "url"
                              ? (subscriptionUrlKey(source.location) ??
                                source.id)
                              : source.id;
                          const open = expandedSource === key;
                          return (
                            <View key={key} style={styles.sourceEntry}>
                              <View style={styles.sourceRowLine}>
                                {sourceButton(
                                  source,
                                  !restoreSourceFocus && index === 0,
                                )}
                              </View>
                              {duplicates.length > 0 && (
                                <View style={styles.otherSources}>
                                  <TvButton
                                    title={`其他配置（${duplicates.length}）`}
                                    disabled={baseDisabled}
                                    active={open}
                                    onPress={() =>
                                      setExpandedSource(open ? null : key)
                                    }
                                  />
                                  {open &&
                                    duplicates.map((duplicate) =>
                                      sourceButton(duplicate),
                                    )}
                                </View>
                              )}
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </>
                ) : null}
                {section === "sources" && page === "add" ? (
                  <>
                    {page === "add" || selected?.kind === "url" ? (
                      <>
                        <Text style={[styles.text, bodyText]}>节目单地址</Text>
                        {focusedInput === "url" ? (
                          <TextInput
                            ref={urlInput}
                            value={draftUrl}
                            maxLength={8192}
                            accessibilityLabel="节目单地址"
                            placeholder="https://…"
                            placeholderTextColor={tvColors.secondary}
                            editable={!baseDisabled}
                            style={[
                              styles.input,
                              compact && styles.compactField,
                              bodyText,
                              styles.inputFocused,
                            ]}
                            autoCapitalize="none"
                            autoCorrect={false}
                            keyboardType="url"
                            onChangeText={setDraftUrl}
                            onBlur={() => blurInput("url", inputSession)}
                            onSubmitEditing={() => {
                              if (inputSequence.current === inputSession)
                                dismissKeyboard();
                            }}
                            returnKeyType="done"
                          />
                        ) : (
                          <TvButton
                            title={draftUrl || "https://…"}
                            style={[
                              styles.fieldButton,
                              compact && styles.compactField,
                            ]}
                            preferred={formFocus === "url"}
                            disabled={baseDisabled}
                            onPress={() => beginInput("url")}
                          />
                        )}
                        <Text style={[styles.secondary, smallText]}>
                          支持 M3U / TXT 节目单链接
                        </Text>
                      </>
                    ) : null}
                    <Text style={[styles.text, bodyText]}>
                      {page === "add" ? "名称（可选）" : "名称"}
                    </Text>
                    {focusedInput === "name" ? (
                      <TextInput
                        ref={nameInput}
                        value={draftName}
                        maxLength={60}
                        accessibilityLabel="播放源名称"
                        placeholder="例如：中国频道"
                        placeholderTextColor={tvColors.secondary}
                        editable={!baseDisabled}
                        style={[
                          styles.input,
                          compact && styles.compactField,
                          bodyText,
                          styles.inputFocused,
                        ]}
                        autoCorrect={false}
                        onChangeText={setDraftName}
                        onBlur={() => blurInput("name", inputSession)}
                        onSubmitEditing={() => {
                          if (inputSequence.current === inputSession)
                            dismissKeyboard();
                        }}
                        returnKeyType="done"
                      />
                    ) : (
                      <TvButton
                        title={draftName || "例如：中国频道"}
                        style={[
                          styles.fieldButton,
                          compact && styles.compactField,
                        ]}
                        preferred={formFocus === "name"}
                        disabled={baseDisabled}
                        onPress={() => beginInput("name")}
                      />
                    )}
                  </>
                ) : null}

                {section === "playback" ? (
                  <>
                    <TvButton
                      title="画面比例"
                      style={styles.settingRow}
                      detailStyle={settingDetail}
                      disabled={baseDisabled}
                      detail={
                        {
                          contain: "原始比例",
                          cover: "填满并裁切",
                          fill: "拉伸铺满",
                        }[preferences.contentFit]
                      }
                      onPress={() => {
                        const choices = ["contain", "cover", "fill"] as const;
                        savePreference({
                          contentFit:
                            choices[
                              (choices.indexOf(preferences.contentFit) + 1) %
                                choices.length
                            ],
                        });
                      }}
                    />
                    {SLEEP_TIMER_ENTRY_ENABLED && (
                      <TvButton
                        title="睡眠定时"
                        style={styles.settingRow}
                        detailStyle={settingDetail}
                        detail={sleepStatus}
                        disabled={baseDisabled}
                        onPress={() => {
                          setSleepOpen(true);
                        }}
                      />
                    )}
                    <TvButton
                      title="线路故障自动切换"
                      style={styles.settingRow}
                      disabled={baseDisabled}
                      detail={preferences.autoFallback ? "开启" : "关闭"}
                      detailStyle={[
                        settingDetail,
                        preferences.autoFallback && styles.enabled,
                      ]}
                      onPress={() => {
                        savePreference({
                          autoFallback: !preferences.autoFallback,
                        });
                      }}
                    />
                    <TvButton
                      title="隐藏暂不可用频道"
                      style={styles.settingRow}
                      disabled={baseDisabled}
                      detail={preferences.hideUnavailable ? "开启" : "关闭"}
                      detailStyle={[
                        settingDetail,
                        preferences.hideUnavailable && styles.enabled,
                      ]}
                      onPress={() => {
                        savePreference({
                          hideUnavailable: !preferences.hideUnavailable,
                        });
                      }}
                    />
                  </>
                ) : null}

                {section === "display" ? (
                  <>
                    <TvButton
                      title="界面主题"
                      style={styles.settingRow}
                      detailStyle={settingDetail}
                      disabled={baseDisabled}
                      detail={zhHans[themeLabels[themePreference]]}
                      onPress={() => {
                        clearMessage();
                        setThemePickerOpen(true);
                      }}
                    />
                    <TvButton
                      title="文字大小"
                      style={styles.settingRow}
                      detailStyle={settingDetail}
                      disabled={baseDisabled}
                      detail={preferences.fontSize === "large" ? "大" : "标准"}
                      onPress={() => {
                        savePreference({
                          fontSize:
                            preferences.fontSize === "large"
                              ? "standard"
                              : "large",
                        });
                      }}
                    />
                    <TvButton
                      title="浮框背景"
                      style={styles.settingRow}
                      detailStyle={settingDetail}
                      disabled={baseDisabled}
                      detail={
                        { light: "浅", medium: "中", dark: "深" }[
                          preferences.background
                        ]
                      }
                      onPress={() => {
                        const choices = ["light", "medium", "dark"] as const;
                        savePreference({
                          background:
                            choices[
                              (choices.indexOf(preferences.background) + 1) %
                                choices.length
                            ],
                        });
                      }}
                    />
                  </>
                ) : null}

                {section === "diagnostics" && (
                  <>
                    <TvButton
                      title="导出日志"
                      disabled={baseDisabled}
                      onPress={() => {
                        run("正在导出日志…", async (context) => {
                          if (!context.commit()) return;
                          const result = await exportDiagnostics(true);
                          if (context.current() && result === "saved")
                            setNotice("日志已保存，可用文件管理器打开。");
                        });
                      }}
                    />
                    <TvButton
                      title="清除日志"
                      danger
                      disabled={baseDisabled}
                      onPress={() =>
                        setConfirmation({ kind: "clearDiagnostics" })
                      }
                    />
                  </>
                )}
                {section === "about" ? (
                  <View style={styles.about}>
                    <UpdatePanel
                      ref={updatePanel}
                      tv
                      compactTv
                      tvPreview={!aboutEntered}
                      onBackModeChange={setUpdateBackMode}
                      onVersionPress={
                        hasDiagnostics ? pressDiagnosticVersion : undefined
                      }
                    />
                    <View style={styles.aboutGuide}>
                      <Text
                        style={[styles.text, bodyText, styles.aboutHeading]}
                      >
                        遥控器
                      </Text>
                      {[
                        ["上下键", "换台"],
                        ["左右键", "调音量"],
                        ["短按 OK", "打开频道列表"],
                        ["长按 OK", "换线路"],
                      ].map(([key, description]) => (
                        <View key={key} style={styles.guideRow}>
                          <Text
                            style={[styles.text, smallText, styles.guideKey]}
                          >
                            {key}
                          </Text>
                          <Text
                            style={[
                              styles.secondary,
                              smallText,
                              styles.guideDescription,
                            ]}
                          >
                            {description}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}
              </ScrollView>
            )}
            {addingSource && (
              <View style={[styles.shortForm, styles.formActions]}>
                <TvButton
                  title="添加播放源"
                  compactAction
                  preferred={formFocus === "save"}
                  disabled={baseDisabled}
                  onPress={readDraft}
                />
              </View>
            )}
          </TVFocusGuideView>
        </View>

        {!managingSource && (
          <TvPanelFooter action={backAction} hidden={hideBackHint}>
            {!lockSidebar ? (
              <Text style={[styles.secondary, smallText]} numberOfLines={1}>
                {inSidebar
                  ? "上下 预览分组　向右 进入"
                  : section === "playback" || section === "display"
                    ? "上下 移动　OK 切换"
                    : "上下 移动　OK 确认"}
              </Text>
            ) : null}
          </TvPanelFooter>
        )}

        {sleepOpen && (
          <SleepTimerPanel tv timer={sleepTimer} close={closeSleep} />
        )}
        {themePickerOpen && (
          <TvDialog
            inset
            title="界面主题"
            actions={
              <TvButton
                title="取消"
                compactAction
                disabled={!!busy}
                onPress={closeThemePicker}
              />
            }
          >
            {themeOptions.map((value) => (
              <TvButton
                key={value}
                title={zhHans[themeLabels[value]]}
                active={value === themePreference}
                preferred={value === themePreference}
                disabled={!!busy}
                onPress={() => {
                  if (value === themePreference) {
                    closeThemePicker();
                    return;
                  }
                  run("正在保存设置…", async (context) => {
                    if (!context.commit()) return;
                    await saveTheme(repository, value);
                    if (context.current()) closeThemePicker();
                  });
                }}
              />
            ))}
            {!!busy && <TvNotice>{busy}</TvNotice>}
            {!!error && <TvNotice error>{error}</TvNotice>}
          </TvDialog>
        )}
        {confirmation ? (
          <TvDialog
            inset
            title={
              confirmation.kind === "clearDiagnostics"
                ? "清除日志？"
                : "放弃未保存的修改？"
            }
            actions={
              <>
                <TvButton
                  title={
                    confirmation.kind === "clearDiagnostics"
                      ? "取消"
                      : "继续编辑"
                  }
                  compactAction
                  preferred
                  disabled={!!busy}
                  onPress={() => {
                    setConfirmation(null);
                    afterDiscard.current = null;
                    clearMessage();
                    restoreFocus();
                  }}
                />
                <TvButton
                  title={
                    confirmation.kind === "clearDiagnostics"
                      ? "清除日志"
                      : "放弃修改"
                  }
                  danger
                  compactAction
                  disabled={!!busy}
                  onPress={() => {
                    const action = afterDiscard.current;
                    afterDiscard.current = null;
                    setConfirmation(null);
                    if (confirmation.kind === "clearDiagnostics") {
                      run("正在清除日志…", async (context) => {
                        if (!context.commit()) return;
                        await clearDiagnostics();
                        if (context.current()) setNotice("日志已清除。");
                      });
                    } else action?.();
                  }}
                />
              </>
            }
          >
            {confirmation.kind === "discard" && (
              <Text style={[styles.secondary, bodyText]}>
                输入内容尚未保存。
              </Text>
            )}
            {busy ? (
              <View
                focusable
                hasTVPreferredFocus
                accessibilityRole="progressbar"
                accessibilityLabel={busy}
              >
                <TvNotice>{busy}</TvNotice>
              </View>
            ) : null}
            {error ? <TvNotice error>{error}</TvNotice> : null}
          </TvDialog>
        ) : null}
      </View>
    );
  },
);

const useStyles = createTvStyles(({ tvColors, tvFocusOutline }) => ({
  otherSources: { marginLeft: 14, gap: 4 },
  root: { flex: 1 },
  layout: { flex: 1, minHeight: 0, flexDirection: "row" },
  compactSidebar: { width: 104, paddingRight: 7 },
  compactMain: { paddingLeft: 12 },
  managerMain: { paddingLeft: 0 },
  compactTitle: { marginBottom: 9 },
  compactContent: { gap: 7, paddingBottom: 10 },
  sidebar: {
    width: 126,
    gap: 5,
    paddingRight: 12,
    paddingTop: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: tvColors.subtleBorder,
  },
  settingsLabel: {
    paddingHorizontal: 11,
    paddingBottom: 13,
    color: tvColors.text,
    fontWeight: "600",
  },
  main: { flex: 1, minWidth: 0, minHeight: 0, paddingLeft: 18 },
  title: { color: tvColors.text, fontWeight: "600", marginBottom: 16 },
  scroll: { flex: 1, minHeight: 0 },
  content: { gap: 12, paddingBottom: 16 },
  settingRow: {
    minHeight: 56,
    borderColor: tvColors.border,
    backgroundColor: tvColors.panel,
  },
  enabled: { color: tvColors.accent, fontWeight: "500" },
  sourceContent: { gap: 0 },
  sourceHeader: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingBottom: 14,
  },
  sourceHeading: { flexShrink: 1 },
  sourceTitle: { color: tvColors.text, fontWeight: "700" },
  sourceList: { borderTopWidth: 1, borderTopColor: tvColors.subtleBorder },
  sourceEntry: {
    borderBottomWidth: 1,
    borderBottomColor: tvColors.subtleBorder,
  },
  sourceRowLine: { paddingVertical: 3 },
  sourceRow: { minHeight: 58 },
  sourceEmpty: {
    borderTopWidth: 1,
    borderTopColor: tvColors.subtleBorder,
    paddingVertical: 15,
  },
  text: {
    color: tvColors.text,
    textShadowColor: tvColors.textShadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  secondary: { color: tvColors.secondary },
  about: { gap: 16 },
  aboutGuide: {
    gap: 5,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tvColors.subtleBorder,
    paddingTop: 12,
  },
  aboutHeading: { fontWeight: "600", marginBottom: 2 },
  guideRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  guideKey: { width: 64 },
  guideDescription: { flex: 1 },
  input: {
    minHeight: 46,
    paddingVertical: 7,
    paddingHorizontal: 9,
    color: tvColors.text,
    backgroundColor: tvColors.background,
    borderWidth: 1,
    borderColor: tvColors.border,
    borderRadius: 6,
  },
  fieldButton: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: tvColors.border,
    backgroundColor: tvColors.background,
  },
  inputFocused: {
    ...tvFocusOutline,
    backgroundColor: tvColors.selected,
  },
  progress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 4,
  },
  progressText: { flex: 1 },
  shortForm: { width: "100%", maxWidth: 580 },
  compactAddForm: { gap: 5, paddingBottom: 4 },
  compactField: { minHeight: 40, paddingVertical: 4 },
  formActions: { flexShrink: 0, paddingTop: 7 },
}));
