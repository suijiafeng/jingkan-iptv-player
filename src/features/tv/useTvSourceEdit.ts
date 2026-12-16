import { useEffect, useRef } from "react";
import * as Network from "expo-network";
import { zhHans } from "../../i18n/zhHans";
import type { Repository } from "../../data/repository";
import type { Source } from "../../domain/types";
import { ImportIOError } from "../../data/importIO";
import { isOffline } from "../player/playbackController";
import { useSourceEdit } from "../source/useSourceEdit";
import { readTvNetwork } from "./tvNetwork";
import { getTvSourceRepository } from "./tvRepository";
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
  enabled?: boolean,
) {
  const mounted = useRef(true);
  const remoteRef = useRef(true);
  const confirm = useTvConfirmation();
  const repo = getTvSourceRepository(repository);
  const detailsOnly = enabled !== undefined;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const edit = useSourceEdit({
    repo,
    source,
    enabled,
    close: onClose,
    changed: onChanged,
    detailsOnly,
    onSaved: detailsOnly ? onClose : undefined,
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
      confirmDiscard: () =>
        confirm.ask(
          "放弃修改？",
          "本次修改还没有保存。",
          "放弃修改",
          "继续编辑",
        ),
      confirmSaveWhileChecking: (title, message, accept, cancel) =>
        confirm.ask(
          zhHans[title],
          zhHans[message],
          zhHans[accept],
          zhHans[cancel],
          false,
        ),
    },
  });
  return { edit, confirm, repo, mounted };
}
