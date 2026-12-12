import { useTheme } from "../../theme";
import { t } from "../../i18n/core";
import React, { useRef, useState } from "react";
import { Platform, Text } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { StorageAccessFramework, deleteAsync } from "expo-file-system/legacy";
import type { Repository } from "../../data/repository";
import { BackupError, type BackupInput } from "../../data/backup";
import { inspectBackupFile, writeBackupFile } from "../../data/backupFile";
import { confirm } from "../common/confirm";
import { Chevron, SettingRow } from "./SettingRows";
import { SettingIcon } from "./SettingIcon";

export function BackupControls({
  repo,
  onRestore,
  disabled,
  onBusyChange,
}: {
  repo: Repository;
  onRestore: (input: BackupInput) => Promise<void>;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const { styles } = useTheme();
  const running = useRef(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const run = async (task: () => Promise<void>) => {
    if (running.current || disabled) return;
    running.current = true;
    setBusy(true);
    onBusyChange(true);
    setMessage("");
    try {
      await task();
    } catch (error) {
      setMessage(
        error instanceof BackupError ? error.message : "备份操作未完成，请重试",
      );
    } finally {
      running.current = false;
      setBusy(false);
      onBusyChange(false);
    }
  };
  const exportFile = () =>
    run(async () => {
      if (
        !(await confirm(
          t("导出本机备份？"),
          t(
            "备份包含节目来源、频道、收藏及部分偏好，不包含最近播放记录和联网、台标许可。文件未加密，可能含完整地址与访问令牌，请妥善保管。",
          ),
          t("选择保存目录"),
        ))
      )
        return;
      const permission =
        await StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (!permission.granted) return;
      const uri = await StorageAccessFramework.createFileAsync(
        permission.directoryUri,
        `jingkan-backup-${Date.now()}.txt`,
        "text/plain",
      );
      try {
        await writeBackupFile(new File(uri), (write) =>
          repo.exportBackupTo(write),
        );
      } catch (error) {
        try {
          await deleteAsync(uri, { idempotent: true });
        } catch {
          /* 文件提供方可能拒绝清理未写完的文件。 */
        }
        throw error;
      }
      setMessage("备份已保存");
    });
  const restoreFile = () =>
    run(async () => {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/json", "text/plain", "application/octet-stream"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets[0],
        file = new File(asset.uri);
      try {
        const backup = await inspectBackupFile(file);
        if (
          !(await confirm(
            t("用备份替换本机资料？"),
            t(
              "将恢复 {value0} 份节目来源和 {value1} 个收藏，并替换当前来源、频道、收藏和设置。当前最近播放记录会被清除，备份中不含观看记录。恢复后需重新允许联网和台标，地区筛选将重置。",
              {
                value0: backup.sources,
                value1: backup.favorites,
              },
            ) + (Platform.OS === "android" ? t("建议先导出本机备份。") : ""),
            t("替换并恢复"),
          ))
        )
          return;
        await onRestore(backup.input);
        setMessage("已恢复，联网许可已重置");
      } finally {
        try {
          if (file.exists) file.delete();
        } catch {
          /* 只处理文件选择器的缓存副本。 */
        }
      }
    });
  return (
    <>
      {Platform.OS === "android" && (
        <SettingRow
          title={t("导出备份")}
          trailing={<Chevron />}
          icon={<SettingIcon name="backup" />}
          dimmed={busy || disabled}
          onPress={busy || disabled ? undefined : () => void exportFile()}
        />
      )}
      <SettingRow
        title={t("从备份恢复")}
        trailing={<Chevron />}
        icon={<SettingIcon name="backup" />}
        dimmed={busy || disabled}
        onPress={busy || disabled ? undefined : () => void restoreFile()}
      />
      {(busy || !!message) && (
        <Text
          style={[styles.caption, { padding: 12 }]}
          accessibilityLiveRegion="polite"
        >
          {busy ? t("正在处理备份…") : t(message)}
        </Text>
      )}
    </>
  );
}
