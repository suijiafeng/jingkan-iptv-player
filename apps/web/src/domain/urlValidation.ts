export interface UrlValidationOptions {
  allowPrivateNetwork?: boolean;
}

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  reason?:
    | 'empty'
    | 'invalid_syntax'
    | 'unsupported_protocol'
    | 'credentials_not_allowed'
    | 'local_or_private_host'
    | 'blocked_port';
}

// Block non-HTTP service, database, container, and admin ports while permitting
// common streaming/udpxy ports (80, 443, 81, 4022, 5140, 8080, etc.).
const BLOCKED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
  445, 1900, 2375, 2376, 3306, 3389, 5353, 5432, 5900, 6379, 9200, 11211,
]);

function parseIpv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

/** Private LAN, CGNAT/Tailscale, loopback, and local Fake-IP TUN ranges allowed when explicitly enabled. */
function isAllowedPrivateIpv4(octets: number[]): boolean {
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

function isDisallowedIpv4(octets: number[], allowPrivate: boolean): boolean {
  const [a, b, c] = octets;
  // Always block 0.0.0.0/8, cloud metadata/APIPA 169.254.0.0/16, multicast/reserved 224.0.0.0/3
  if (a === 0 || (a === 169 && b === 254) || a >= 224) return true;
  if (allowPrivate && isAllowedPrivateIpv4(octets)) return false;
  if (isAllowedPrivateIpv4(octets)) return true;
  // IETF protocol / documentation / benchmarking ranges
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function parseMappedIpv4(tail: string): number[] | null {
  const v4 = parseIpv4(tail);
  if (v4) return v4;
  const hexParts = tail.split(':');
  if (hexParts.length === 2) {
    const hi = parseInt(hexParts[0], 16);
    const lo = parseInt(hexParts[1], 16);
    if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
      return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
    }
  }
  return null;
}

function isAllowedPrivateIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;
  const clean = host.split('%')[0];
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1') return true;
  if (clean.startsWith('::ffff:')) {
    const mapped = parseMappedIpv4(clean.slice('::ffff:'.length));
    return mapped ? isAllowedPrivateIpv4(mapped) : false;
  }
  const firstHextet = parseInt(clean.split(':')[0] || '0', 16);
  if (Number.isNaN(firstHextet)) return false;
  // fc00::/7 (ULA) and fe80::/10 (link-local)
  return (firstHextet & 0xfe00) === 0xfc00 || (firstHextet & 0xffc0) === 0xfe80;
}

function isDisallowedIpv6(rawHost: string, allowPrivate: boolean): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;

  const clean = host.split('%')[0];
  // Unspecified :: is always blocked
  if (clean === '::' || clean === '0:0:0:0:0:0:0:0') {
    return true;
  }
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1') {
    return !allowPrivate;
  }

  if (clean.startsWith('::ffff:')) {
    const mapped = parseMappedIpv4(clean.slice('::ffff:'.length));
    if (mapped) return isDisallowedIpv4(mapped, allowPrivate);
  }

  const firstHextetStr = clean.split(':')[0];
  const firstHextet = firstHextetStr ? parseInt(firstHextetStr, 16) : 0;
  if (!Number.isNaN(firstHextet)) {
    // ff00::/8 (Multicast) and fec0::/10 (Deprecated site-local) always blocked
    if ((firstHextet & 0xff00) === 0xff00) return true;
    if ((firstHextet & 0xffc0) === 0xfec0) return true;
    if (allowPrivate && isAllowedPrivateIpv6(rawHost)) return false;
    // fc00::/7 (Unique local) and fe80::/10 (Link-local)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
  }

  return false;
}

function isLocalLanHostname(host: string): boolean {
  if (!host.includes('.') && !host.includes(':')) {
    // Allow single-label LAN hostnames (router, nas, localhost), reject obfuscated numeric/hex IPs
    return !/^(0x[0-9a-f]+|\d+)$/i.test(host);
  }
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.localdomain') ||
    host.endsWith('.internal') ||
    host.endsWith('.home') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.lan') ||
    host.endsWith('.intranet')
  );
}

export function isPrivateNetworkHost(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (isLocalLanHostname(host)) return true;
  const v4 = parseIpv4(host);
  if (v4) return isAllowedPrivateIpv4(v4);
  if (host.includes(':')) return isAllowedPrivateIpv6(host);
  return false;
}

export function isPrivateNetworkUrl(rawInput: string): boolean {
  try {
    const parsed = new URL(rawInput.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return isPrivateNetworkHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function isDisallowedHostname(
  rawHostname: string,
  options?: UrlValidationOptions
): boolean {
  const allowPrivate = options?.allowPrivateNetwork ?? false;
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return true;

  // Numeric decimal / hex IPv4 obfuscations like 2130706433 or 0x7f000001 are always rejected
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }

  if (isLocalLanHostname(host)) {
    return !allowPrivate;
  }

  const v4 = parseIpv4(host);
  if (v4) {
    return isDisallowedIpv4(v4, allowPrivate);
  }

  if (host.includes(':')) {
    return isDisallowedIpv6(host, allowPrivate);
  }

  return false;
}

function extractRawAuthorityHost(urlString: string): string | null {
  const match = /^https?:\/\/([^/?#]+)/i.exec(urlString);
  if (!match) return null;
  let authority = match[1];
  const atIndex = authority.lastIndexOf('@');
  if (atIndex >= 0) authority = authority.slice(atIndex + 1);
  if (authority.startsWith('[')) {
    const close = authority.indexOf(']');
    return close >= 0 ? authority.slice(0, close + 1) : authority;
  }
  return authority.split(':')[0];
}

function isObfuscatedNumericIp(rawHost: string, parsedHost: string): boolean {
  const cleaned = rawHost.trim().toLowerCase().replace(/\.$/, '');
  if (!cleaned) return false;
  if (/^(0x[0-9a-f]+|\d+)$/i.test(cleaned)) return true;
  if (
    /^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+))*$/i.test(cleaned) &&
    cleaned !== parsedHost.toLowerCase()
  ) {
    return true;
  }
  return false;
}

/**
 * Validates HTTP / HTTPS URLs according to Jingkan TV rules:
 * - Only HTTP / HTTPS protocols
 * - No embedded username / password
 * - No restricted non-HTTP service ports
 * - Localhost, loopback, and private LAN hosts are blocked unless `allowPrivateNetwork` is enabled
 */
export function validateExternalHttpUrl(
  rawInput: string,
  options?: UrlValidationOptions
): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, reason: 'empty' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'invalid_syntax' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'unsupported_protocol' };
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return { valid: false, reason: 'credentials_not_allowed' };
  }

  const rawHost = extractRawAuthorityHost(trimmed);
  if (rawHost && isObfuscatedNumericIp(rawHost, parsed.hostname)) {
    return { valid: false, reason: 'local_or_private_host' };
  }

  if (isDisallowedHostname(parsed.hostname, options)) {
    return { valid: false, reason: 'local_or_private_host' };
  }

  const port = Number(parsed.port || (parsed.protocol === 'http:' ? 80 : 443));
  if (BLOCKED_PORTS.has(port)) {
    return { valid: false, reason: 'blocked_port' };
  }

  return {
    valid: true,
    normalizedUrl: trimmed,
  };
}

/**
 * Sanitizes optional channel logo URLs (public HTTP/HTTPS only).
 * Invalid or unsafe URLs become null while preserving the channel itself.
 */
export function sanitizeOptionalLogoUrl(rawLogo?: string | null): string | null {
  if (!rawLogo || typeof rawLogo !== 'string') return null;
  const check = validateExternalHttpUrl(rawLogo);
  return check.valid && check.normalizedUrl ? check.normalizedUrl : null;
}

export function extractUrlHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
