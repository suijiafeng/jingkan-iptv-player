import type { UrlValidationResult } from '../domain/urlValidation';
import { MAX_PLAYLIST_ENTRIES, type PlaylistParseErrorCode } from '../domain/playlistParser';

export interface PlaylistErrorMessage {
  key: string;
  params?: Record<string, number>;
}

const parseMessages = {
  EMPTY_CONTENT: '节目单内容为空。',
  TOO_LARGE: '节目单文件超过 8 MiB。',
  TOO_MANY_ENTRIES: '节目单最多 {limit} 条',
  HLS_MEDIA_PLAYLIST: '这是单个频道的播放地址，请改用节目单',
  NO_VALID_CHANNELS: '没找到有效的 HTTP/HTTPS 频道，请检查格式和地址',
} satisfies Record<PlaylistParseErrorCode, string>;

export function playlistParseMessage(code: PlaylistParseErrorCode): PlaylistErrorMessage {
  return code === 'TOO_MANY_ENTRIES'
    ? { key: parseMessages[code], params: { limit: MAX_PLAYLIST_ENTRIES } }
    : { key: parseMessages[code] };
}

export function playlistUrlMessage(reason: UrlValidationResult['reason']): PlaylistErrorMessage {
  switch (reason) {
    case 'empty':
      return { key: '请输入节目单地址' };
    case 'unsupported_protocol':
      return { key: '请用 HTTP 或 HTTPS 链接' };
    case 'credentials_not_allowed':
      return { key: '请去掉链接中的账号和密码' };
    case 'local_or_private_host':
      return { key: '不支持本机或局域网地址' };
    case 'blocked_port':
      return { key: '不支持使用该受限端口的地址' };
    default:
      return { key: '请检查节目单地址' };
  }
}

export function playlistFetchMessage(code: unknown, upstreamStatus: unknown, httpStatus: number): PlaylistErrorMessage {
  switch (code) {
    case 'PRIVATE_NETWORK_DISABLED':
      return { key: '本机或局域网地址默认关闭，可在「设置 → 联网与隐私」中开启' };
    case 'PRIVATE_UPSTREAM_ADDRESS_DISABLED':
      return { key: '域名解析到了内网或代理虚拟地址（如 Fake-IP），可在「设置 → 联网与隐私」开启本机和局域网地址' };
    case 'INVALID_URL':
      return { key: '仅限公网 HTTP/HTTPS 地址，不含账号或密码' };
    case 'TOO_LARGE':
      return playlistParseMessage(code);
    case 'EMPTY_BODY':
      return { key: '服务器没有返回内容' };
    case 'INVALID_UPSTREAM_ADDRESS':
      return { key: '域名未指向公网地址' };
    case 'INVALID_REDIRECT_URL':
      return { key: '跳转后需使用公网 HTTP/HTTPS 地址' };
    case 'TIMEOUT':
      return { key: '下载超时，请检查链接' };
    case 'FETCH_FAILED':
      return { key: '连接失败，请检查网络和地址' };
    case 'RATE_LIMITED':
      return { key: '请求过多，请稍后重试' };
    case 'UPSTREAM_ERROR':
      if (typeof upstreamStatus === 'number') {
        return { key: '服务器返回 HTTP {status}', params: { status: upstreamStatus } };
      }
  }
  return { key: '下载失败（HTTP {status}）', params: { status: httpStatus } };
}
