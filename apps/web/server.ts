import express, { type Request, type Response } from 'express';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { validateExternalHttpUrl } from './src/domain/urlValidation';
import { decodePlaylistBytes, MAX_PLAYLIST_BYTES } from './src/domain/playlistParser';
import {
  isHlsManifestResponse,
  rewriteHlsManifestForProxy,
} from './src/domain/streamProxy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SERVER_HOST = process.env.HOST ?? '127.0.0.1';
const SERVER_PORT = Number(process.env.PORT ?? 3000);
const IS_PRODUCTION = process.argv.includes('--production') || process.env.NODE_ENV === 'production';
const PLAYLIST_FETCH_TIMEOUT_MS = 15_000;
const STREAM_PROXY_TIMEOUT_MS = 15_000;
const MAX_REDIRECT_HOPS = 5;
const URL_PROBE_TIMEOUT_MS = 5_000;
const MAX_PROBE_BATCH_SIZE = 25;
const REQUEST_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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
  const urlValidation = validateExternalHttpUrl(requestedUrl);

  if (!urlValidation.valid || !urlValidation.normalizedUrl) {
    res.status(400).json({
      error: 'INVALID_URL',
      reason: urlValidation.reason,
      message: '仅接受公网 HTTP / HTTPS 地址，不接受含用户名密码、本机或局域网地址。',
    });
    return;
  }

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), PLAYLIST_FETCH_TIMEOUT_MS);

  try {
    const upstreamResponse = await fetch(urlValidation.normalizedUrl, {
      method: 'GET',
      signal: abortController.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': REQUEST_USER_AGENT,
        Accept: 'application/vnd.apple.mpegurl, audio/mpegurl, text/plain, */*',
      },
    });

    if (!upstreamResponse.ok) {
      res.status(502).json({
        error: 'UPSTREAM_ERROR',
        status: upstreamResponse.status,
        message: `远程服务器返回状态码 ${upstreamResponse.status}`,
      });
      return;
    }

    if (upstreamResponse.url && !validateExternalHttpUrl(upstreamResponse.url).valid) {
      res.status(400).json({
        error: 'INVALID_REDIRECT_URL',
        message: '重定向目标地址不符合公网 HTTP / HTTPS 安全规则。',
      });
      return;
    }

    const declaredLength = upstreamResponse.headers.get('content-length');
    if (declaredLength && Number(declaredLength) > MAX_PLAYLIST_BYTES) {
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
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    res.status(504).json({
      error: isTimeout ? 'TIMEOUT' : 'FETCH_FAILED',
      message: isTimeout
        ? '获取远程节目单超时，请检查链接是否可访问。'
        : '无法连接到目标服务器，请检查网络或节目单地址。',
    });
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function probeSingleStreamUrl(rawCandidate: unknown) {
  const candidateUrl = typeof rawCandidate === 'string' ? rawCandidate : '';
  const startedAt = Date.now();
  const validation = validateExternalHttpUrl(candidateUrl);

  if (!validation.valid || !validation.normalizedUrl) {
    return {
      url: candidateUrl,
      ok: false,
      error: 'invalid_url',
      checkedAt: startedAt,
    };
  }

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), URL_PROBE_TIMEOUT_MS);

  try {
    let response = await fetch(validation.normalizedUrl, {
      method: 'HEAD',
      signal: abortController.signal,
      redirect: 'follow',
    });

    if (response.status === 405 || response.status === 501) {
      response = await fetch(validation.normalizedUrl, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        signal: abortController.signal,
        redirect: 'follow',
      });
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
      error: isTimeout ? 'timeout' : 'network_error',
      checkedAt: Date.now(),
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function fetchPublicUpstreamWithRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal
): Promise<{ response: globalThis.Response; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const check = validateExternalHttpUrl(currentUrl);
    if (!check.valid || !check.normalizedUrl) {
      throw new Error('INVALID_REDIRECT_URL');
    }

    const response = await fetch(check.normalizedUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal,
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get('location')
    ) {
      const locationHeader = response.headers.get('location')!;
      currentUrl = new URL(locationHeader, check.normalizedUrl).toString();
      // Drain/cancel redirect body before following next hop
      if (response.body) {
        void response.body.cancel().catch(() => {});
      }
      continue;
    }

    return { response, finalUrl: check.normalizedUrl };
  }

  throw new Error('TOO_MANY_REDIRECTS');
}

async function handleStreamProxy(req: Request, res: Response): Promise<void> {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
  const validation = validateExternalHttpUrl(rawUrl);

  if (!validation.valid || !validation.normalizedUrl) {
    res.status(400).json({
      error: 'INVALID_URL',
      message: '仅接受公网 HTTP / HTTPS 媒体流地址。',
    });
    return;
  }

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), STREAM_PROXY_TIMEOUT_MS);

  const onResponseClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };
  res.on('close', onResponseClose);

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
        abortController.signal
      );

    clearTimeout(timeoutHandle);

    if (!upstreamResponse.ok && upstreamResponse.status !== 206) {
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
      const rewritten = rewriteHlsManifestForProxy(text, finalUrl);
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(rewritten);
      return;
    }

    // Stream binary media segments / keys / direct video streams cleanly
    if (contentType) res.setHeader('Content-Type', contentType);
    const contentLength = upstreamResponse.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstreamResponse.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    const acceptRanges = upstreamResponse.headers.get('accept-ranges');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    res.setHeader('Cache-Control', 'no-store');

    res.status(upstreamResponse.status);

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
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.end();
      }
    });
    stream.pipe(res);
  } catch (error) {
    clearTimeout(timeoutHandle);
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof Error && error.message === 'INVALID_REDIRECT_URL') {
      res.status(400).json({ error: 'INVALID_REDIRECT_URL' });
      return;
    }
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    res.status(isTimeout ? 504 : 502).end();
  } finally {
    res.off('close', onResponseClose);
  }
}

async function handleProbeUrls(req: Request, res: Response): Promise<void> {
  const candidateUrls = Array.isArray(req.body?.urls)
    ? req.body.urls.slice(0, MAX_PROBE_BATCH_SIZE)
    : [];

  const results = await Promise.all(candidateUrls.map(probeSingleStreamUrl));
  res.json({ results });
}

async function startServer(): Promise<void> {
  if (!Number.isInteger(SERVER_PORT) || SERVER_PORT < 1 || SERVER_PORT > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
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
    app.use(express.static(distDirectory));
    app.get('*', (_req, res) => {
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
