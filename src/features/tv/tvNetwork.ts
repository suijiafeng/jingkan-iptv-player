import type { ConnectionState } from "../player/playbackController";

export function normalizeTvNetwork(network: ConnectionState): ConnectionState {
  // Android TV 上无法识别网络类型时，Expo 也可能同时报告未连接。
  return network.type === "UNKNOWN" && !network.isConnected ? {} : network;
}

export async function readTvNetwork(
  query: () => Promise<ConnectionState>,
): Promise<ConnectionState> {
  try {
    return normalizeTvNetwork(await query());
  } catch {
    // 查询失败时由实际的播放或节目单请求判断网络是否可用。
    return {};
  }
}
