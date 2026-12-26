import { validateExternalHttpUrl } from './urlValidation';

export const STREAM_PROXY_ENDPOINT = '/api/stream-proxy';

/**
 * Builds the same-origin proxy path for a validated stream URL.
 */
export function buildStreamProxyPath(
  targetUrl: string,
  allowPrivateNetwork = false
): string {
  const suffix = allowPrivateNetwork ? '&allowPrivate=1' : '';
  return `${STREAM_PROXY_ENDPOINT}?url=${encodeURIComponent(targetUrl)}${suffix}`;
}

/**
 * Returns true when the stream URL uses plain HTTP and cannot be played directly
 * from a static HTTPS preview (e.g. GitHub Pages) without a server proxy.
 */
export function isHttpOnlyStreamUrl(streamUrl: string): boolean {
  return /^http:\/\//i.test(streamUrl.trim());
}

/**
 * Returns true when every route of a channel is plain HTTP, meaning it cannot play
 * in a static HTTPS preview deployment without a server proxy.
 */
export function isHttpOnlyChannel(routes: readonly { url: string }[]): boolean {
  return routes.length > 0 && routes.every((route) => isHttpOnlyStreamUrl(route.url));
}

/**
 * Returns true when loading the stream directly from the browser would be
 * blocked as active Mixed Content (HTTP media requested from an HTTPS page).
 */
export function shouldProxyStreamUrl(
  streamUrl: string,
  pageProtocol?: string
): boolean {
  const trimmed = streamUrl.trim();
  if (!trimmed || trimmed.startsWith(STREAM_PROXY_ENDPOINT)) {
    return false;
  }

  const effectiveProtocol =
    pageProtocol ??
    (typeof window !== 'undefined' ? window.location.protocol : undefined);

  if (effectiveProtocol !== 'https:') {
    return false;
  }

  return isHttpOnlyStreamUrl(trimmed);
}

/**
 * Determines whether an upstream response should be treated as an HLS M3U8 manifest
 * whose nested segment, variant, and key URIs must be rewritten through the proxy.
 */
export function isHlsManifestResponse(
  contentType: string | null,
  upstreamUrl: string,
  leadingText?: string
): boolean {
  const normalizedType = (contentType ?? '').toLowerCase();
  if (
    normalizedType.includes('application/vnd.apple.mpegurl') ||
    normalizedType.includes('application/x-mpegurl') ||
    normalizedType.includes('audio/mpegurl') ||
    normalizedType.includes('audio/x-mpegurl')
  ) {
    return true;
  }

  if (
    leadingText &&
    leadingText.replace(/^\uFEFF/, '').trimStart().toUpperCase().startsWith('#EXTM3U')
  ) {
    return true;
  }

  try {
    const pathname = new URL(upstreamUrl).pathname.toLowerCase();
    if (pathname.endsWith('.m3u8') || pathname.endsWith('.m3u')) {
      return !normalizedType.startsWith('video/') && !normalizedType.startsWith('audio/');
    }
  } catch {
    // Ignore URL parse error and fall through
  }

  return false;
}

const DIRECT_MEDIA_PATH_RE =
  /\.(?:mp4|m4v|m4a|mov|webm|mkv|ogv|ogg|mp3|aac|flac|wav)$/i;

/**
 * Returns true when a stream URL is either explicitly M3U8 or has no progressive
 * file extension (dynamic / extensionless IPTV live endpoints are predominantly HLS).
 */
export function shouldPreferHlsPlayback(streamUrl: string): boolean {
  const trimmed = streamUrl.trim();
  if (!trimmed) return false;
  if (/\.m3u8(\?|$|#)/i.test(trimmed) || trimmed.toLowerCase().includes('m3u8')) {
    return true;
  }
  try {
    const pathname = new URL(trimmed).pathname;
    if (DIRECT_MEDIA_PATH_RE.test(pathname)) {
      return false;
    }
    // Raw .ts / .flv continuous streams cannot be parsed as M3U8 manifests
    if (/\.(?:ts|mts|flv)$/i.test(pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isExplicitHlsUrl(streamUrl: string): boolean {
  const trimmed = streamUrl.trim();
  return /\.m3u8(\?|$|#)/i.test(trimmed) || trimmed.toLowerCase().includes('m3u8');
}

function resolveAndProxyUri(
  rawUri: string,
  upstreamBaseUrl: string,
  allowPrivateNetwork: boolean
): string {
  const trimmed = rawUri.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return rawUri;
  }

  try {
    const resolved = new URL(trimmed, upstreamBaseUrl).toString();
    const validation = validateExternalHttpUrl(resolved, { allowPrivateNetwork });
    if (!validation.valid || !validation.normalizedUrl) {
      return rawUri;
    }
    return buildStreamProxyPath(validation.normalizedUrl, allowPrivateNetwork);
  } catch {
    return rawUri;
  }
}

/**
 * Rewrites all nested URIs inside an HLS master or media playlist (variant streams,
 * media segments, EXT-X-KEY, EXT-X-MAP, EXT-X-MEDIA, etc.) to route back through
 * the same-origin stream proxy, preventing Mixed Content and CORS blocks.
 */
export function rewriteHlsManifestForProxy(
  manifestText: string,
  upstreamBaseUrl: string,
  allowPrivateNetwork = false
): string {
  const lines = manifestText.split(/\r?\n/);

  const rewrittenLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;

    // Rewrite quoted URI="..." attributes on HLS tags (#EXT-X-KEY, #EXT-X-MAP, #EXT-X-MEDIA, etc.)
    if (trimmed.startsWith('#')) {
      if (!trimmed.includes('URI="')) return line;
      return line.replace(/URI="([^"]+)"/g, (_match, uriValue: string) => {
        const proxied = resolveAndProxyUri(uriValue, upstreamBaseUrl, allowPrivateNetwork);
        return `URI="${proxied}"`;
      });
    }

    // Non-comment line: variant playlist or media segment URI
    return resolveAndProxyUri(trimmed, upstreamBaseUrl, allowPrivateNetwork);
  });

  return rewrittenLines.join('\n');
}
