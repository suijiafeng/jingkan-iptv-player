import { useTheme } from "../../theme";
import { LanguageSettings } from "./LanguageSettings";
import { SettingChoice } from "./SettingChoice";
import { useThemePreference } from "./ThemeRuntime";
import {
  themeLabels,
  themeOptions,
  type ThemePreference,
} from "./themePreference";
import { t } from "../../i18n/core";
import React, { useRef, useState } from "react";
import Constants from "expo-constants";
import { ScrollView, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar, Button, ErrorNotice, Heading } from "../../components/ui";

import { Chevron, SettingRow, SettingSection } from "./SettingRows";
import type { Repository } from "../../data/repository";
import type { BackupInput } from "../../data/backup";
import { BackupControls } from "./BackupControls";
import { About } from "./About";
import { MINI_WINDOW_SPACE } from "../home/useFloatingWindow";
import { SettingIcon } from "./SettingIcon";
import { ScreenModal } from "../common/ScreenModal";
import { DiagnosticSettings } from "./DiagnosticSettings";
import { hasDiagnostics } from "./diagnostics";
import {
  pressDiagnosticVersion,
  resetDiagnosticVersionPresses,
  useDiagnosticAccess,
} from "./diagnosticAccess";
import { UpdatePanel, type UpdatePanelHandle } from "../update/UpdatePanel";

interface Props {
  repo?: Repository | null;
  onRestoreBackup?: (input: BackupInput) => Promise<void>;
  /** 显示在“管理节目来源”下方；来源未知时省略。 */
  sourceCount?: number;
  remoteAllowed: boolean;
  revokePending: boolean;
  artworkAllowed: boolean;
  artworkSaving: boolean;
  artworkRevokePending: boolean;
  onRetryArtworkRevoke: () => void;
  onArtworkChange: (value: boolean) => void;
  onManageSources: () => void;
  onRevoke: () => void;
  onAllowRemote: () => void;
  miniPlayer: boolean;
  onMiniPlayerChange: (value: boolean) => void;
  onClearAll: () => Promise<void>;
  dataError: string;
  onDismissDataError: () => void;
  /** 停靠播放器以小窗形式悬浮在页面底部上方。 */
  reserveMiniBar?: boolean;
}

export function SettingsScreen(props: Props) {
  const { preference, savePreference } = useThemePreference();
  const { repo } = props;
  const { styles, colors } = useTheme();
  const [dataOpen, setDataOpen] = useState(false);
  const [appInfoPage, setAppInfoPage] = useState<"about" | "update" | null>(
    null,
  );
  const updatePanel = useRef<UpdatePanelHandle>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const diagnosticsVisible = useDiagnosticAccess();
  const versionTitle = t("当前版本");
  const version = Constants.expoConfig?.version ?? "—";
  const [backupBusy, setBackupBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  const closeAppInfo = () => {
    if (appInfoPage === "update" && updatePanel.current?.back()) return;
    resetDiagnosticVersionPresses();
    setAppInfoPage(null);
  };
  const closeData = () => {
    if (backupBusy || clearing) return;
    props.onDismissDataError();
    setDataOpen(false);
  };
  const artworkDisabled =
    props.artworkSaving ||
    props.artworkRevokePending ||
    props.revokePending ||
    (!props.remoteAllowed && !props.artworkAllowed);
  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        screenStyles.content,
        props.reserveMiniBar && { paddingBottom: MINI_WINDOW_SPACE },
      ]}
    >
      <Heading title={t("设置")} />
      <SettingSection label={t("节目来源")}>
        <SettingRow
          title={t("管理节目来源")}
          icon={<SettingIcon name="sources" />}
          value={
            props.sourceCount === undefined
              ? undefined
              : t("{value0} 份", { value0: props.sourceCount })
          }
          trailing={<Chevron />}
          onPress={props.onManageSources}
        />
      </SettingSection>
      <SettingSection label={t("播放与联网")}>
        <SettingRow
          title={t("节目来源联网")}
          icon={<SettingIcon name="network" />}
          status={
            props.revokePending
              ? { label: t("撤销未保存"), tone: "warn" }
              : undefined
          }
          trailing={
            <Switch
              accessibilityLabel={t("节目来源联网")}
              accessibilityHint={t(
                "开启时需阅读并同意联网说明；关闭时撤销联网许可",
              )}
              value={props.remoteAllowed}
              disabled={props.revokePending}
              trackColor={{ true: colors.accent }}
              onValueChange={(value) =>
                value ? props.onAllowRemote() : props.onRevoke()
              }
            />
          }
        />
        {props.revokePending && (
          <SettingRow
            title={t("联网关闭尚未保存")}
            icon={<SettingIcon name="network" />}
            trailing={
              <Button
                compact
                label={t("重试保存撤销")}
                onPress={props.onRevoke}
              />
            }
          />
        )}
        <SettingRow
          title={t("频道台标")}
          icon={<SettingIcon name="artwork" />}
          dimmed={artworkDisabled}
          trailing={
            <Switch
              accessibilityLabel={t("显示频道台标")}
              accessibilityHint={
                props.remoteAllowed ? undefined : t("需先允许节目来源联网")
              }
              value={props.artworkAllowed}
              disabled={artworkDisabled}
              trackColor={{ true: colors.accent }}
              onValueChange={props.onArtworkChange}
            />
          }
        />
        {props.artworkRevokePending && (
          <SettingRow
            title={t("台标关闭尚未保存")}
            icon={<SettingIcon name="artwork" />}
            trailing={
              <Button
                compact
                label={t("重试保存")}
                accessibilityLabel={t("重试保存台标关闭")}
                onPress={props.onRetryArtworkRevoke}
              />
            }
          />
        )}
        <SettingRow
          title={t("应用内浮窗")}
          icon={<SettingIcon name="floating" />}
          trailing={
            <Switch
              accessibilityLabel={t("应用内浮窗播放")}
              value={props.miniPlayer}
              trackColor={{ true: colors.accent }}
              onValueChange={props.onMiniPlayerChange}
            />
          }
        />
      </SettingSection>
      <SettingSection label={t("外观与语言")}>
        <SettingChoice<ThemePreference>
          title={t("界面主题")}
          icon={<SettingIcon name="theme" />}
          preference={preference}
          choices={themeOptions.map((value) => ({
            value,
            label: t(themeLabels[value]),
          }))}
          onSave={repo ? (value) => savePreference(repo, value) : undefined}
          saveError={t("主题设置未保存，请重试")}
        />
        <LanguageSettings repo={props.repo} />
      </SettingSection>
      <SettingSection label={t("资料与应用")}>
        <SettingRow
          title={t("数据管理")}
          icon={<SettingIcon name="backup" />}
          trailing={<Chevron />}
          onPress={() => {
            props.onDismissDataError();
            setDataOpen(true);
          }}
        />
        <SettingRow
          title={versionTitle}
          icon={<SettingIcon name="version" />}
          value={version}
          accessibilityLabel={`${versionTitle} ${version}`}
          trailing={<Chevron />}
          onPress={() => setAppInfoPage("update")}
        />
        {diagnosticsVisible && (
          <SettingRow
            title={t("诊断日志")}
            icon={<SettingIcon name="diagnostics" />}
            trailing={<Chevron />}
            onPress={() => setDiagnosticsOpen(true)}
          />
        )}
        <SettingRow
          title={t("关于静看 TV")}
          icon={<SettingIcon name="about" />}
          trailing={<Chevron />}
          onPress={() => setAppInfoPage("about")}
        />
      </SettingSection>
      <ScreenModal
        visible={appInfoPage !== null}
        sheet={false}
        animationType="slide"
        onRequestClose={closeAppInfo}
      >
        <SafeAreaView
          style={styles.screen}
          edges={["top", "bottom", "left", "right"]}
        >
          <BackBar
            title={t(appInfoPage === "update" ? "版本更新" : "关于静看 TV")}
            onBack={closeAppInfo}
          />
          {appInfoPage === "about" && <About />}
          {appInfoPage === "update" && (
            <ScrollView contentContainerStyle={styles.content}>
              <UpdatePanel
                ref={updatePanel}
                onVersionPress={
                  hasDiagnostics ? pressDiagnosticVersion : undefined
                }
              />
            </ScrollView>
          )}
        </SafeAreaView>
      </ScreenModal>
      {diagnosticsOpen && (
        <DiagnosticSettings onClose={() => setDiagnosticsOpen(false)} />
      )}
      <ScreenModal
        visible={dataOpen}
        animationType="slide"
        onRequestClose={closeData}
      >
        <SafeAreaView style={styles.screen}>
          <BackBar title={t("数据管理")} onBack={closeData} />
          <ScrollView contentContainerStyle={styles.content}>
            <ErrorNotice
              message={props.dataError}
              onDismiss={props.onDismissDataError}
            />
            {props.repo && props.onRestoreBackup && (
              <SettingSection label={t("备份")}>
                <BackupControls
                  repo={props.repo}
                  onRestore={props.onRestoreBackup}
                  disabled={clearing}
                  onBusyChange={setBackupBusy}
                />
              </SettingSection>
            )}
            <SettingSection>
              <SettingRow
                title={t("清除所有数据")}
                icon={<SettingIcon name="clear" color={colors.bad} />}
                danger
                dimmed={backupBusy || clearing}
                onPress={
                  backupBusy || clearing
                    ? undefined
                    : () => {
                        setClearing(true);
                        props.onDismissDataError();
                        void props
                          .onClearAll()
                          .finally(() => setClearing(false));
                      }
                }
              />
            </SettingSection>
          </ScrollView>
        </SafeAreaView>
      </ScreenModal>
    </ScrollView>
  );
}

const screenStyles = {
  content: { gap: 20 },
} as const;
