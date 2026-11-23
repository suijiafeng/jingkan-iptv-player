import { LanguageSettings } from "./LanguageSettings";
import { t } from "../../i18n/core";
import React, { useState } from "react";
import { ScrollView, Switch } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BackBar, Button, ErrorNotice, Heading } from "../../components/ui";
import { colors, styles } from "../../theme";
import { Chevron, SettingRow, SettingSection } from "./SettingRows";
import type { Repository } from "../../data/repository";
import { BackupControls } from "./BackupControls";
import { About } from "./About";
import { MINI_WINDOW_SPACE } from "../home/useFloatingWindow";
import { SettingIcon } from "./SettingIcon";
import { ScreenModal } from "../common/ScreenModal";
import { DiagnosticSettings } from "./DiagnosticSettings";
import { hasDiagnostics } from "./diagnostics";

interface Props {
  repo?: Repository | null;
  onRestoreBackup?: (text: string) => Promise<void>;
  /** 显示在“管理节目来源”下方；来源未知时省略。 */
  sourceCount?: number;
  remoteAllowed: boolean;
  revokePending: boolean;
  mobileWarning: boolean;
  backgroundPlayback?: boolean;
  backgroundSaving?: boolean;
  onBackgroundPlaybackChange?: (value: boolean) => void;
  artworkAllowed: boolean;
  artworkSaving: boolean;
  artworkRevokePending: boolean;
  onRetryArtworkRevoke: () => void;
  onArtworkChange: (value: boolean) => void;
  onManageSources: () => void;
  onRevoke: () => void;
  onAllowRemote: () => void;
  onMobileWarningChange: (value: boolean) => void;
  miniPlayer: boolean;
  onMiniPlayerChange: (value: boolean) => void;
  onClearAll: () => Promise<void>;
  dataError: string;
  onDismissDataError: () => void;
  /** 停靠播放器以小窗形式悬浮在页面底部上方。 */
  reserveMiniBar?: boolean;
}

export function SettingsScreen(props: Props) {
  const [dataOpen, setDataOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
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
      <LanguageSettings repo={props.repo} />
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
      <SettingSection label={t("联网与隐私")}>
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
          title={t("移动网络提醒")}
          icon={<SettingIcon name="mobile" />}
          trailing={
            <Switch
              accessibilityLabel={t("移动网络提醒")}
              value={props.mobileWarning}
              trackColor={{ true: colors.accent }}
              onValueChange={props.onMobileWarningChange}
            />
          }
        />
      </SettingSection>
      <SettingSection label={t("播放")}>
        <SettingRow
          title={t("后台播放")}
          icon={<SettingIcon name="background" />}
          trailing={
            <Switch
              accessibilityLabel={t("后台播放")}
              value={props.backgroundPlayback ?? true}
              disabled={props.backgroundSaving}
              trackColor={{ true: colors.accent }}
              onValueChange={props.onBackgroundPlaybackChange}
            />
          }
        />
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
        {hasDiagnostics && (
          <SettingRow
            title={t("诊断日志")}
            trailing={<Chevron />}
            onPress={() => setDiagnosticsOpen(true)}
          />
        )}
        <About />
      </SettingSection>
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
