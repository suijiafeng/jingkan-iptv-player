import express, { type Request, type Response } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'url';
import { validateExternalHttpUrl } from './src/domain/urlValidation';
import { decodePlaylistBytes, MAX_PLAYLIST_BYTES } from './src/domain/playlistParser';
import {
  isHlsManifestResponse,
  rewriteHlsManifestForProxy,
} from './src/domain/streamProxy';
import { fetchPublicUpstreamWithRedirects } from './serverUpstream';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVER_HOST = process.env.HOST ?? '127.0.0.1';
const SERVER_PORT = Number(process.env.PORT ?? 3000);
const WEB_PASSWORD = process.env.JINGKAN_WEB_PASSWORD;
const IS_LOOPBACK_HOST = ['127.0.0.1', '::1', 'localhost'].includes(SERVER_HOST.toLowerCase());
const PRIVATE_NETWORK_ENV = process.env.JINGKAN_ALLOW_PRIVATE_NETWORK?.trim().toLowerCase();
const SERVER_ALLOW_PRIVATE_NETWORK =
  PRIVATE_NETWORK_ENV === '1' || PRIVATE_NETWORK_ENV === 'true'
    ? true
    : PRIVATE_NETWORK_ENV === '0' || PRIVATE_NETWORK_ENV === 'false'
      ? false
      : IS_LOOPBACK_HOST;
const IS_PRODUCTION = process.argv.includes('--production') || process.env.NODE_ENV === 'production';

function resolvePrivateNetworkAccess(req: Request, clientRequested: boolean): boolean {
  if (!SERVER_ALLOW_PRIVATE_NETWORK || !clientRequested) return false;
  // Block cross-site browser CSRF requests (e.g. third-party <video> tags hitting localhost).
  return req.headers['sec-fetch-site'] !== 'cross-site';
}
const PLAYLIST_FETCH_TIMEOUT_MS = 15_000;
const STREAM_PROXY_TIMEOUT_MS = 15_000;
const URL_PROBE_TIMEOUT_MS = 5_000;
const MAX_PROBE_BATCH_SIZE = 25;
const MAX_PARALLEL_PROBES = 4;
const REQUEST_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function abortOnClose(res: Response, controller: AbortController) {
  const closed = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.once('close', closed);
  return () => res.off('close', closed);
}

async function readRemainingBytesWithLimit(
  initialChunks: Uint8Array[],
  initialBytes: number,
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array | null> {
  const chunks = [...initialChunks];
  let totalBytes = initialBytes;
  if (totalBytes > maxBytes) {
    await reader.cancel();
    return null;
  }

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const combinedBytes = new Uint8Array(totalBytes);
  let byteOffset = 0;
  for (const chunk of chunks) {
    combinedBytes.set(chunk, byteOffset);
    byteOffset += chunk.byteLength;
  }
  return combinedBytes;
}

async function readBodyBytesWithLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;

    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const combinedBytes = new Uint8Array(totalBytes);
  let byteOffset = 0;
  for (const chunk of chunks) {
    combinedBytes.set(chunk, byteOffset);
    byteOffset += chunk.byteLength;
  }
  return combinedBytes;
}

async function handleFetchPlaylist(req: Request, res: Response): Promise<void> {
  const requestedUrl = typeof req.body?.url === 'string' ? req.body.url : '';
  const allowPrivateNetwork = resolvePrivateNetworkAccess(req, req.body?.allowPrivateNetwork === true);
  const urlValidation = validateExternalHttpUrl(requestedUrl, { allowPrivateNetwork });

  if (!urlValidation.valid || !urlValidation.normalizedUrl) {
    if (!allowPrivateNetwork && validateExternalHttpUrl(requestedUrl, { allowPrivateNetwork: true }).valid) {
      res.status(403).json({
        error: 'PRIVATE_NETWORK_DISABLED',
        reason: 'local_or_private_host',
        message: SERVER_ALLOW_PRIVATE_NETWORK
          ? '本机或局域网地址默认关闭，请在设置中开启。'
          : '当前服务未开启局域网访问。',
      });
      return;
    }
    res.status(400).json({
      error: 'INVALID_URL',
      reason: urlValidation.reason,
      message: allowPrivateNetwork
        ? '仅接受 HTTP / HTTPS 地址，不接受含用户名密码或受限端口的地址。'
        : '仅接受公网 HTTP / HTTPS 地址，不接受含用户名密码、本机或局域网地址。',
    });
    return;
  }

  const abortController = new AbortController();
  const stopWatchingClose = abortOnClose(res, abortController);
  const timeoutHandle = setTimeout(() => abortController.abort(), PLAYLIST_FETCH_TIMEOUT_MS);

  try {
    const { response: upstreamResponse, finalUrl } = await fetchPublicUpstreamWithRedirects(
      urlValidation.normalizedUrl,
      {
        'User-Agent': REQUEST_USER_AGENT,
        Accept: 'application/vnd.apple.mpegurl, audio/mpegurl, text/plain, */*',
      },
      abortController.signal,
      { idleTimeoutMs: PLAYLIST_FETCH_TIMEOUT_MS, allowPrivateNetwork }
    );

    if (!upstreamResponse.ok) {
      await upstreamResponse.body?.cancel();
      res.status(502).json({
        error: 'UPSTREAM_ERROR',
        status: upstreamResponse.status,
        message: `远程服务器返回状态码 ${upstreamResponse.status}`,
      });
      return;
    }

    const declaredLength = upstreamResponse.headers.get('content-length');
    if (declaredLength && Number(declaredLength) > MAX_PLAYLIST_BYTES) {
      await upstreamResponse.body?.cancel();
      res.status(413).json({
        error: 'TOO_LARGE',
        message: '单份节目单不能超过 8 MiB。',
      });
      return;
    }

    if (!upstreamResponse.body) {
      res.status(502).json({ error: 'EMPTY_BODY', message: '未收到有效响应体。' });
      return;
    }

    const rawBytes = await readBodyBytesWithLimit(upstreamResponse.body, MAX_PLAYLIST_BYTES);
    if (!rawBytes) {
      res.status(413).json({
        error: 'TOO_LARGE',
        message: '单份节目单不能超过 8 MiB。',
      });
      return;
    }

    const decoded = decodePlaylistBytes(rawBytes);
    res.json({
      ok: true,
      text: decoded.text,
      encoding: decoded.encoding,
      byteLength: rawBytes.byteLength,
      finalUrl,
    });
  } catch (error) {
    if (res.destroyed) return;
    const rejectedTarget = rejectedUpstream(error);
    if (rejectedTarget === 'PRIVATE_UPSTREAM_ADDRESS') {
      res.status(403).json({
        error: 'PRIVATE_UPSTREAM_ADDRESS_DISABLED',
        reason: 'private_upstream_address',
        message: SERVER_ALLOW_PRIVATE_NETWORK
          ? '目标域名解析到了本机、局域网或代理虚拟地址（如 Fake-IP），可在设置中开启「允许本机和局域网地址」。'
          : '目标域名解析到了本机、局域网或代理虚拟地址，当前服务未开启局域网访问。',
      });
      return;
    }
    if (rejectedTarget) {
      res.status(400).json({
        error: rejectedTarget,
        message: rejectedTarget === 'INVALID_UPSTREAM_ADDRESS'
          ? (allowPrivateNetwork ? '目标域名未解析至允许的地址。' : '目标域名未解析至允许的公网地址。')
          : (allowPrivateNetwork ? '重定向目标地址不符合 HTTP / HTTPS 安全规则。' : '重定向目标地址不符合公网 HTTP / HTTPS 安全规则。'),
      });
      return;
    }
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    res.status(504).json({
      error: isTimeout ? 'TIMEOUT' : 'FETCH_FAILED',
      message: isTimeout
        ? '获取远程节目单超时，请检查链接是否可访问。'
        : '无法连接到目标服务器，请检查网络或节目单地址。',
    });
  } finally {
    clearTimeout(timeoutHandle);
    stopWatchingClose();
  }
}

async function probeSingleStreamUrl(
  rawCandidate: unknown,
  clientSignal: AbortSignal,
  allowPrivateNetwork: boolean
) {
  const candidateUrl = typeof rawCandidate === 'string' ? rawCandidate : '';
  const startedAt = Date.now();
  const validation = validateExternalHttpUrl(candidateUrl, { allowPrivateNetwork });

  if (!validation.valid || !validation.normalizedUrl) {
    return {
      url: candidateUrl,
      ok: false,
      error: 'invalid_url',
      checkedAt: startedAt,
    };
  }

  const abortController = new AbortController();
  const signal = AbortSignal.any([clientSignal, abortController.signal]);
  const timeoutHandle = setTimeout(() => abortController.abort(), URL_PROBE_TIMEOUT_MS);

  try {
    let { response } = await fetchPublicUpstreamWithRedirects(
      validation.normalizedUrl, {}, signal,
      { method: 'HEAD', idleTimeoutMs: URL_PROBE_TIMEOUT_MS, allowPrivateNetwork }
    );

    if (response.status === 405 || response.status === 501) {
      ({ response } = await fetchPublicUpstreamWithRedirects(
        validation.normalizedUrl, { Range: 'bytes=0-0' }, signal,
        { idleTimeoutMs: URL_PROBE_TIMEOUT_MS, allowPrivateNetwork }
      ));
      await response.body?.cancel();
    }

    return {
      url: validation.normalizedUrl,
      ok: response.ok || response.status === 206,
      status: response.status,
      latencyMs: Date.now() - startedAt,
      checkedAt: Date.now(),
    };
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    return {
      url: validation.normalizedUrl,
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: rejectedUpstream(error) ? 'invalid_url' : isTimeout ? 'timeout' : 'network_error',
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

function rejectedUpstream(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  return ['INVALID_REDIRECT_URL', 'INVALID_UPSTREAM_ADDRESS', 'PRIVATE_UPSTREAM_ADDRESS'].includes(error.message)
    ? error.message
    : null;
}

function mediaContentType(contentType: string | null): string {
  const type = contentType?.split(';', 1)[0].trim().toLowerCase() ?? '';
  if (/^(audio|video)\/[a-z0-9.+-]+$/.test(type) ||
      ['application/ogg', 'application/mp4', 'application/dash+xml', 'text/vtt'].includes(type)) {
    return type;
  }
  if (type === 'multipart/byteranges' && contentType) return contentType;
  return 'application/octet-stream';
}

async function handleStreamProxy(req: Request, res: Response): Promise<void> {
  res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const allowPrivateNetwork = resolvePrivateNetworkAccess(req, req.query.allowPrivate === '1');
  const validation = validateExternalHttpUrl(rawUrl, { allowPrivateNetwork });

  if (!validation.valid || !validation.normalizedUrl) {
    res.status(400).json({
      error: 'INVALID_URL',
      message: allowPrivateNetwork
        ? '仅接受 HTTP / HTTPS 媒体流地址。'
        : '仅接受公网 HTTP / HTTPS 媒体流地址。',
    });
    return;
  }

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), STREAM_PROXY_TIMEOUT_MS);
  const stopWatchingClose = abortOnClose(res, abortController);

  try {
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': REQUEST_USER_AGENT,
      Accept: '*/*',
    };
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.trim()) {
      upstreamHeaders.Range = rangeHeader;
    }

    const { response: upstreamResponse, finalUrl } =
      await fetchPublicUpstreamWithRedirects(
        validation.normalizedUrl,
        upstreamHeaders,
        abortController.signal,
        { idleTimeoutMs: STREAM_PROXY_TIMEOUT_MS, allowPrivateNetwork }
      );

    if (!upstreamResponse.ok && upstreamResponse.status !== 206) {
      await upstreamResponse.body?.cancel();
      res.status(upstreamResponse.status >= 400 ? upstreamResponse.status : 502).end();
      return;
    }

    const contentType = upstreamResponse.headers.get('content-type');
    const normalizedType = (contentType ?? '').toLowerCase();
    const knownManifest =
      isHlsManifestResponse(contentType, finalUrl) ||
      isHlsManifestResponse(contentType, validation.normalizedUrl);

    if (!upstreamResponse.body) {
      res.status(knownManifest ? 502 : upstreamResponse.status).end();
      return;
    }

    const canSniffForManifest =
      !knownManifest &&
      upstreamResponse.status === 200 &&
      !normalizedType.startsWith('video/') &&
      !normalizedType.startsWith('audio/') &&
      !normalizedType.startsWith('image/');

    const reader = upstreamResponse.body.getReader();
    const prefetchedChunks: Uint8Array[] = [];
    let prefetchedBytes = 0;
    let treatAsManifest = knownManifest;

    if (canSniffForManifest) {
      while (prefetchedBytes < 64) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        prefetchedChunks.push(value);
        prefetchedBytes += value.byteLength;
      }
      if (prefetchedBytes > 0) {
        const sampleLen = Math.min(prefetchedBytes, 256);
        const headSample = new Uint8Array(sampleLen);
        let offset = 0;
        for (const chunk of prefetchedChunks) {
          const copyLen = Math.min(chunk.byteLength, sampleLen - offset);
          headSample.set(chunk.subarray(0, copyLen), offset);
          offset += copyLen;
          if (offset >= sampleLen) break;
        }
        const leadingText = new TextDecoder('utf-8', { fatal: false }).decode(headSample);
        treatAsManifest = isHlsManifestResponse(contentType, finalUrl, leadingText);
      }
    }

    if (treatAsManifest) {
      const manifestBytes = await readRemainingBytesWithLimit(
        prefetchedChunks,
        prefetchedBytes,
        reader,
        MAX_PLAYLIST_BYTES
      );
      if (!manifestBytes) {
        res.status(413).end();
        return;
      }
      const { text } = decodePlaylistBytes(manifestBytes);
      if (!text.replace(/^\uFEFF/, '').trimStart().startsWith('#EXTM3U')) {
        res.status(502).end();
        return;
      }
      const rewritten = rewriteHlsManifestForProxy(text, finalUrl, allowPrivateNetwork);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(rewritten);
      return;
    }

    // Preserve binary segments and keys without letting upstream define a document type.
    res.setHeader('Content-Type', mediaContentType(contentType));
    const contentLength = upstreamResponse.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstreamResponse.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    const acceptRanges = upstreamResponse.headers.get('accept-ranges');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    res.setHeader('Cache-Control', 'no-store');

    res.status(upstreamResponse.status);

    // Keep the socket's idle timeout for live media after the initial response.
    clearTimeout(timeoutHandle);
    const stream = Readable.from(
      (async function* () {
        for (const chunk of prefetchedChunks) {
          yield chunk;
        }
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) yield value;
          }
        } finally {
          reader.releaseLock();
        }
      })()
    );
    await pipeline(stream, res);
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) {
      res.end();
      return;
    }
    const rejectedTarget = rejectedUpstream(error);
    if (rejectedTarget === 'PRIVATE_UPSTREAM_ADDRESS') {
      res.status(403).json({ error: 'PRIVATE_NETWORK_DISABLED' });
      return;
    }
    if (rejectedTarget) {
      res.status(400).json({ error: rejectedTarget });
      return;
    }
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    res.status(isTimeout ? 504 : 502).end();
  } finally {
    clearTimeout(timeoutHandle);
    stopWatchingClose();
  }
}

async function handleProbeUrls(req: Request, res: Response): Promise<void> {
  const candidateUrls: unknown[] = Array.isArray(req.body?.urls)
    ? req.body.urls.slice(0, MAX_PROBE_BATCH_SIZE)
    : [];
  const allowPrivateNetwork = resolvePrivateNetworkAccess(req, req.body?.allowPrivateNetwork === true);

  const client = new AbortController();
  const stopWatchingClose = abortOnClose(res, client);
  try {
    const results = [];
    for (let offset = 0; offset < candidateUrls.length; offset += MAX_PARALLEL_PROBES) {
      if (client.signal.aborted) return;
      results.push(...await Promise.all(
        candidateUrls.slice(offset, offset + MAX_PARALLEL_PROBES).map(
          (url) => probeSingleStreamUrl(url, client.signal, allowPrivateNetwork)
        )
      ));
    }
    if (!client.signal.aborted) res.json({ results });
  } finally {
    stopWatchingClose();
  }
}

function configurePublicAccess(app: ReturnType<typeof express>, password: string | undefined) {
  if (!password) {
    if (!IS_LOOPBACK_HOST) throw new Error('JINGKAN_WEB_PASSWORD is required for non-loopback HOST');
    return;
  }
  const authHash = (value: string) => createHash('sha256').update(value).digest();
  const expected = authHash(Buffer.from(`jingkan:${password}`).toString('base64'));
  app.use((req, res, next) => {
    const credentials = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!timingSafeEqual(authHash(credentials ?? ''), expected)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Jingkan", charset="UTF-8"');
      res.status(401).end();
      return;
    }
    next();
  });

  let requests = 0;
  let active = 0;
  let resetAt = 0;
  app.use('/api', (_req, res, next) => {
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + 60_000;
      requests = 0;
    }
    if (requests >= 1200 || active >= 32) {
      res.setHeader('Retry-After', '1');
      res.status(429).json({ error: 'RATE_LIMITED' });
      return;
    }
    requests++;
    active++;
    res.once('close', () => { active--; });
    next();
  });
}

async function startServer(): Promise<void> {
  if (!Number.isInteger(SERVER_PORT) || SERVER_PORT < 1 || SERVER_PORT > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  configurePublicAccess(app, WEB_PASSWORD);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/capabilities', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ allowPrivateNetwork: SERVER_ALLOW_PRIVATE_NETWORK });
  });

  app.get('/api/stream-proxy', (req, res) => {
    void handleStreamProxy(req, res);
  });

  app.post('/api/fetch-playlist', (req, res) => {
    void handleFetchPlaylist(req, res);
  });

  app.post('/api/probe-urls', (req, res) => {
    void handleProbeUrls(req, res);
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const viteServer = await createViteServer({
      root: __dirname,
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDirectory = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDirectory, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      express.static(distDirectory, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDirectory, 'index.html'));
    });
  }

  const server = app.listen(SERVER_PORT, SERVER_HOST, () => {
    console.log(`Jingkan TV Web listening on ${SERVER_HOST}:${SERVER_PORT}`);
  });
  server.once('error', handleStartupError);
}

function handleStartupError(error: unknown): void {
  console.error('Could not start Jingkan TV Web:', error);
  process.exitCode = 1;
}

void startServer().catch(handleStartupError);
