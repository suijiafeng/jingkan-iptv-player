import { showToast } from "../../components/Toast";
import { t } from "../../i18n/core";
import { useMemo, useRef, useState, type MutableRefObject } from "react";
import type { Repository } from "../../data/repository";
import { uniqueStreams } from "../../domain/channelSources";
import type { Channel } from "../../domain/types";
import { logDiagnostic } from "../settings/diagnostics";
import { readPlaybackSelection, reconcilePlaybackQueue } from "./playbackQueue";
import { displayRoutes, preferredRoute } from "../player/sourceFailover";
import { canPlayRoute, permittedRoutes } from "../player/playbackAccess";
import type { PrivateNetworkGuard } from "../source/sourceNetworkAccess";

/**
 * 管理当前播放内容、换台队列及前一个频道。每个异步步骤都会重新检查：
 * 当前请求是否仍是最新请求，以及期间是否撤销过联网许可。
 */
export function usePlayback({
  repo,
  setError,
  mounted,
  permissionEpoch,
  guardRemote,
  guardPrivateNetwork,
  allowPrivateNetworks,
  channels,
  listSettled,
  fullList,
}: {
  repo: Repository | null;
  setError: (message: string) => void;
  mounted: MutableRefObject<boolean>;
  permissionEpoch: MutableRefObject<number>;
  guardRemote: (signal: AbortSignal) => Promise<boolean>;
  guardPrivateNetwork: PrivateNetworkGuard;
  allowPrivateNetworks: boolean;
  channels: Channel[];
  listSettled: MutableRefObject<boolean>;
  fullList: MutableRefObject<Promise<Channel[]>>;
}) {
  const [playing, setPlaying] = useState<Channel | null>(null),
    // 应用内浮窗独立于切到后台或锁屏时的播放偏好。
    [playerMini, setPlayerMini] = useState(false),
    [allRoutes, setAllRoutes] = useState<Channel[]>([]),
    [playQueue, setPlayQueue] = useState<Channel[]>([]);
  const playingSources = useMemo(
    () => permittedRoutes(allRoutes, allowPrivateNetworks),
    [allRoutes, allowPrivateNetworks],
  );
  const playGeneration = useRef(0);
  const pendingPlay = useRef<AbortController | null>(null);
  const queueGeneration = useRef(0);
  const currentPlaying = useRef<Channel | null>(null);
  const updatePlaying = (channel: Channel | null) => {
    currentPlaying.current = channel;
    setPlaying(channel);
  };

  /** 刷新或删除后，重新读取当前频道的来源。 */
  const reconcilePlayingSources = async (current = currentPlaying.current) => {
    if (!repo) return;
    // 只使旧目录补全失效，不取消用户正在发出的新点播请求。
    const queueTask = ++queueGeneration.current;
    if (!current) return;
    const task = playGeneration.current;
    const epoch = permissionEpoch.current;
    const fresh = await repo.getChannel(current.id);
    const groupKey =
      fresh?.active && fresh.groupKey
        ? fresh.groupKey
        : (current.groupKey ?? current.id);
    const routes = displayRoutes(
      uniqueStreams(
        await repo.listChannelSources(groupKey, current.id),
        current.id,
      ),
    );
    const visible = await repo.listChannels();
    if (
      !mounted.current ||
      task !== playGeneration.current ||
      queueTask !== queueGeneration.current ||
      currentPlaying.current?.id !== current.id ||
      epoch !== permissionEpoch.current
    )
      return;
    setPlayQueue((queue) => reconcilePlaybackQueue(queue, visible));
    const alternatives = permittedRoutes(routes);
    setAllRoutes(routes);
    const next =
      alternatives.find((source) => source.id === current.id) ??
      preferredRoute(alternatives) ??
      null;
    updatePlaying(next);
    if (!next) showToast(t("source.playbackStopped"));
    else if (next.id !== current.id) showToast(t("source.playbackSwitched"));
  };

  const play = async (channel: Channel, queueFrom?: Channel[]) => {
    if (!repo || !channel.active) return;
    logDiagnostic("channel_selected", currentPlaying.current?.id, channel.id);
    const task = ++playGeneration.current;
    pendingPlay.current?.abort();
    const request = new AbortController();
    pendingPlay.current = request;
    const queueTask = queueGeneration.current;
    const epoch = permissionEpoch.current;
    const stillWanted = () =>
      mounted.current &&
      task === playGeneration.current &&
      epoch === permissionEpoch.current;
    // 从当前可见页面开始；补全播放队列不能延迟起播。
    const wholeList = listSettled.current ? null : fullList.current;
    try {
      if (!(await guardRemote(request.signal)) || !stillWanted()) return;
      const queue = queueFrom ?? channels;
      // 只读取当前频道，使播放器立即打开；加载一万条以上
      // 先加载整个频道目录，在模拟器上曾耗时约 5 秒。
      const selection = await readPlaybackSelection(
        repo,
        channel,
        queue,
        queueTask,
        () => queueGeneration.current,
        stillWanted,
      );
      if (!selection || !stillWanted()) return;
      let alternatives = permittedRoutes(selection.sources);
      // 有公网线路时直接播放。只有点播的频道全部需要内网时才询问一次。
      if (selection.sources.length && !alternatives.length) {
        if (!(await guardPrivateNetwork(request.signal)) || !stillWanted())
          return;
        alternatives = permittedRoutes(selection.sources);
      }
      // 队列可能仍持有已隐藏或移除的代表行；同一频道的可见备用线路仍可播放。
      const preferred = preferredRoute(alternatives);
      if (!preferred) {
        setError(t("channel.unavailable"));
        return;
      }
      setPlayQueue(selection.queue);
      setAllRoutes(selection.sources);
      if (preferred.lastPlayableAt != null)
        logDiagnostic("remembered_stream_selected", preferred.id);
      updatePlaying(preferred);
      // 从频道页或小窗自身列表选择频道时，打开完整播放器。
      setPlayerMini(false);
      // 列表 Promise 总以已读取到的数据完成，绝不拒绝。
      if (!queueFrom && wholeList)
        void wholeList.then((complete) => {
          if (
            stillWanted() &&
            queueTask === queueGeneration.current &&
            complete.length
          )
            setPlayQueue(complete.filter((queued) => queued.active));
        });
    } catch {
      if (stillWanted()) setError(t("channel.loadFailed"));
    } finally {
      if (pendingPlay.current === request) pendingPlay.current = null;
    }
  };

  const cancelSelection = () => {
    ++playGeneration.current;
    pendingPlay.current?.abort();
    pendingPlay.current = null;
  };

  const stopPlayback = () => {
    cancelSelection();
    updatePlaying(null);
    setAllRoutes([]);
  };

  const closePlayer = () => {
    stopPlayback();
    setPlayerMini(false);
  };

  const revokePrivatePlayback = () => {
    const current = currentPlaying.current;
    if (current && !canPlayRoute(current, false)) {
      closePlayer();
      showToast(t("url.error.privateNetwork"));
    } else {
      cancelSelection();
    }
  };

  /** 只切换同一逻辑频道的其它来源。 */
  const selectSource = (source: Channel) => {
    if (
      !playing ||
      pendingPlay.current !== null ||
      currentPlaying.current?.id !== playing.id ||
      currentPlaying.current.streamUrl !== playing.streamUrl ||
      !source.active ||
      !canPlayRoute(source) ||
      !playingSources.some(
        (available) =>
          available.id === source.id &&
          available.streamUrl === source.streamUrl,
      ) ||
      (source.groupKey ?? source.id) !== (playing.groupKey ?? playing.id)
    )
      return;
    ++playGeneration.current;
    updatePlaying(source);
  };

  /**
   * 将本地行变更应用到播放器持有的频道副本；只涉及播放队列的修改
   * 不改变来源列表。
   */
  const patchChannels = (
    patch: (channel: Channel) => Channel,
    { includeSources = true } = {},
  ) => {
    if (currentPlaying.current) updatePlaying(patch(currentPlaying.current));
    if (includeSources) setAllRoutes((items) => items.map(patch));
    setPlayQueue((items) => items.map(patch));
  };

  return {
    playing,
    playerMini,
    setPlayerMini,
    playingSources,
    playQueue,
    play,
    reconcilePlayingSources,
    stopPlayback,
    revokePrivatePlayback,
    closePlayer,
    selectSource,
    patchChannels,
  };
}

export type Playback = ReturnType<typeof usePlayback>;
