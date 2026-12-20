import { M3UParseError } from "../../domain/m3u";
import { UrlValidationError } from "../../domain/url";

export type PrivateNetworkGuard = (signal: AbortSignal) => Promise<boolean>;

/** 仅在内网设置是阻碍时询问。只重做校验或解析，不重复下载或重新选择文件。 */
export async function withPrivateNetworkAccess<Result>(
  read: () => Result | Promise<Result>,
  signal: AbortSignal,
  requestAccess?: PrivateNetworkGuard,
): Promise<Result | undefined> {
  if (signal.aborted) return;
  try {
    return await read();
  } catch (cause) {
    if (
      !requestAccess ||
      !(
        cause instanceof UrlValidationError || cause instanceof M3UParseError
      ) ||
      !cause.privateNetworkBlocked
    )
      throw cause;
    if (signal.aborted || !(await requestAccess(signal)) || signal.aborted)
      return;
    return read();
  }
}
