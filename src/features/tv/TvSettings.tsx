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
  useState,
} from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TVFocusGuideView,
  View,
} from "react-native";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import {
  TvButton,
  TvDialog,
  TvLayoutContext,
  TvNotice,
  TvPanelFooter,
  TvTextScaleContext,
} from "./TvUi";
import { TvSourceManager } from "./TvSourceManager";
import { TvSettingsMenu, type Section } from "./TvSettingsMenu";
import { TvSourceList } from "./TvSourceList";
import {
  tvSourceListHint,
  type ListTarget,
  type SourceEntry,
} from "./tvSourceListFocus";
import { TvSourceSettings } from "./TvSourceSettings";
import { TvAddSource } from "./TvAddSource";
import type { TvSourcePageHandle } from "./useTvSourceEdit";
import type { TvSourceChange } from "./tvNavigation";
import type { TvPreferenceAction, TvPreferences } from "./tvPreferences";
import { useThemePreference } from "../settings/ThemeRuntime";
import { zhHans } from "../../i18n/zhHans";
import { themeLabels, themeOptions } from "../settings/themePreference";
import {
  TV_VERSION_FOCUS_INSET,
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

type Page = "list" | "add" | "settings" | "channels";
type LogAction = "exportLog" | "clearLog";
type FocusArea =
  | "toSidebar"
  | "sidebar"
  | "toContent"
  | "content"
  | "theme"
  | "sleep"
  | LogAction;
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
  onPreferencesChange: (key: TvPreferenceAction) => Promise<boolean>;
  onChanged: (change?: TvSourceChange) => void;
  onClose: () => void;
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
    const [focusArea, setFocusArea] = useState<FocusArea>(
      initialPage === "add" ? "content" : "toSidebar",
    );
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
    const [sourceTag, setSourceTag] = useState<number>();
    const [target, setTarget] = useState<ListTarget | null>(null);
    const [selected, setSelected] = useState<Source | null>(null);
    const [confirmation, setConfirmation] = useState(false);
    const [sleepOpen, setSleepOpen] = useState(false);
    const sleepStatus = useSleepStatus(sleepTimer.deadline);
    const closeSleep = () => {
      setSleepOpen(false);
      setFocusArea("sleep");
    };
    const [themePickerOpen, setThemePickerOpen] = useState(false);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const updatePanel = useRef<UpdatePanelHandle>(null);
    const [updateBackMode, setUpdateBackMode] =
      useState<UpdatePanelBackMode>("navigate");
    const sourcePage = useRef<TvSourcePageHandle>(null);
    const [focusVersion, setFocusVersion] = useState(0);
    const alive = useRef(true);
    const running = useRef(false);
    useEffect(() => {
      alive.current = true;
      return () => {
        alive.current = false;
      };
    }, []);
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
      setFocusArea("theme");
    };
    const cancelClear = () => {
      setConfirmation(false);
      clearMessage();
      setFocusArea("clearLog");
    };
    const run = async (
      label: string,
      operation: () => Promise<void>,
      returnTo?: LogAction,
    ) => {
      if (running.current) return;
      running.current = true;
      clearMessage();
      setBusy(label);
      try {
        await operation();
      } catch {
        if (alive.current) setError("操作未完成，请稍后重试。");
      } finally {
        running.current = false;
        if (alive.current) {
          setBusy("");
          if (returnTo) setFocusArea(returnTo);
        }
      }
    };
    const closePage = () => {
      if (page === "add" && addOpenedFromWelcome.current) {
        onClose();
        return;
      }
      setPage("list");
      clearMessage();
      restoreFocus();
    };
    const openSource = (
      source: Source,
      entry: SourceEntry,
      fallbackId?: string,
    ) => {
      setTarget({ id: source.id, entry, fallbackId });
      setSelected(source);
      setPage(entry);
      clearMessage();
    };
    const back = () => {
      if (sleepOpen) {
        closeSleep();
        return true;
      }
      if (page !== "list") return sourcePage.current?.back() ?? true;
      if (running.current) return true;
      if (themePickerOpen) {
        closeThemePicker();
        return true;
      }
      if (confirmation) {
        cancelClear();
        return true;
      }
      if (section === "about" && updatePanel.current?.back()) return true;
      if (!inSidebar) {
        setFocusArea("toSidebar");
      } else onClose();
      return true;
    };
    useImperativeHandle(ref, () => ({ back }));

    const previewSection = (next: Section) => {
      setFocusArea("sidebar");
      if (section === next) return;
      setSection(next);
      setAboutEntered(false);
      clearMessage();
    };

    const managingSource = page === "channels";
    const drawer = page === "add" || page === "settings";
    const listingSources = section === "sources" && !managingSource;
    const title =
      section === "playback"
        ? "播放设置"
        : section === "display"
          ? "显示设置"
          : section === "diagnostics"
            ? "日志"
            : "关于静看 TV";
    const bodyText = { fontSize: 16 * scale, lineHeight: 24 * scale };
    const smallText = { fontSize: 14 * scale, lineHeight: 20 * scale };
    const settingDetail = { fontSize: (compact ? 15 : 16) * scale };
    const panelInset = compact ? 12 : 16;
    const dialogOpen = !!confirmation || themePickerOpen || sleepOpen;
    const baseDisabled = !!busy || dialogOpen || drawer;
    const lockSidebar =
      baseDisabled || (section === "about" && updateBackMode !== "navigate");
    const backAction =
      section === "about" &&
      updateBackMode !== "navigate" &&
      updateBackMode !== "blocked"
        ? zhHans[updateBackMode]
        : inSidebar
          ? "关闭设置"
          : "回到分组";
    const hideBackHint =
      dialogOpen ||
      !!busy ||
      (section === "about" && updateBackMode === "blocked");
    const session = selected && {
      repository,
      source: selected,
      currentSourceId,
      onChanged,
      onClose: closePage,
    };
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
          pointerEvents={dialogOpen || drawer ? "none" : "auto"}
          importantForAccessibility={
            dialogOpen || drawer ? "no-hide-descendants" : "auto"
          }
        >
          {!managingSource && (
            <TvSettingsMenu
              disabled={lockSidebar || (!inSidebar && focusArea !== "content")}
              diagnostics={diagnosticsVisible}
              preferred={focusArea === "toSidebar"}
              section={section}
              sourceTag={sourceTag}
              preview={previewSection}
              enter={() => setFocusArea("toContent")}
            />
          )}
          <TVFocusGuideView
            key={`${section}:${managingSource}:${focusVersion}`}
            focusable={!drawer}
            style={[
              styles.main,
              compact && styles.compactMain,
              managingSource && styles.managerMain,
            ]}
            autoFocus
            hasTVPreferredFocus={!listingSources && focusArea === "toContent"}
            // 日志进度与操作按钮在同一栏，切回按钮也要解除侧栏锁定。
            onFocusCapture={() => {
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
                    fontSize: (compact ? 20 : 24) * scale,
                    lineHeight: (compact ? 24 : 32) * scale,
                  },
                  compact && styles.compactTitle,
                ]}
              >
                {title}
              </Text>
            )}
            {managingSource && session ? (
              <TvSourceManager
                ref={sourcePage}
                {...session}
                onUpdated={setSelected}
              />
            ) : listingSources ? (
              <TvSourceList
                sources={sources}
                target={target}
                disabled={baseDisabled}
                restore={focusArea === "toContent"}
                onDestination={setSourceTag}
                onTarget={setTarget}
                onOpen={openSource}
                onAdd={() => {
                  setTarget({ entry: "add", id: target?.id });
                  addOpenedFromWelcome.current = false;
                  setPage("add");
                }}
              />
            ) : (
              <ScrollView
                style={[
                  styles.scroll,
                  section === "about" && styles.aboutScroll,
                ]}
                contentContainerStyle={[
                  styles.content,
                  compact && styles.compactContent,
                  section === "about" && styles.aboutContent,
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
                    accessibilityLabel={busy}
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
                      onPress={() => onPreferencesChange("contentFit")}
                    />
                    {SLEEP_TIMER_ENTRY_ENABLED && (
                      <TvButton
                        title="睡眠定时"
                        preferred={focusArea === "sleep"}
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
                      onPress={() => onPreferencesChange("autoFallback")}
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
                      onPress={() => onPreferencesChange("hideUnavailable")}
                    />
                    <TvButton
                      title="允许局域网地址"
                      style={styles.settingRow}
                      disabled={baseDisabled}
                      detail={preferences.allowPrivateNetwork ? "开启" : "关闭"}
                      detailStyle={[
                        settingDetail,
                        preferences.allowPrivateNetwork && styles.enabled,
                      ]}
                      onPress={() => onPreferencesChange("allowPrivateNetwork")}
                    />
                  </>
                ) : null}

                {section === "display" ? (
                  <>
                    <TvButton
                      title="界面主题"
                      preferred={focusArea === "theme"}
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
                      onPress={() => onPreferencesChange("fontSize")}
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
                      onPress={() => onPreferencesChange("background")}
                    />
                  </>
                ) : null}

                {section === "diagnostics" && (
                  <>
                    <TvButton
                      title="导出日志"
                      preferred={focusArea === "exportLog"}
                      disabled={baseDisabled}
                      onPress={() => {
                        void run(
                          "正在导出日志…",
                          async () => {
                            const result = await exportDiagnostics(true);
                            if (alive.current && result === "saved")
                              setNotice("日志已保存，可用文件管理器打开。");
                          },
                          "exportLog",
                        );
                      }}
                    />
                    <TvButton
                      title="清除日志"
                      preferred={focusArea === "clearLog"}
                      danger
                      disabled={baseDisabled}
                      onPress={() => setConfirmation(true)}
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
                      tvFocused={!inSidebar}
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
          </TVFocusGuideView>
        </View>

        {!managingSource && (
          <TvPanelFooter action={backAction} hidden={hideBackHint}>
            {!lockSidebar ? (
              <Text style={[styles.secondary, smallText]} numberOfLines={1}>
                {inSidebar
                  ? "右键 进入"
                  : listingSources
                    ? tvSourceListHint(target)
                    : section === "playback" || section === "display"
                      ? "上下 移动　OK 切换"
                      : "上下 移动　OK 确认"}
              </Text>
            ) : null}
          </TvPanelFooter>
        )}

        {page === "settings" && session && (
          <TvSourceSettings ref={sourcePage} {...session} />
        )}
        {page === "add" && (
          <TvAddSource
            ref={sourcePage}
            repository={repository}
            enablePrivateNetwork={() =>
              onPreferencesChange("enablePrivateNetwork")
            }
            close={closePage}
            existing={(source) => openSource(source, "channels")}
            added={(source) => {
              if (source.enabled && addOpenedFromWelcome.current) {
                onChanged({ saved: source, fromWelcome: true });
                return;
              }
              setTarget({ id: source.id, entry: "channels" });
              setPage("list");
              restoreFocus();
              onChanged({ saved: source });
            }}
          />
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
                  void run("正在保存设置…", async () => {
                    await saveTheme(repository, value);
                    if (alive.current) closeThemePicker();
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
            title="清除日志？"
            actions={
              <>
                <TvButton
                  title="取消"
                  compactAction
                  preferred
                  disabled={!!busy}
                  onPress={cancelClear}
                />
                <TvButton
                  title="清除日志"
                  compactAction
                  danger
                  disabled={!!busy}
                  onPress={() => {
                    setConfirmation(false);
                    void run(
                      "正在清除日志…",
                      async () => {
                        await clearDiagnostics();
                        if (alive.current) setNotice("日志已清除。");
                      },
                      "clearLog",
                    );
                  }}
                />
              </>
            }
          >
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

const useStyles = createTvStyles(({ tvColors }) => ({
  root: { flex: 1 },
  layout: { flex: 1, minHeight: 0, flexDirection: "row" },
  compactMain: { paddingLeft: 12 },
  managerMain: { paddingLeft: 0 },
  compactTitle: { marginBottom: 8 },
  compactContent: { gap: 8, paddingBottom: 12 },
  main: { flex: 1, minWidth: 0, minHeight: 0, paddingLeft: 20 },
  title: { color: tvColors.text, fontWeight: "600", marginBottom: 16 },
  scroll: { flex: 1, minHeight: 0 },
  content: { gap: 12, paddingBottom: 16 },
  settingRow: {
    minHeight: 56,
    borderColor: tvColors.border,
    backgroundColor: tvColors.panel,
  },
  enabled: { color: tvColors.accent, fontWeight: "500" },
  text: {
    color: tvColors.text,
    textShadowColor: tvColors.textShadow,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  secondary: { color: tvColors.secondary },
  // 给版本号的焦点底色留出空间，避免滚动区裁掉左侧圆角。
  aboutScroll: { marginStart: -TV_VERSION_FOCUS_INSET },
  aboutContent: { paddingStart: TV_VERSION_FOCUS_INSET },
  about: { gap: 16 },
  aboutGuide: {
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tvColors.subtleBorder,
    paddingTop: 12,
  },
  aboutHeading: { fontWeight: "600", marginBottom: 2 },
  guideRow: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  guideKey: { width: 80 },
  guideDescription: { flex: 1 },
  progress: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  progressText: { flex: 1 },
}));
