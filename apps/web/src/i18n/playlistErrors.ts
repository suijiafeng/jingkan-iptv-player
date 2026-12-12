import { MAX_PLAYLIST_ENTRIES, type PlaylistParseErrorCode } from '../domain/playlistParser';

export interface PlaylistErrorMessage {
  key: string;
  params?: Record<string, number>;
}

const parseMessages = {
  EMPTY_CONTENT: '节目单内容为空。',
  TOO_LARGE: '节目单文件超过 8 MiB。',
  TOO_MANY_ENTRIES: '单份节目单最多支持 {limit} 条。',
  HLS_MEDIA_PLAYLIST: '检测到单个频道的 HLS 播放清单，不能直接作为频道列表导入。',
  NO_VALID_CHANNELS: '未解析到有效的 HTTP/HTTPS 频道条目。请检查格式与地址是否合法。',
} satisfies Record<PlaylistParseErrorCode, string>;

export function playlistParseMessage(code: PlaylistParseErrorCode): PlaylistErrorMessage {
  return code === 'TOO_MANY_ENTRIES'
    ? { key: parseMessages[code], params: { limit: MAX_PLAYLIST_ENTRIES } }
    : { key: parseMessages[code] };
}

export function playlistFetchMessage(code: unknown, upstreamStatus: unknown, httpStatus: number): PlaylistErrorMessage {
  switch (code) {
    case 'INVALID_URL':
      return { key: '仅支持公网 HTTP / HTTPS 地址，不接受含用户名密码、本机或局域网地址。' };
    case 'TOO_LARGE':
      return playlistParseMessage(code);
    case 'EMPTY_BODY':
      return { key: '未收到有效响应体。' };
    case 'INVALID_UPSTREAM_ADDRESS':
      return { key: '目标域名未解析至允许的公网地址。' };
    case 'INVALID_REDIRECT_URL':
      return { key: '重定向目标地址不符合公网 HTTP / HTTPS 安全规则。' };
    case 'TIMEOUT':
      return { key: '获取远程节目单超时，请检查链接是否可访问。' };
    case 'FETCH_FAILED':
      return { key: '无法连接到目标服务器，请检查网络或节目单地址。' };
    case 'RATE_LIMITED':
      return { key: '请求过于频繁，请稍后重试。' };
    case 'UPSTREAM_ERROR':
      if (typeof upstreamStatus === 'number') {
        return { key: '远程服务器返回状态码 {status}。', params: { status: upstreamStatus } };
      }
  }
  return { key: '获取节目单失败（HTTP {status}）。', params: { status: httpStatus } };
}
