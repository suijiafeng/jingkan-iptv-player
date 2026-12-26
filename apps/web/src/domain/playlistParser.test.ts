import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PlaylistParseError,
  buildChannelsForSource,
  decodePlaylistBytes,
  indexChannels,
  isSingleChannelHlsManifest,
  mergeEnabledChannels,
  parsePlaylistText,
  splitTxtUrlAndLabel,
} from './playlistParser';
import type { ChannelRecord, PlaylistSource } from '../types';
import { keepChannelReferences, projectRecentEntries } from '../data/channelReferences';
import { DEFAULT_NETWORK_PERMISSIONS, DEFAULT_PLAYBACK_PREFERENCES } from '../data/storage';

test('preserves commas in EXTINF attributes and the full channel name', () => {
  const m3u = `#EXTM3U
#EXTINF:-1 tvg-id=News.cn group-title='News, Local',News, Local Edition
https://example.com/live/local.m3u8`;
  const [channel] = parsePlaylistText(m3u).channels;
  assert.equal(channel.name, 'News, Local Edition');
  assert.equal(channel.group, 'News, Local');
  assert.equal(channel.tvgId, 'News.cn');
});

test('merges M3U routes by verified iptv-org tvg-id or same-source station, never across dirty custom tvg-ids', () => {
  const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="Demo.cn@SD" tvg-quality="720p" group-title="综合",示例频道 SD
https://example.com/live/demo-sd.m3u8
#EXTINF:-1 tvg-id="Demo.cn@HD" tvg-quality="1080p" group-title="综合",示例频道 HD
https://example.com/live/demo-hd.m3u8
#EXTINF:-1 tvg-id="CCTV-1" group-title="央视" tvg-country="CN",CCTV1
https://example.com/live/cctv1-a.m3u8
#EXTINF:-1 tvg-id="CCTV-1" group-title="央视" tvg-country="CN",CCTV1
https://example.com/live/cctv1-b.m3u8
#EXTINF:-1 group-title="综合",无ID多线路
https://example.com/live/no-id-a.m3u8
#EXTINF:-1 group-title="综合",无ID多线路
https://example.com/live/no-id-b.m3u8
#EXTINF:-1 group-title="地方",无ID多线路
https://example.com/live/other-group.m3u8
#EXTINF:-1 tvg-id="1" group-title="影视",浙江钱江
https://example.com/live/zjqj.m3u8
#EXTINF:-1 tvg-id="1" group-title="影视",电影_丧尸片
https://example.com/live/zombie.m3u8
`;

  const preview = parsePlaylistText(m3u);
  assert.equal(preview.format, 'm3u');
  assert.equal(preview.channels.length, 6);
  assert.equal(preview.channels[0].tvgId, 'Demo.cn@SD');
  assert.equal(preview.channels[0].routes.length, 2);
  assert.equal(preview.channels[0].routes[0].quality, '720p');
  assert.equal(preview.channels[0].routes[1].quality, '1080p');
  assert.equal(preview.channels[1].name, 'CCTV1');
  assert.equal(preview.channels[1].routes.length, 2);
  assert.equal(preview.channels[2].name, '无ID多线路');
  assert.equal(preview.channels[2].group, '综合');
  assert.equal(preview.channels[2].routes.length, 2);
  assert.equal(preview.channels[3].group, '地方');
  assert.equal(preview.channels[3].routes.length, 1);
  assert.equal(preview.channels[4].name, '浙江钱江');
  assert.equal(preview.channels[4].routes.length, 1);
  assert.equal(preview.channels[5].name, '电影_丧尸片');
  assert.equal(preview.channels[5].routes.length, 1);
});

test('merges TXT multi-route entries (repeated lines and # inline routes) within the same genre', () => {
  const txt = `更新时间,#genre#
2026-12-01 12:00,https://example.com/live/timestamp.m3u8
央视频道,#genre#
CCTV1,https://example.com/live/cctv1-1.m3u8$主线路
CCTV1,https://example.com/live/cctv1-2.m3u8#https://example.com/live/cctv1-3.m3u8
地方频道,#genre#
CCTV1,https://example.com/live/regional.m3u8
`;
  const preview = parsePlaylistText(txt);
  assert.equal(preview.format, 'txt');
  assert.equal(preview.channels.length, 2);
  assert.equal(preview.channels[0].name, 'CCTV1');
  assert.equal(preview.channels[0].group, '央视');
  assert.equal(preview.channels[0].routes.length, 3);
  assert.equal(preview.channels[1].group, '地方频道');
  assert.equal(preview.channels[1].routes.length, 1);
});

test('parses TXT format and preserves $ inside URLs with ? or # query/fragment tokens', () => {
  const withoutToken = splitTxtUrlAndLabel('https://example.com/live/demo.m3u8$主线路');
  assert.equal(withoutToken.url, 'https://example.com/live/demo.m3u8');
  assert.equal(withoutToken.label, '主线路');

  const withQueryToken = splitTxtUrlAndLabel(
    'https://example.com/live/demo.m3u8?auth=abc$def'
  );
  assert.equal(withQueryToken.url, 'https://example.com/live/demo.m3u8?auth=abc$def');
  assert.equal(withQueryToken.label, undefined);

  const withFragment = splitTxtUrlAndLabel(
    'https://example.com/live/demo.m3u8#frag$note'
  );
  assert.equal(withFragment.url, 'https://example.com/live/demo.m3u8#frag$note');
  assert.equal(withFragment.label, undefined);

  const txt = `综合,#genre#
示例频道,https://example.com/live/demo.m3u8$高速线路
带令牌频道,https://example.com/live/tok.m3u8?k=1$2
`;
  const preview = parsePlaylistText(txt);
  assert.equal(preview.format, 'txt');
  assert.equal(preview.channels.length, 2);
  assert.equal(preview.channels[0].group, '综合');
  assert.equal(preview.channels[0].routes[0].label, '高速线路');
  assert.equal(preview.channels[1].routes[0].url, 'https://example.com/live/tok.m3u8?k=1$2');
});

test('rejects single-channel HLS media manifests', () => {
  const hlsManifest = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:6
#EXT-X-MEDIA-SEQUENCE:100
#EXTINF:6.000,
seg100.ts
#EXTINF:6.000,
seg101.ts
`;
  assert.equal(isSingleChannelHlsManifest(hlsManifest), true);
  assert.throws(
    () => parsePlaylistText(hlsManifest),
    (err: unknown) => err instanceof PlaylistParseError && err.code === 'HLS_MEDIA_PLAYLIST'
  );
});

test('skips private/LAN URLs by default and accepts them when allowPrivateNetwork is enabled', () => {
  const m3u = `#EXTM3U
#EXTINF:-1 group-title="综合",公网频道
https://example.com/live/ok.m3u8
#EXTINF:-1 group-title="综合",内网组播
http://192.168.1.1:4022/udp/239.0.0.1:5000
#EXTINF:-1 group-title="综合",相对路径内网
live/ch2.m3u8
#EXTINF:-1 group-title="综合",云元数据
http://169.254.169.254/latest/meta-data
#EXTINF:-1 group-title="综合",受限端口
http://192.168.1.1:6379/stream.m3u8
`;
  const defaultPreview = parsePlaylistText(m3u, {
    baseUrl: 'http://192.168.1.10:8080/iptv/list.m3u',
  });
  assert.equal(defaultPreview.channels.length, 1);
  assert.equal(defaultPreview.skippedInvalidUrls, 4);

  const lanPreview = parsePlaylistText(m3u, {
    baseUrl: 'http://192.168.1.10:8080/iptv/list.m3u',
    allowPrivateNetwork: true,
  });
  assert.deepEqual(
    lanPreview.channels.map((ch) => ch.routes[0].url),
    [
      'https://example.com/live/ok.m3u8',
      'http://192.168.1.1:4022/udp/239.0.0.1:5000',
      'http://192.168.1.10:8080/iptv/live/ch2.m3u8',
    ]
  );
  assert.equal(lanPreview.skippedInvalidUrls, 2);

  const txt = `家庭,#genre#\n客厅台,http://192.168.1.2:4022/rtp/239.1.1.1:5000\n`;
  assert.throws(() => parsePlaylistText(txt));
  const lanTxt = parsePlaylistText(txt, { allowPrivateNetwork: true });
  assert.equal(lanTxt.channels.length, 1);
  assert.equal(lanTxt.channels[0].routes[0].url, 'http://192.168.1.2:4022/rtp/239.1.1.1:5000');
});

test('resolves M3U track URLs from the downloaded playlist location', () => {
  const m3u = [
    '#EXTM3U',
    '#EXTINF:-1,Relative station',
    '../live/relative.m3u8',
    '#EXTINF:-1,Root station',
    '/streams/root.m3u8?key=example',
    '#EXTINF:-1,Absolute station',
    'https://example.net/live/absolute.m3u8',
    '#EXTINF:-1,Unsupported station',
    'file:///tmp/local.m3u8',
  ].join('\n');
  const preview = parsePlaylistText(m3u, {
    baseUrl: 'https://example.org/catalog/2026/channels.m3u',
  });
  assert.deepEqual(preview.channels.map((channel) => channel.routes[0].url), [
    'https://example.org/catalog/live/relative.m3u8',
    'https://example.org/streams/root.m3u8?key=example',
    'https://example.net/live/absolute.m3u8',
  ]);
  assert.equal(preview.skippedInvalidUrls, 1);
  assert.equal(parsePlaylistText(m3u).channels.length, 1);
});

test('decodes UTF-8 with BOM and GBK bytes accurately', () => {
  const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('#EXTM3U\n')]);
  const resUtf8 = decodePlaylistBytes(utf8Bom);
  assert.equal(resUtf8.encoding, 'UTF-8');
  assert.equal(resUtf8.text, '#EXTM3U\n');

  // GBK bytes for "综合" = 0xD7 0xDB 0xBA 0xCF
  const gbkBytes = new Uint8Array([0xd7, 0xdb, 0xba, 0xcf]);
  const resGbk = decodePlaylistBytes(gbkBytes);
  assert.equal(resGbk.encoding, 'GBK');
  assert.equal(resGbk.text, '综合');
});

test('cross-source merge respects enabled flag and merges by tvgId or exact URL only', () => {
  const sources: PlaylistSource[] = [
    {
      id: 's1',
      name: '源1',
      kind: 'url',
      enabled: true,
      encoding: 'UTF-8',
      channelCount: 1,
      routeCount: 1,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 's2',
      name: '源2',
      kind: 'file',
      enabled: true,
      encoding: 'UTF-8',
      channelCount: 1,
      routeCount: 1,
      createdAt: 2,
      updatedAt: 2,
    },
  ];
  const channels: ChannelRecord[] = [
    {
      id: 'c1',
      identityKey: 'tvg:demo.cn',
      tvgId: 'Demo.cn',
      name: '示范台',
      group: '综合',
      routes: [{ id: 'r1', sourceId: 's1', url: 'https://a.example.com/1.m3u8' }],
    },
    {
      id: 'c2',
      identityKey: 'tvg:demo.cn',
      tvgId: 'Demo.cn',
      name: '示范台 HD',
      group: '综合',
      routes: [{ id: 'r2', sourceId: 's2', url: 'https://b.example.com/2.m3u8' }],
    },
  ];

  const merged = mergeEnabledChannels(sources, channels);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].routes.length, 2);

  // Disabling s2 keeps only s1 route
  sources[1].enabled = false;
  const mergedOne = mergeEnabledChannels(sources, channels);
  assert.equal(mergedOne.length, 1);
  assert.equal(mergedOne[0].routes.length, 1);
});

function fixtureSource(id: string, enabled = true): PlaylistSource {
  return {
    id,
    name: id,
    kind: 'file',
    enabled,
    encoding: 'UTF-8',
    channelCount: 1,
    routeCount: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

const newsUrl = 'https://example.com/news.m3u8';
const newsHdUrl = 'https://example.com/news-hd.m3u8';
const sportsUrl = 'https://example.com/sports.m3u8';

test('refresh keeps legacy channel and route IDs after reordering channels and routes', () => {
  const first = parsePlaylistText(`News,${newsUrl}#${newsHdUrl}\nSports,${sportsUrl}`);
  const legacy = buildChannelsForSource('list', first).map((channel, index) => ({
    ...channel,
    id: `ch_list_${index}`,
    identityKey: `src:list:${index}:${channel.routes[0].url}`,
    routes: channel.routes.map((route, routeIndex) => ({
      ...route,
      id: `rt_list_${index}_${routeIndex}`,
    })),
  }));
  const reordered = parsePlaylistText(`Sports,${sportsUrl}\nNews,${newsHdUrl}#${newsUrl}`);
  const saved = buildChannelsForSource('list', reordered, legacy);
  assert.deepEqual(saved.map(({ id }) => id), ['ch_list_1', 'ch_list_0']);
  assert.deepEqual(saved[1].routes.map(({ id }) => id), ['rt_list_0_1', 'rt_list_0_0']);
});

test('a replaced station cannot inherit the channel ID at the same position', () => {
  const old = buildChannelsForSource('list', parsePlaylistText(`News,${newsUrl}`));
  const updated = buildChannelsForSource('list', parsePlaylistText(`Sports,${sportsUrl}`), old);
  assert.notEqual(updated[0].id, old[0].id);
});

test('a playlist splitting one old station into unrelated stations does not guess by row order', () => {
  const old = buildChannelsForSource('list', parsePlaylistText(`News,${newsUrl}#${newsHdUrl}`));
  const split = parsePlaylistText(`Sports,${newsUrl}\nMusic,${newsHdUrl}`);
  const updated = buildChannelsForSource('list', split, old);
  assert.equal(updated.length, 2);
  assert.ok(updated.every(({ id }) => id !== old[0].id));
});

test('shared URLs and verified IDs join all connected sources regardless of discovery order', () => {
  const byUrl = buildChannelsForSource('a', parsePlaylistText(`News,${newsUrl}`));
  const byId = buildChannelsForSource('b', parsePlaylistText(
    `#EXTM3U\n#EXTINF:-1 tvg-id="News.cn",News\n${newsHdUrl}`
  ));
  const bridge = buildChannelsForSource('c', parsePlaylistText(
    `#EXTM3U\n#EXTINF:-1 tvg-id="News.cn",News\n${newsUrl}`
  ));
  const sources = ['a', 'b', 'c'].map((id) => fixtureSource(id));
  const first = indexChannels(sources, [...byUrl, ...byId, ...bridge]);
  assert.equal(first.channels.length, 1);
  assert.deepEqual(first.channels[0].routes.map(({ url }) => url), [newsUrl, newsHdUrl]);
  assert.equal(first.visibleByMember.get(byId[0].id)?.id, byUrl[0].id);

  const disabled = indexChannels(
    [fixtureSource('a', false), fixtureSource('b'), fixtureSource('c', false)],
    [...byId, ...bridge, ...byUrl],
  );
  assert.deepEqual(disabled.channels.map(({ id, routes }) => [id, routes.map(({ url }) => url)]),
    [[byUrl[0].id, [newsHdUrl]]]);
  const entries = [
    { channelId: byId[0].id, playedAt: 3, routeId: byId[0].routes[0].id },
    { channelId: byUrl[0].id, playedAt: 2 },
  ];
  assert.deepEqual(projectRecentEntries(entries, disabled.groupIds), [
    { ...entries[0], channelId: byUrl[0].id },
  ]);

  const references = keepChannelReferences({
    sources,
    channels: [...byUrl, ...byId, ...bridge],
    favoriteIds: [byUrl[0].id, byId[0].id],
    recentEntries: entries,
    preferences: DEFAULT_PLAYBACK_PREFERENCES,
    permissions: DEFAULT_NETWORK_PERMISSIONS,
    language: 'system',
  }, byId);
  assert.deepEqual(references, {
    favoriteIds: [byId[0].id],
    recentEntries: [entries[0]],
  });
});

test('within one playlist a later recognized ID connects previously seen routes', () => {
  const text = `#EXTM3U
#EXTINF:-1,News
${newsUrl}
#EXTINF:-1 tvg-id="News.cn",News HD
${newsHdUrl}
#EXTINF:-1 tvg-id="News.cn",News
${newsUrl}
`;
  const preview = parsePlaylistText(text);
  assert.equal(preview.channels.length, 1);
  assert.equal(preview.channels[0].tvgId, 'News.cn');
  assert.deepEqual(preview.channels[0].routes.map(({ url }) => url), [newsUrl, newsHdUrl]);
});
