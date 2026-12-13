import { t } from "../../i18n/core";
import type { Repository } from "../../data/repository";
import type { BackupInput } from "../../data/backup";
import type { Source } from "../../domain/types";
import { showToast } from "../../components/Toast";
import { confirm } from "../common/confirm";
import type { ListTab } from "../channel/ChannelListParts";
import type { useChannelFilters } from "../channel/useChannelFilters";
import type { AppSettings } from "./useAppSettings";
import type { ChannelListData } from "./useChannelListData";
import type { Playback } from "./usePlayback";
import type { SourceImport } from "./useSourceImport";

/** 破坏性操作：删除来源、撤销联网许可、清空全部本地资料。每项操作都会停止所有仍可能使用待移除数据的运行中任务。 */
export function useDataControls({
  repo,
  setError,
  settings,
  list,
  playback,
  importer,
  filters,
  setTab,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  settings: AppSettings;
  list: ChannelListData;
  playback: Playback;
  importer: SourceImport;
  filters: ReturnType<typeof useChannelFilters>;
  setTab: (tab: ListTab) => void;
}) {
  /** 联网许可已撤销：停止播放和所有远程任务。 */
  const stopRemoteWork = () => {
    const restorePermission = settings.withdrawRemote();
    playback.stopPlayback();
    importer.cancelTask();
    return restorePermission;
  };

  const removeSource = async (source: Source) => {
    if (
      !repo ||
      !(await confirm(
        t("source.deleteTitle", { sourceName: source.name }),
        t("source.deleteDescription", { count: source.channelCount }),
        t("common.delete"),
      ))
    )
      return false;
    importer.cancelTask();
    repo.cancelRefresh(source.id);
    setError("");
    try {
      await repo.deleteSource(source.id);
      try {
        await playback.reconcilePlayingSources();
      } catch {
        if (settings.mounted.current) {
          playback.stopPlayback();
          setError(t("source.deletedPlaybackStopped"));
        }
      }
      filters.forgetSource(source.id);
      list.changed();
      return true;
    } catch {
      setError(t("source.deleteFailed"));
      return false;
    }
  };

  const setSourceEnabled = async (source: Source, enabled: boolean) => {
    if (!repo) return false;
    if (
      !enabled &&
      playback.playing?.sourceId === source.id &&
      !playback.playingSources.some(
        (row) => row.sourceId !== source.id && row.active,
      ) &&
      !(await confirm(
        t("source.disableAction"),
        t("source.stopWarning"),
        t("source.disableAction"),
      ))
    )
      return false;
    setError("");
    if (!enabled) {
      importer.cancelTask();
      repo.cancelRefresh(source.id);
    }
    try {
      await repo.setSourceEnabled(source.id, enabled);
      list.sourceEnabledSaved(source.id, enabled);
      if (!enabled) {
        filters.forgetSource(source.id);
        try {
          await playback.reconcilePlayingSources();
        } catch {
          playback.stopPlayback();
          setError(t("source.disabledPlaybackStopped"));
        }
      }
      return true;
    } catch {
      setError(enabled ? t("source.enableFailed") : t("source.disableFailed"));
      return false;
    }
  };

  const revoke = async () => {
    if (!repo) return;
    if (
      !settings.revokePending &&
      !(await confirm(
        t("consent.network.revokeTitle"),
        t("consent.network.revokeDescription"),
        t("consent.network.revoke"),
      ))
    )
      return;
    setError("");
    const wasPlaying = !!playback.playing;
    stopRemoteWork();
    if (wasPlaying) showToast(t("consent.network.revoked"));
    try {
      await repo.setSetting("remoteAllowed", false);
      settings.setRevokePending(false);
    } catch {
      setError(t("consent.network.revokeFailed"));
    }
  };

  const clearAll = async () => {
    if (
      !repo ||
      !(await confirm(
        t("settings.data.clearTitle"),
        t("settings.data.clearDescription"),
        t("settings.data.clear"),
      ))
    )
      return;
    const restorePermission = stopRemoteWork();
    try {
      await repo.clearAll();
    } catch {
      restorePermission();
      setError(t("settings.data.clearFailed"));
      return;
    }
    settings.resetToDefaults();
    filters.forgetSaved();
    filters.reset();
    list.forgetTabOffsets();
    setTab("all");
    list.changed();
  };

  const restoreBackup = async (input: BackupInput) => {
    if (!repo) throw new Error("Database unavailable");
    const restorePermission = stopRemoteWork();
    try {
      await importer.closeForm();
      await repo.restoreBackup(input);
    } catch (error) {
      restorePermission();
      throw error;
    }
    settings.resetToDefaults();
    filters.forgetSaved();
    filters.reset();
    list.forgetTabOffsets();
    settings.reloadSettings();
    list.changed();
  };

  return { removeSource, setSourceEnabled, revoke, clearAll, restoreBackup };
}
