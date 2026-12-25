import { useTheme } from "../../theme";
import { t } from "../../i18n/core";
import { useRef, useState } from "react";
import { Platform, Text, View } from "react-native";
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
  const { styles, colors } = useTheme();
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
        error instanceof BackupError ? error.message : t("backup.failed"),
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
          t("backup.exportTitle"),
          t("backup.exportDescription"),
          t("backup.chooseDirectory"),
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
      setMessage(t("backup.saved"));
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
            t("backup.restoreTitle"),
            t("backup.restoreDescription", {
              sourceCount: backup.sources,
              favoriteCount: backup.favorites,
            }) + (Platform.OS === "android" ? t("backup.exportFirst") : ""),
            t("backup.replace"),
          ))
        )
          return;
        await onRestore(backup.input);
        setMessage(t("backup.restored"));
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
        <>
          <SettingRow
            title={t("backup.exportAction")}
            trailing={<Chevron />}
            icon={<SettingIcon name="backup" />}
            dimmed={busy || disabled}
            onPress={busy || disabled ? undefined : () => void exportFile()}
          />
          <View
            style={{
              height: 1,
              backgroundColor: colors.line,
              marginLeft: 14,
            }}
          />
        </>
      )}
      <SettingRow
        title={t("backup.restoreAction")}
        trailing={<Chevron />}
        icon={<SettingIcon name="backup" />}
        dimmed={busy || disabled}
        onPress={busy || disabled ? undefined : () => void restoreFile()}
      />
      <Text style={[styles.caption, { paddingHorizontal: 14, paddingBottom: 12 }]}>
        {t("settings.backupHint")}
      </Text>
      {(busy || !!message) && (
        <Text
          style={[styles.caption, { paddingHorizontal: 14, paddingBottom: 12 }]}
          accessibilityLiveRegion="polite"
        >
          {busy ? t("backup.processing") : message}
        </Text>
      )}
    </>
  );
}
