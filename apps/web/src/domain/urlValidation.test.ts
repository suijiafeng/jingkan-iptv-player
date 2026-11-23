import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeOptionalLogoUrl,
  validateExternalHttpUrl,
} from './urlValidation';

test('accepts valid public HTTP and HTTPS URLs', () => {
  assert.equal(validateExternalHttpUrl('https://example.com/live/demo.m3u8').valid, true);
  assert.equal(validateExternalHttpUrl('http://stream.example.org:8080/ch1.m3u8?token=abc').valid, true);
});

test('rejects non-HTTP protocols', () => {
  assert.equal(validateExternalHttpUrl('rtsp://example.com/live').reason, 'unsupported_protocol');
  assert.equal(validateExternalHttpUrl('file:///etc/passwd').reason, 'unsupported_protocol');
  assert.equal(validateExternalHttpUrl('javascript:alert(1)').reason, 'unsupported_protocol');
});

test('rejects URLs containing username or password credentials', () => {
  assert.equal(
    validateExternalHttpUrl('https://user:secret@example.com/list.m3u').reason,
    'credentials_not_allowed'
  );
  assert.equal(
    validateExternalHttpUrl('https://tokenonly@example.com/list.m3u').reason,
    'credentials_not_allowed'
  );
});

test('rejects localhost, loopback, LAN, and special-use IP addresses', () => {
  const disallowed = [
    'http://localhost/list.m3u',
    'http://sub.localhost:8080/a.m3u',
    'http://127.0.0.1/live.m3u8',
    'http://127.5.6.7/live.m3u8',
    'http://0.0.0.0/live.m3u8',
    'http://10.0.0.1/live.m3u8',
    'http://172.16.0.5/live.m3u8',
    'http://172.31.255.254/live.m3u8',
    'http://192.168.1.10/iptv.m3u',
    'http://169.254.169.254/latest/meta-data',
    'http://100.64.0.1/test.m3u',
    'http://224.0.0.1/multicast',
    'http://[::1]/live.m3u8',
    'http://[fe80::1]/live.m3u8',
    'http://[fc00::1]/live.m3u8',
    'http://nas.local/tv.m3u',
    'http://router/tv.m3u',
  ];

  for (const url of disallowed) {
    const result = validateExternalHttpUrl(url);
    assert.equal(result.valid, false, `Expected ${url} to be rejected`);
    assert.equal(result.reason, 'local_or_private_host', `Unexpected reason for ${url}`);
  }
});

test('sanitizes optional logo URLs to null when invalid', () => {
  assert.equal(
    sanitizeOptionalLogoUrl('https://cdn.example.com/logo.png'),
    'https://cdn.example.com/logo.png'
  );
  assert.equal(sanitizeOptionalLogoUrl('http://192.168.1.1/logo.png'), null);
  assert.equal(sanitizeOptionalLogoUrl('not-a-url'), null);
  assert.equal(sanitizeOptionalLogoUrl(''), null);
});
