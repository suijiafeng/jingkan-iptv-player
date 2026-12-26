import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStreamProxyPath,
  isExplicitHlsUrl,
  isHlsManifestResponse,
  isHttpOnlyChannel,
  isHttpOnlyStreamUrl,
  rewriteHlsManifestForProxy,
  shouldPreferHlsPlayback,
  shouldProxyStreamUrl,
} from './streamProxy';

test('shouldProxyStreamUrl detects HTTP streams on HTTPS pages to prevent Mixed Content', () => {
  assert.equal(
    shouldProxyStreamUrl(
      'http://l.cztvcloud.com/channels/lantian/SXwencheng1/720p.m3u8',
      'https:'
    ),
    true
  );
  assert.equal(
    shouldProxyStreamUrl('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 'https:'),
    false
  );
  assert.equal(
    shouldProxyStreamUrl(
      'http://l.cztvcloud.com/channels/lantian/SXwencheng1/720p.m3u8',
      'http:'
    ),
    false
  );
  assert.equal(
    shouldProxyStreamUrl('/api/stream-proxy?url=http%3A%2F%2Fexample.com%2Fa.m3u8', 'https:'),
    false
  );
});

test('rewriteHlsManifestForProxy rewrites relative, root-relative, absolute, and tag URI attributes', () => {
  const base = 'http://l.cztvcloud.com/channels/lantian/SXwencheng1/720p.m3u8?token=abc';
  const manifest = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-KEY:METHOD=AES-128,URI="keys/enc.key?id=1",IV=0x1234',
    '#EXT-X-MAP:URI="/init/header.mp4"',
    '#EXTINF:6.0,',
    'seg_001.ts?sig=xyz',
    '#EXTINF:6.0,',
    'http://cdn.cztvcloud.com/live/seg_002.ts',
    '#EXTINF:6.0,',
    'http://127.0.0.1/blocked.ts',
  ].join('\n');

  const rewritten = rewriteHlsManifestForProxy(manifest, base);

  assert.ok(
    rewritten.includes(
      `URI="${buildStreamProxyPath('http://l.cztvcloud.com/channels/lantian/SXwencheng1/keys/enc.key?id=1')}"`
    )
  );
  assert.ok(
    rewritten.includes(
      `URI="${buildStreamProxyPath('http://l.cztvcloud.com/init/header.mp4')}"`
    )
  );
  assert.ok(
    rewritten.includes(
      buildStreamProxyPath(
        'http://l.cztvcloud.com/channels/lantian/SXwencheng1/seg_001.ts?sig=xyz'
      )
    )
  );
  assert.ok(
    rewritten.includes(buildStreamProxyPath('http://cdn.cztvcloud.com/live/seg_002.ts'))
  );
  // Private/loopback URI must NOT be wrapped into the proxy
  assert.ok(
    !rewritten.includes(buildStreamProxyPath('http://127.0.0.1/blocked.ts'))
  );
});

test('buildStreamProxyPath and rewriteHlsManifestForProxy propagate allowPrivate=1 for LAN streams while still rejecting metadata and blocked ports', () => {
  assert.equal(
    buildStreamProxyPath('http://192.168.1.1:4022/live/ch1.m3u8', false),
    '/api/stream-proxy?url=http%3A%2F%2F192.168.1.1%3A4022%2Flive%2Fch1.m3u8'
  );
  assert.equal(
    buildStreamProxyPath('http://192.168.1.1:4022/live/ch1.m3u8', true),
    '/api/stream-proxy?url=http%3A%2F%2F192.168.1.1%3A4022%2Flive%2Fch1.m3u8&allowPrivate=1'
  );

  const base = 'http://192.168.1.1:4022/live/ch1.m3u8';
  const manifest = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-KEY:METHOD=AES-128,URI="keys/lan.key"',
    '#EXT-X-MAP:URI="/init/head.mp4"',
    '#EXTINF:6.0,',
    'seg_001.ts',
    '#EXTINF:6.0,',
    'http://nas.local:8080/live/seg_002.ts',
    '#EXTINF:6.0,',
    'http://169.254.169.254/latest/meta-data',
    '#EXTINF:6.0,',
    'http://192.168.1.1:6379/secret.ts',
  ].join('\n');

  const rewritten = rewriteHlsManifestForProxy(manifest, base, true);

  assert.ok(
    rewritten.includes(
      `URI="${buildStreamProxyPath('http://192.168.1.1:4022/live/keys/lan.key', true)}"`
    )
  );
  assert.ok(
    rewritten.includes(
      `URI="${buildStreamProxyPath('http://192.168.1.1:4022/init/head.mp4', true)}"`
    )
  );
  assert.ok(
    rewritten.includes(
      buildStreamProxyPath('http://192.168.1.1:4022/live/seg_001.ts', true)
    )
  );
  assert.ok(
    rewritten.includes(
      buildStreamProxyPath('http://nas.local:8080/live/seg_002.ts', true)
    )
  );
  assert.ok(
    !rewritten.includes(
      buildStreamProxyPath('http://169.254.169.254/latest/meta-data', true)
    )
  );
  assert.ok(
    !rewritten.includes(
      buildStreamProxyPath('http://192.168.1.1:6379/secret.ts', true)
    )
  );
});

test('isHlsManifestResponse identifies playlists by MIME type, #EXTM3U header, or .m3u8 path', () => {
  assert.equal(
    isHlsManifestResponse(
      'application/vnd.apple.mpegurl',
      'http://example.com/stream'
    ),
    true
  );
  assert.equal(
    isHlsManifestResponse('text/plain', 'http://example.com/live', '#EXTM3U\n#EXT-X-VERSION:3'),
    true
  );
  assert.equal(
    isHlsManifestResponse(
      'application/octet-stream',
      'http://l.cztvcloud.com/channels/lantian/SXwencheng1/720p.m3u8'
    ),
    true
  );
  assert.equal(
    isHlsManifestResponse('video/mp2t', 'http://example.com/seg_001.ts'),
    false
  );
  assert.equal(
    isHlsManifestResponse('application/octet-stream', 'http://example.com/live/101', '\uFEFF  #extm3u\n#EXTINF:5,'),
    true
  );
});

test('shouldPreferHlsPlayback covers extensionless live endpoints while skipping progressive files', () => {
  assert.equal(shouldPreferHlsPlayback('https://example.com/live/cctv1'), true);
  assert.equal(shouldPreferHlsPlayback('https://example.com/play?id=101'), true);
  assert.equal(shouldPreferHlsPlayback('https://example.com/stream.m3u8?token=1'), true);
  assert.equal(isExplicitHlsUrl('https://example.com/live/cctv1'), false);
  assert.equal(isExplicitHlsUrl('https://example.com/stream.m3u8?token=1'), true);
  assert.equal(shouldPreferHlsPlayback('https://example.com/video.mp4'), false);
  assert.equal(shouldPreferHlsPlayback('https://example.com/audio.mp3'), false);
  assert.equal(shouldPreferHlsPlayback('https://example.com/raw.ts'), false);
});

test('isHttpOnlyStreamUrl and isHttpOnlyChannel identify HTTP-only channels for static preview', () => {
  assert.equal(isHttpOnlyStreamUrl('http://example.com/live.m3u8'), true);
  assert.equal(isHttpOnlyStreamUrl('HTTP://example.com/live.m3u8'), true);
  assert.equal(isHttpOnlyStreamUrl('https://example.com/live.m3u8'), false);

  assert.equal(
    isHttpOnlyChannel([{ url: 'http://a.example.com/1.m3u8' }, { url: 'http://b.example.com/2.m3u8' }]),
    true
  );
  assert.equal(
    isHttpOnlyChannel([{ url: 'http://a.example.com/1.m3u8' }, { url: 'https://b.example.com/2.m3u8' }]),
    false
  );
  assert.equal(isHttpOnlyChannel([]), false);
});
