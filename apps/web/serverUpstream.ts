import { lookup } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { pipeline, Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { validateExternalHttpUrl } from './src/domain/urlValidation';

const MAX_REDIRECT_HOPS = 5;
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

const privateAllowed = new BlockList();
for (const [address, prefix] of [
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  // Local TUN / Fake-IP proxies (Clash, Mihomo, Surge, Sing-box, Shadowrocket)
  ['198.18.0.0', 15],
] as const) {
  privateAllowed.addSubnet(address, prefix);
}
privateAllowed.addAddress('::1', 'ipv6');
privateAllowed.addSubnet('fc00::', 7, 'ipv6');
privateAllowed.addSubnet('fe80::', 10, 'ipv6');

const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  blocked.addSubnet(address, prefix);
}
for (const [address, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv6');
}

export function isPublicUpstreamAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address);
  return family === 6 &&
    globalV6.check(address, 'ipv6') &&
    !blocked.check(address, 'ipv6');
}

export function isPrivateUpstreamAddress(address: string): boolean {
  const clean = address.split('%')[0].toLowerCase();
  const family = isIP(clean);
  if (family === 4) return privateAllowed.check(clean);
  if (family === 6) {
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (isIP(mapped) === 4) return privateAllowed.check(mapped);
    }
    return privateAllowed.check(clean, 'ipv6');
  }
  return false;
}

export function isAllowedUpstreamAddress(
  address: string,
  allowPrivateNetwork = false
): boolean {
  return isPublicUpstreamAddress(address) ||
    (allowPrivateNetwork && isPrivateUpstreamAddress(address));
}

// Supplying the checked addresses to the socket also preserves TLS hostname validation.
function createUpstreamLookup(allowPrivateNetwork: boolean): LookupFunction {
  return (hostname, options, callback) => {
    lookup(hostname, { all: true, hints: options.hints }, (error, records) => {
      if (error) return callback(error, []);
      if (!records.length || records.some(({ address }) => !isAllowedUpstreamAddress(address, allowPrivateNetwork))) {
        const onlyBlockedByPrivateSetting =
          !allowPrivateNetwork &&
          records.length > 0 &&
          records.every(({ address }) => isAllowedUpstreamAddress(address, true));
        return callback(
          new Error(onlyBlockedByPrivateSetting ? 'PRIVATE_UPSTREAM_ADDRESS' : 'INVALID_UPSTREAM_ADDRESS'),
          []
        );
      }
      const eligible = records.filter(({ family }) =>
        !options.family || family === options.family
      );
      if (options.all) return callback(null, eligible);
      const first = eligible[0];
      if (!first) return callback(new Error('NO_UPSTREAM_ADDRESS'), []);
      callback(null, first.address, first.family);
    });
  };
}

function makeResponse(message: IncomingMessage, method: 'GET' | 'HEAD'): Response {
  const status = message.statusCode ?? 502;
  const headers = new Headers();
  for (const [name, values] of Object.entries(message.headers)) {
    if (values === undefined) continue;
    for (const value of Array.isArray(values) ? values : [values]) headers.append(name, value);
  }
  if (method === 'HEAD' || status === 204 || status === 205 || (status >= 300 && status < 400)) {
    message.destroy();
    return new Response(null, { status, headers });
  }

  const encoding = headers.get('content-encoding')?.trim().toLowerCase();
  let body: Readable = message;
  if (encoding && encoding !== 'identity') {
    const decoder = encoding === 'gzip' ? createGunzip()
      : encoding === 'deflate' ? createInflate()
      : encoding === 'br' ? createBrotliDecompress()
      : null;
    if (!decoder) throw new Error('UNSUPPORTED_UPSTREAM_ENCODING');
    pipeline(message, decoder, () => {});
    body = decoder;
    headers.delete('content-length');
    headers.delete('content-encoding');
  }
  return new Response(Readable.toWeb(body) as ReadableStream<Uint8Array>, { status, headers });
}

function requestUpstream(
  target: URL,
  method: 'GET' | 'HEAD',
  headers: Record<string, string>,
  signal: AbortSignal,
  idleTimeoutMs: number,
  allowPrivateNetwork: boolean
): Promise<Response> {
  const hostname = target.hostname.replace(/^\[|\]$/g, '');
  if (isIP(hostname) && !isAllowedUpstreamAddress(hostname, allowPrivateNetwork)) {
    const onlyBlockedByPrivateSetting =
      !allowPrivateNetwork && isAllowedUpstreamAddress(hostname, true);
    return Promise.reject(
      new Error(onlyBlockedByPrivateSetting ? 'PRIVATE_UPSTREAM_ADDRESS' : 'INVALID_UPSTREAM_ADDRESS')
    );
  }
  const request = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const outgoing = request(target, {
      method,
      headers: { ...headers, 'Accept-Encoding': 'identity' },
      lookup: createUpstreamLookup(allowPrivateNetwork),
      agent: false,
      signal,
      timeout: idleTimeoutMs,
    }, (incoming) => {
      incoming.on('error', reject);
      try {
        resolve(makeResponse(incoming, method));
      } catch (error) {
        incoming.destroy();
        reject(error);
      }
    });
    outgoing.on('timeout', () => {
      outgoing.destroy(new DOMException('Upstream request timed out', 'AbortError'));
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

export async function fetchPublicUpstreamWithRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  options: { method?: 'GET' | 'HEAD'; idleTimeoutMs: number; allowPrivateNetwork?: boolean }
): Promise<{ response: Response; finalUrl: string }> {
  const allowPrivateNetwork = options.allowPrivateNetwork ?? false;
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    const check = validateExternalHttpUrl(currentUrl, { allowPrivateNetwork });
    if (!check.normalizedUrl) {
      const onlyBlockedByPrivateSetting =
        !allowPrivateNetwork &&
        validateExternalHttpUrl(currentUrl, { allowPrivateNetwork: true }).valid;
      throw new Error(onlyBlockedByPrivateSetting ? 'PRIVATE_UPSTREAM_ADDRESS' : 'INVALID_REDIRECT_URL');
    }
    const target = new URL(check.normalizedUrl);
    const response = await requestUpstream(
      target,
      options.method ?? 'GET',
      headers,
      signal,
      options.idleTimeoutMs,
      allowPrivateNetwork
    );
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) {
      return { response, finalUrl: target.toString() };
    }
    currentUrl = new URL(location, target).toString();
  }
  throw new Error('TOO_MANY_REDIRECTS');
}
