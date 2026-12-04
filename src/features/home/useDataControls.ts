import { t } from "../../i18n/core";
import type { Repository } from "../../data/repository";
import type { BackupInput } from "../../data/backup";
import type { Source } from "../../domain/types";
import { showToast } from "../../components/Toast";
import { confirm } from "../common/confirm";
import type { Tab } from "../channel/ChannelListParts";
import type { useChannelFilters } from "../channel/useChannelFilters";
import type { useRegionPreference } from "../region/useRegionPreference";
import type { AppSettings } from "./useAppSettings";
import type { ChannelListData } from "./useChannelListData";
import type { Playback } from "./usePlayback";
import type { SourceImport } from "./useSourceImport";
import type { useSourceTasks } from "./useSourceTasks";

/** 破坏性操作：删除来源、撤销联网许可、清空全部本地资料。每项操作都会停止所有仍可能使用待移除数据的运行中任务。 */
export function useDataControls({
  repo,
  setError,
  settings,
  list,
  playback,
  importer,
  sourceTasks,
  cancelAutoCheck,
  region,
  filters,
  setTab,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  settings: AppSettings;
  list: ChannelListData;
  playback: Playback;
  importer: SourceImport;
  sourceTasks: ReturnType<typeof useSourceTasks>;
  cancelAutoCheck: () => void;
  region: ReturnType<typeof useRegionPreference>;
  filters: ReturnType<typeof useChannelFilters>;
  setTab: (tab: Tab) => void;
}) {
  /** 联网许可已撤销：停止播放和所有远程任务。 */
  const stopRemoteWork = () => {
    const restorePermission = settings.withdrawRemote();
    playback.stopPlayback();
    importer.cancelTask();
    sourceTasks.stopLanguageLookup();
    cancelAutoCheck();
    region.cancel();
    return restorePermission;
  };

  const removeSource = async (source: Source) => {
    if (
      !repo ||
      !(await confirm(
        t("删除“{value0}”？", { value0: source.name }),
        t(
          "将删除此来源及其 {value0} 个频道条目。没有其他来源保留的频道，其收藏与最近播放记录也会删除。应用内无法撤销，你原来的节目单文件不受影响。",
          { value0: source.channelCount },
        ),
        t("删除"),
      ))
    )
      return false;
    importer.cancelTask();
    sourceTasks.stopForSource(source.id);
    repo.cancelRefresh(source.id);
    setError("");
    try {
      await repo.deleteSource(source.id);
      try {
        await playback.reconcilePlayingSources();
      } catch {
        if (settings.mounted.current) {
          playback.stopPlayback();
          setError(t("来源已删除，播放已停止"));
        }
      }
      filters.forgetSource(source.id);
      list.changed();
      return true;
    } catch {
      setError(t("删除未完成，请重试"));
      return false;
    }
  };

  const setSourceEnabled = async (source: Source, enabled: boolean) => {
    if (!repo) return;
    setError("");
    if (!enabled) {
      importer.cancelTask();
      sourceTasks.stopForSource(source.id);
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
          setError(t("来源已停用，播放已停止"));
        }
      }
    } catch {
      setError(enabled ? t("来源未能启用，请重试") : t("来源未能停用，请重试"));
    }
  };

  const revoke = async () => {
    if (!repo) return;
    if (
      !settings.revokePending &&
      !(await confirm(
        t("撤销联网许可？"),
        t("将停止播放并取消导入。下次联网前会再次说明风险。"),
        t("撤销"),
      ))
    )
      return;
    setError("");
    const wasPlaying = !!playback.playing;
    stopRemoteWork();
    if (wasPlaying) showToast(t("已撤销联网许可，播放已停止"));
    try {
      await repo.setSetting("remoteAllowed", false);
      settings.setRevokePending(false);
    } catch {
      setError(t("撤销未保存，请重试"));
    }
  };

  const clearAll = async () => {
    if (
      !repo ||
      !(await confirm(
        t("清除所有数据？"),
        t(
          "节目单、收藏、观看记录与设置都会删除，无法在应用内恢复。你原来的文件不受影响。",
        ),
        t("清除"),
      ))
    )
      return;
    const restorePermission = stopRemoteWork();
    try {
      await repo.clearAll();
    } catch {
      restorePermission();
      setError(t("清空未完成，请重试"));
      return;
    }
    settings.resetToDefaults();
    region.reset();
    filters.forgetSaved();
    filters.reset();
    filters.setCountryBypass(null);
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
    region.reset();
    filters.forgetSaved();
    filters.reset();
    filters.setCountryBypass(null);
    list.forgetTabOffsets();
    settings.reloadSettings();
    list.changed();
  };

  return { removeSource, setSourceEnabled, revoke, clearAll, restoreBackup };
}
