import { ImportIOError } from "../../data/importIO";
import { isPrivateNetworkAllowed } from "../../domain/url";
import type { TvConfirmation } from "./useTvConfirmation";

/** 新增、编辑和更新节目单都要等用户同意且设置生效后才能继续。 */
export async function requestTvPrivateNetwork(
  signal: AbortSignal,
  ask: TvConfirmation["ask"],
  enable: () => Promise<boolean>,
) {
  if (signal.aborted) return false;
  const accepted = await ask(
    "允许局域网地址？",
    "此来源需要连接局域网内的设备。请确认来源可信。开启后对所有来源生效，可在「设置 → 播放」中关闭。",
    "允许并继续",
    "取消",
    false,
    signal,
  );
  if (!accepted || signal.aborted) return false;
  const saved = await enable();
  if (signal.aborted) return false;
  if (!saved || !isPrivateNetworkAllowed())
    throw new ImportIOError("未能开启局域网地址，请重试。");
  return true;
}
