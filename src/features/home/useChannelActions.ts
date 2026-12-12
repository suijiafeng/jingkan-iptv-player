import { t } from "../../i18n/core";
import { logDiagnostic } from "../settings/diagnostics";
import { useRef, useState, type MutableRefObject } from "react";
import type { Repository } from "../../data/repository";
import type { Channel } from "../../domain/types";
import type { ChannelListData } from "./useChannelListData";
import type { Playback } from "./usePlayback";

/**
 * 收藏和观看历史。修改时局部更新屏幕上已有的行，只有列表成员发生变化
 * 时才重新读取。
 */
export function useChannelActions({
  repo,
  setError,
  mounted,
  list,
  playback,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  mounted: MutableRefObject<boolean>;
  list: ChannelListData;
  playback: Playback;
}) {
  const [recentBusy, setRecentBusy] = useState(false);
  const recentMutation = useRef(false);

  const favorite = async (target: Channel) => {
    if (!repo) return;
    try {
      const favorited = await repo.toggleFavorite(target.id);
      const targetKey = target.groupKey ?? target.id;
      const patch = (channel: Channel) =>
        (channel.groupKey ?? channel.id) === targetKey
          ? { ...channel, favorite: favorited }
          : channel;
      playback.patchChannels(patch);
      list.setRecent((items) => items.map(patch));
      list.setChannels((items) => items.map(patch));
      // 对于保留该行的列表，局部更新已经足够；只需重新读取
      // 收藏列表（成员已变化），或读取可能早于
      // 本次写入；绝不按发起时的标签过滤。
      if (list.tabRef.current === "favorites" || !list.listSettled.current)
        list.changed();
      else
        void repo
          .listSources()
          .then((sources) => {
            if (mounted.current) list.setSources(sources);
          })
          .catch(() => {
            if (mounted.current) setError(t("favorite.updatedCountDelayed"));
          });
    } catch {
      setError(t("favorite.saveFailed"));
    }
  };

  /** 从当前显示的历史记录中移除一个频道；不传 id 时移除全部。 */
  const forgetRecent = (channelId?: string) => {
    const patch = (channel: Channel) =>
      !channelId || channel.id === channelId
        ? { ...channel, lastPlayedAt: null }
        : channel;
    list.setRecent((items) =>
      channelId ? items.filter((item) => item.id !== channelId) : [],
    );
    list.setChannels((items) => items.map(patch));
    playback.patchChannels(patch, { includeSources: false });
    list.changed();
  };

  /** 串行执行历史编辑，避免单条删除与全部清空交错。 */
  const mutateRecent = async (mutation: () => Promise<void>) => {
    if (!repo || recentMutation.current) return;
    recentMutation.current = true;
    setRecentBusy(true);
    try {
      await mutation();
    } finally {
      recentMutation.current = false;
      if (mounted.current) setRecentBusy(false);
    }
  };

  const removeRecent = (channel: Channel) =>
    mutateRecent(async () => {
      await repo!.removeRecent(channel.id);
      if (mounted.current) forgetRecent(channel.id);
    });

  /** 实际播放成功，比单独的 HTTP 可用性探测更有说服力。 */
  const recordAvailability = async (target: Channel, ok: boolean) => {
    if (!repo) return;
    const observedAt = Date.now();
    try {
      await repo.saveCheckResults([
        { channelId: target.id, streamUrl: target.streamUrl, ok, observedAt },
      ]);
      const [saved] = await repo.getCheckResults([target.streamUrl]);
      if (!mounted.current || !saved) return;
      const groupKey = target.groupKey ?? target.id;
      const patch = (channel: Channel): Channel => {
        if (channel.streamUrl === target.streamUrl)
          return {
            ...channel,
            checkStatus: saved.checkStatus,
            checkedAt: saved.checkedAt,
            checkFailureKind: saved.failureKind,
            groupUnavailable: null,
          };
        return (channel.groupKey ?? channel.id) === groupKey
          ? { ...channel, groupUnavailable: null }
          : channel;
      };
      playback.patchChannels(patch);
      list.setChannels((items) => items.map(patch));
      list.setRecent((items) => items.map(patch));
    } catch {
      if (mounted.current) setError(t("playlist.check.saveFailed"));
    }
  };

  /** 播放器报告已开始播放，只有最近观看列表需要重新读取。 */
  const recordStarted = (channel: Channel) => {
    if (!repo) return;
    // 此时重新读取一万行的频道标签页，会与媒体流
    // 应用启动时，因此其它标签只更新各自的最近观看行。
    void repo
      .recordRecent(channel.id)
      .then(async () => {
        if (!mounted.current) return;
        if (list.tabRef.current === "recent") list.changed();
        else {
          try {
            const recent = await repo.listChannels({ mode: "recent" });
            if (mounted.current) list.setRecent(recent);
          } catch {
            if (mounted.current) setError(t("history.recordedRefreshFailed"));
          }
        }
      })
      .catch(() => {
        if (mounted.current) setError(t("history.recordFailed"));
      });
  };

  const rememberStream = (channel: Channel, playable: boolean) => {
    if (!repo) return;
    const now = Date.now();
    playback.patchChannels((item) =>
      item.id === channel.id && item.streamUrl === channel.streamUrl
        ? {
            ...item,
            ...(playable
              ? { lastPlayableAt: now, lastPlaybackFailureAt: null }
              : { lastPlaybackFailureAt: now }),
          }
        : item,
    );
    void repo
      .rememberPlayableStream(channel.id, channel.streamUrl, playable)
      .catch(() => logDiagnostic("remember_stream_failed", channel.id));
  };

  return {
    favorite,
    removeRecent,
    recordStarted,
    rememberStream,
    recordAvailability,
    recentBusy,
  };
}

export type ChannelActions = ReturnType<typeof useChannelActions>;
