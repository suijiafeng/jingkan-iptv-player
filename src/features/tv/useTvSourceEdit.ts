import { useEffect, useRef } from "react";
import * as Network from "expo-network";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import { ImportIOError } from "../../data/importIO";
import { isOffline } from "../player/playbackController";
import { useSourceEdit } from "../source/useSourceEdit";
import type { PlaylistChanges } from "../source/sourceSelectionDraft";
import { readTvNetwork } from "./tvNetwork";
import { getTvSourceRepository } from "./tvRepository";
import { confirmTvRefresh } from "./tvSourceRefresh";
import { useTvConfirmation } from "./useTvConfirmation";

export interface TvSourcePageHandle {
  back(): boolean;
}
export interface TvSourceSession {
  repository: Repository;
  source: Source;
  currentSourceId?: string;
  onChanged: () => void;
  onClose: () => void;
}
export function useTvSourceEdit(
  { repository, source, onChanged, onClose }: TvSourceSession,
  options?: {
    enabled?: boolean;
    onSaved?: (source: Source, changes?: PlaylistChanges) => void;
  },
) {
  const mounted = useRef(true);
  const remoteRef = useRef(true);
  const confirm = useTvConfirmation();
  const repo = getTvSourceRepository(repository);
  const detailsOnly = options?.enabled !== undefined;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const edit = useSourceEdit({
    repo,
    source,
    enabled: options?.enabled,
    close: onClose,
    changed: onChanged,
    detailsOnly,
    onSaved: options?.onSaved ?? onClose,
    deps: {
      mounted,
      remoteRef,
      guardRemote: async (signal) => !signal?.aborted,
      checkNetwork: async (signal) => {
        const network = await readTvNetwork(Network.getNetworkStateAsync);
        if (signal?.aborted) return false;
        if (isOffline(network))
          throw new ImportIOError("当前没有可用网络，请连接后重试");
        return true;
      },
      // TvApp 根据 revision 重新选择播放线路。
      reconcilePlayingSources: async () => {},
      reportPlaybackError: onChanged,
      confirmRefresh: (draft, signal) =>
        confirmTvRefresh(draft, signal, confirm.ask),
      confirmDiscard: () =>
        confirm.ask(
          "放弃修改？",
          "本次修改还没有保存。",
          "放弃修改",
          "继续编辑",
        ),
    },
  });
  return { edit, confirm, repo, mounted };
}
