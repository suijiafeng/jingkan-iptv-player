export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  reason?:
    | 'empty'
    | 'invalid_syntax'
    | 'unsupported_protocol'
    | 'credentials_not_allowed'
    | 'local_or_private_host';
}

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

function isDisallowedIpv4(octets: number[]): boolean {
  const [a, b, c] = octets;
  // 0.0.0.0/8 (this network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT / shared address space)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918 private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.168.0.0/16 (RFC1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2) & 203.0.113.0/24 (TEST-NET-3)
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved / broadcast)
  if (a >= 224) return true;
  return false;
}

function isDisallowedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;

  // Strip zone id if any
  const clean = host.split('%')[0];
  if (clean === '::' || clean === '::1' || clean === '0:0:0:0:0:0:0:1' || clean === '0:0:0:0:0:0:0:0') {
    return true;
  }

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (clean.startsWith('::ffff:')) {
    const tail = clean.slice('::ffff:'.length);
    const v4 = parseIpv4(tail);
    if (v4) return isDisallowedIpv4(v4);
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const octets = [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
        if (isDisallowedIpv4(octets)) return true;
      }
    }
  }

  const firstHextetStr = clean.split(':')[0];
  const firstHextet = firstHextetStr ? parseInt(firstHextetStr, 16) : 0;
  if (!Number.isNaN(firstHextet)) {
    // fc00::/7 (Unique local address)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-local)
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (Multicast)
    if ((firstHextet & 0xff00) === 0xff00) return true;
    // fec0::/10 (Deprecated site-local)
    if ((firstHextet & 0xffc0) === 0xfec0) return true;
  }

  return false;
}

export function isDisallowedHostname(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return true;

  // Reject bare single-label hostnames (e.g., localhost, router, nas)
  if (!host.includes('.') && !host.includes(':')) {
    return true;
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.localdomain') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.lan') ||
    host.endsWith('.intranet')
  ) {
    return true;
  }

  // Numeric decimal / hex IPv4 obfuscations like 2130706433 or 0x7f000001
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    return true;
  }

  const v4 = parseIpv4(host);
  if (v4) {
    return isDisallowedIpv4(v4);
  }

  if (host.includes(':')) {
    return isDisallowedIpv6(host);
  }

  return false;
}

/**
 * Validates external HTTP / HTTPS URLs according to Jingkan TV rules:
 * - Only HTTP / HTTPS protocols
 * - No embedded username / password
 * - No localhost, loopback, private LAN, link-local, or special-use hosts
 */
export function validateExternalHttpUrl(rawInput: string): UrlValidationResult {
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

  if (isDisallowedHostname(parsed.hostname)) {
    return { valid: false, reason: 'local_or_private_host' };
  }

  return {
    valid: true,
    normalizedUrl: trimmed,
  };
}

/**
 * Sanitizes optional channel logo URLs.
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
