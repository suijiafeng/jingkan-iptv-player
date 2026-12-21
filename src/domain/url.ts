import { t } from "../i18n/core";
export type UrlErrorCode =
  | "invalid_url"
  | "unsafe_url"
  | "unsupported_protocol"
  | "relative_without_base";

export class UrlValidationError extends Error {
  constructor(
    public readonly code: UrlErrorCode,
    public readonly privateNetworkBlocked = false,
  ) {
    super(
      {
        invalid_url: t("url.error.invalid"),
        unsafe_url: t(
          privateNetworkBlocked ? "url.error.privateNetwork" : "url.error.unsafe",
        ),
        unsupported_protocol: t("url.error.unsupported"),
        relative_without_base: t("url.error.relative"),
      }[code],
    );
    this.name = "UrlValidationError";
  }
}

let allowPrivateNetworksPolicy = false;
const privateNetworkListeners = new Set<() => void>();

export const ALLOW_PRIVATE_NETWORKS_SETTING = "allowPrivateNetworks";

export function setAllowPrivateNetworks(allowed: boolean): void {
  if (allowPrivateNetworksPolicy === allowed) return;
  allowPrivateNetworksPolicy = allowed;
  for (const listener of privateNetworkListeners) listener();
}

export function subscribePrivateNetwork(listener: () => void) {
  privateNetworkListeners.add(listener);
  return () => {
    privateNetworkListeners.delete(listener);
  };
}

export function isPrivateNetworkAllowed(): boolean {
  return allowPrivateNetworksPolicy;
}

export interface NormalizeUrlOptions {
  allowPrivateNetwork?: boolean;
}

function isLocalHostname(host: string): boolean {
  return (
    host === "localhost" ||
    (!host.includes(".") && !host.includes(":")) ||
    /\.(localhost|local|localdomain|internal|lan|home|home\.arpa)$/.test(host)
  );
}

function isPrivateIPv4(host: string): boolean {
  const octets = host.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  )
    return false;
  const [first, second] = octets;
  return (
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && (second === 168 || second === 0))
  );
}

function unsafeIPv4(host: string, allowPrivate: boolean): boolean {
  const octets = host.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  )
    return true;
  const [first, second, third] = octets;
  if (first === 0 || first >= 224) return true;
  if (allowPrivate && isPrivateIPv4(host)) return false;
  return (
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 &&
      (second === 168 || second === 0 || (second === 88 && third === 99))) ||
    (first === 198 &&
      (second === 18 || second === 19 || (second === 51 && third === 100))) ||
    (first === 203 && second === 0 && third === 113)
  );
}

function isPrivateIPv6(host: string): boolean {
  const unwrapped = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (unwrapped === "::1") return true;
  const first = parseInt(unwrapped.split(":")[0] || "0", 16);
  if (!Number.isFinite(first)) return false;
  // ULA (fc00::/7) 与链路本地 (fe80::/10)
  return (first >= 0xfc00 && first <= 0xfdff) || (first >= 0xfe80 && first <= 0xfebf);
}

function unsafeIPv6(host: string, allowPrivate: boolean): boolean {
  if (allowPrivate && isPrivateIPv6(host)) return false;
  const unwrapped = host.replace(/^\[|\]$/g, "");
  // 明确只允许普通的全球单播字面地址，同时也会拒绝
  // IPv4 映射/兼容地址，以及回环、链路本地、组播和唯一本地 IP。
  const first = parseInt(unwrapped.split(":")[0], 16);
  if (first < 0x2000 || first > 0x3fff || !Number.isFinite(first)) return true;
  const [head, tail] = unwrapped.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const parts =
    tail !== undefined
      ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right]
      : left;
  const words = parts.map((word) => parseInt(word || "0", 16));
  // 文档、隧道、基准测试及特殊用途的保留地址。
  return (
    first === 0x2002 ||
    (first === 0x2001 && (words[1] <= 0x01ff || words[1] === 0x0db8)) ||
    (first === 0x3fff && words[1] < 0x1000)
  );
}

export function isPrivateNetworkUrl(input: string): boolean {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (!host) return false;
    if (isLocalHostname(host)) return true;
    if (/^\d+(\.\d+){3}$/.test(host)) return isPrivateIPv4(host);
    if (host.includes(":")) return isPrivateIPv6(host);
    return false;
  } catch {
    return false;
  }
}

// 流媒体服务器常用非标准低端口（81、82、85、98 等），
// 因此只拒绝已知的非 HTTP 服务端口：WHATWG Fetch 的
// 包含“受限端口”列表及常见的局域网、数据库和管理服务端口。
const BLOCKED_PORTS = new Set([
  // WHATWG Fetch 禁用端口列表。
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
  // 额外的局域网、容器、数据库与远程桌面服务端口
  445, 1900, 2375, 2376, 3306, 3389, 5353, 5432, 5900, 6379, 9200, 11211,
]);

/** 仅校验输入，不检查 DNS 解析结果、重定向或原生 HLS 子请求。 */
export function normalizeRemoteUrl(
  input: string,
  baseUrl?: string,
  options?: NormalizeUrlOptions,
): string {
  const allowPrivate =
    options?.allowPrivateNetwork ?? allowPrivateNetworksPolicy;
  const raw = input.trim();
  if (!raw || /[\u0000-\u0020\u007f\\]/.test(raw))
    throw new UrlValidationError("invalid_url");
  let base: string | undefined;
  if (baseUrl !== undefined) base = normalizeRemoteUrl(baseUrl, undefined, options);
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  if (/^(?:https?:)?\/\/[^/?#]*@/i.test(raw))
    throw new UrlValidationError("unsafe_url");
  if (hasScheme && /^https?:/i.test(raw) && !/^https?:\/\//i.test(raw))
    throw new UrlValidationError("invalid_url");
  if (!hasScheme && !base)
    throw new UrlValidationError("relative_without_base");
  let url: URL;
  try {
    url = base ? new URL(raw, base) : new URL(raw);
  } catch {
    throw new UrlValidationError("invalid_url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new UrlValidationError("unsupported_protocol");
  if (url.username || url.password) throw new UrlValidationError("unsafe_url");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || /\.(test|invalid)$/.test(host))
    throw new UrlValidationError("unsafe_url");
  const port = Number(url.port || (url.protocol === "http:" ? 80 : 443));
  if (BLOCKED_PORTS.has(port)) throw new UrlValidationError("unsafe_url");
  // 只有开启局域网后确实能通过的地址，才允许调用方提示授权。
  if (!allowPrivate && isLocalHostname(host))
    throw new UrlValidationError("unsafe_url", true);
  if (/^\d+(\.\d+){3}$/.test(host) && unsafeIPv4(host, allowPrivate))
    throw new UrlValidationError(
      "unsafe_url",
      !allowPrivate && isPrivateIPv4(host),
    );
  if (host.includes(":") && unsafeIPv6(host, allowPrivate))
    throw new UrlValidationError(
      "unsafe_url",
      !allowPrivate && isPrivateIPv6(host),
    );
  // WHATWG URL 会保留查询参数顺序及令牌值；不要使用 URLSearchParams。
  return url.toString();
}

/** 仅用于本地备份和订阅查重。访问地址时仍需按当前权限校验。 */
export function normalizeStoredUrl(url: string): string {
  return normalizeRemoteUrl(url, undefined, { allowPrivateNetwork: true });
}

export function safeHostname(input: string): string {
  try {
    return new URL(input).hostname;
  } catch {
    return t("source.network");
  }
}

/**
 * 用于显示的流地址：保留查询参数之前的部分。查询参数和片段经常
 * 携带令牌，因此只显示为“?…”。
 */
export function displayStreamAddress(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : `${url.slice(0, cut)}?…`;
}
