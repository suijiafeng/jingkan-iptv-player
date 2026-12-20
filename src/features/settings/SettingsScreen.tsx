import { SLEEP_TIMER_ENTRY_ENABLED } from "../player/sleepTimer";
import { SleepTimerPanel, useSleepStatus } from "../player/SleepTimerPanel";
import type { SleepTimer } from "../player/useSleepTimer";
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
import { useRef, useState } from "react";
import Constants from "expo-constants";
import { NativeModules, Platform, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar, Button, ErrorNotice } from "../../components/ui";
import { MobileSwitch } from "../../components/MobileSwitch";

import { Chevron, SettingRow, SettingSection } from "./SettingRows";
import type { Repository } from "../../data/repository";
import type { BackupInput } from "../../data/backup";
import { BackupControls } from "./BackupControls";
import { About } from "./About";
import { MINI_WINDOW_SPACE } from "../home/useFloatingWindow";
import { SettingIcon } from "./SettingIcon";
import { ScreenModal } from "../common/ScreenModal";
import { DiagnosticSettings } from "./DiagnosticSettings";
import { InstallTvScreen } from "./InstallTvScreen";
import { hasDiagnostics } from "./diagnostics";
import {
  pressDiagnosticVersion,
  resetDiagnosticVersionPresses,
  useDiagnosticAccess,
} from "./diagnosticAccess";
import { UpdatePanel, type UpdatePanelHandle } from "../update/UpdatePanel";

interface Props {
  sleepTimer: SleepTimer;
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
  backgroundPlayback: boolean;
  onBackgroundPlaybackChange: (value: boolean) => void;
  miniPlayer: boolean;
  onMiniPlayerChange: (value: boolean) => void;
  allowPrivateNetworks: boolean;
  onAllowPrivateNetworksChange: (value: boolean) => void;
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
  const [sleepOpen, setSleepOpen] = useState(false);
  const sleepStatus = useSleepStatus(props.sleepTimer.deadline);
  const [dataOpen, setDataOpen] = useState(false);
  const [appInfoPage, setAppInfoPage] = useState<"about" | "update" | null>(
    null,
  );
  const updatePanel = useRef<UpdatePanelHandle>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [installTvOpen, setInstallTvOpen] = useState(false);
  const diagnosticsVisible = useDiagnosticAccess();
  const version = Constants.expoConfig?.version ?? "—";
  const [backupBusy, setBackupBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  const closeAppInfo = () => {
    if (appInfoPage === "update" && updatePanel.current?.back()) return;
    resetDiagnosticVersionPresses();
    setAppInfoPage(appInfoPage === "update" ? "about" : null);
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
    !props.remoteAllowed;
  return (
    <ScrollView
      contentContainerStyle={[
        styles.content,
        screenStyles.content,
        props.reserveMiniBar && { paddingBottom: MINI_WINDOW_SPACE },
      ]}
    >
      <SettingSection>
        <SettingRow
          title={t("source.title")}
          icon={<SettingIcon name="sources" />}
          value={
            props.sourceCount === undefined
              ? undefined
              : t("source.count", { count: props.sourceCount })
          }
          trailing={<Chevron />}
          onPress={props.onManageSources}
        />
      </SettingSection>
      {sleepOpen && (
        <SleepTimerPanel
          timer={props.sleepTimer}
          close={() => setSleepOpen(false)}
        />
      )}
      <SettingSection label={t("settings.playback")}>
        {SLEEP_TIMER_ENTRY_ENABLED && (
          <SettingRow
            title={t("sleep.title")}
            icon={<SettingIcon name="sleep" />}
            value={sleepStatus}
            trailing={<Chevron />}
            onPress={() => setSleepOpen(true)}
          />
        )}
        <SettingRow
          title={t("about.backgroundPlayback")}
          icon={<SettingIcon name="background" />}
          trailing={
            <MobileSwitch
              accessibilityLabel={t("about.backgroundPlayback")}
              accessibilityHint={t("settings.network.backgroundHint")}
              value={props.backgroundPlayback}
              onValueChange={props.onBackgroundPlaybackChange}
            />
          }
        />
        <SettingRow
          title={t("settings.network.miniPlayer")}
          icon={<SettingIcon name="floating" />}
          trailing={
            <MobileSwitch
              accessibilityLabel={t("settings.network.miniPlayerPlayback")}
              value={props.miniPlayer}
              onValueChange={props.onMiniPlayerChange}
            />
          }
        />
      </SettingSection>
      <SettingSection label={t("settings.network")}>
        <SettingRow
          title={t("settings.network.sourceAccess")}
          icon={<SettingIcon name="network" />}
          status={
            props.revokePending
              ? { label: t("settings.network.revocationUnsaved"), tone: "warn" }
              : undefined
          }
          trailing={
            <MobileSwitch
              accessibilityLabel={t("settings.network.sourceAccess")}
              accessibilityHint={t("settings.network.consentHint")}
              value={props.remoteAllowed}
              disabled={props.revokePending}
              onValueChange={(value) =>
                value ? props.onAllowRemote() : props.onRevoke()
              }
            />
          }
        />
        {props.revokePending && (
          <SettingRow
            title={t("settings.network.disableUnsaved")}
            icon={<SettingIcon name="network" />}
            trailing={
              <Button
                compact
                label={t("settings.network.retryRevocation")}
                onPress={props.onRevoke}
              />
            }
          />
        )}
        <SettingRow
          title={t("settings.network.allowPrivate")}
          icon={<SettingIcon name="network" />}
          caption={t("settings.network.allowPrivateHint")}
          trailing={
            <MobileSwitch
              accessibilityLabel={t("settings.network.allowPrivate")}
              accessibilityHint={t("settings.network.allowPrivateHint")}
              value={props.allowPrivateNetworks}
              onValueChange={props.onAllowPrivateNetworksChange}
            />
          }
        />
        <SettingRow
          title={t("settings.network.logos")}
          icon={<SettingIcon name="artwork" />}
          caption={
            props.remoteAllowed
              ? undefined
              : t(
                  props.artworkAllowed
                    ? "settings.logoPaused"
                    : "settings.network.requiresPermission",
                )
          }
          trailing={
            <MobileSwitch
              accessibilityLabel={t("settings.network.showLogos")}
              accessibilityHint={
                props.remoteAllowed
                  ? undefined
                  : t("settings.network.requiresPermission")
              }
              value={props.remoteAllowed && props.artworkAllowed}
              disabled={artworkDisabled}
              onValueChange={props.onArtworkChange}
            />
          }
        />
        {props.artworkRevokePending && (
          <SettingRow
            title={t("settings.network.logosUnsaved")}
            icon={<SettingIcon name="artwork" />}
            trailing={
              <Button
                compact
                label={t("settings.network.retrySave")}
                accessibilityLabel={t("settings.network.retryLogos")}
                onPress={props.onRetryArtworkRevoke}
              />
            }
          />
        )}
      </SettingSection>
      <SettingSection label={t("settings.appearance.title")}>
        <SettingChoice<ThemePreference>
          title={t("settings.appearance.theme")}
          icon={<SettingIcon name="theme" />}
          preference={preference}
          choices={themeOptions.map((value) => ({
            value,
            label: t(themeLabels[value]),
          }))}
          onSave={repo ? (value) => savePreference(repo, value) : undefined}
          saveError={t("settings.appearance.themeSaveFailed")}
        />
        <LanguageSettings repo={props.repo} />
      </SettingSection>
      <SettingSection label={t("settings.data.section")}>
        <SettingRow
          title={t("settings.data.title")}
          icon={<SettingIcon name="backup" />}
          trailing={<Chevron />}
          onPress={() => {
            props.onDismissDataError();
            setDataOpen(true);
          }}
        />
        {diagnosticsVisible && (
          <SettingRow
            title={t("settings.diagnostics.title")}
            icon={<SettingIcon name="diagnostics" />}
            trailing={<Chevron />}
            onPress={() => setDiagnosticsOpen(true)}
          />
        )}
        <SettingRow
          title={t("about.title")}
          value={version}
          accessibilityLabel={`${t("about.title")} · ${version}`}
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
            title={t(appInfoPage === "update" ? "update.title" : "about.title")}
            onBack={closeAppInfo}
          />
          {appInfoPage === "about" && (
            <About
              version={version}
              onUpdate={() => setAppInfoPage("update")}
              onInstallTv={
                Platform.OS === "android" &&
                Platform.Version >= 26 &&
                NativeModules.JingkanTvInstaller
                  ? () => setInstallTvOpen(true)
                  : undefined
              }
            />
          )}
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
      {installTvOpen && (
        <InstallTvScreen onClose={() => setInstallTvOpen(false)} />
      )}
      <ScreenModal
        visible={dataOpen}
        animationType="slide"
        onRequestClose={closeData}
      >
        <SafeAreaView style={styles.screen}>
          <BackBar title={t("settings.data.title")} onBack={closeData} />
          <ScrollView contentContainerStyle={styles.content}>
            <ErrorNotice
              message={props.dataError}
              onDismiss={props.onDismissDataError}
            />
            {props.repo && props.onRestoreBackup && (
              <SettingSection label={t("backup.title")}>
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
                title={t("settings.data.clearAll")}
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
  content: { gap: 16 },
} as const;
