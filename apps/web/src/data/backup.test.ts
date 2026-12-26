import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackupPayload, parseAndValidateBackupJson } from './backup';
import {
  DEFAULT_NETWORK_PERMISSIONS,
  DEFAULT_PLAYBACK_PREFERENCES,
  clearAllStoredData,
  loadAppData,
  updateAppData,
} from './storage';
import type { ChannelRecord, PlaylistSource } from '../types';

test('a failed snapshot write keeps the prior library and settings together', () => {
  const oldSource = { id: 'old-source', name: 'Original source' };
  const oldChannel = { id: 'old-channel', name: 'Original channel' };
  const writes = new Map([
    ['jingkan_tv_sources_v1', JSON.stringify([oldSource])],
    ['jingkan_tv_channels_v1', JSON.stringify([oldChannel])],
    ['jingkan_tv_favorites_v1', JSON.stringify(['old-channel'])],
    ['jingkan_tv_lang_v1', JSON.stringify('en')],
  ]);
  const legacyStorage = new Map(writes);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let storageFull = true;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => writes.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (storageFull) throw new DOMException('Storage is full', 'QuotaExceededError');
        writes.set(key, value);
      },
      removeItem: (key: string) => writes.delete(key),
    },
  });
  try {
    const baseline = loadAppData();
    assert.deepEqual(baseline.sources, [oldSource]);
    assert.deepEqual(baseline.channels, [oldChannel]);
    assert.deepEqual(baseline.favoriteIds, ['old-channel']);
    assert.equal(baseline.language, 'en');

    const restore = () => updateAppData(() => ({
      sources: [],
      channels: [],
      favoriteIds: [],
      language: 'system',
    }));
    assert.equal(restore(), null);
    assert.deepEqual(writes, legacyStorage);
    assert.deepEqual(loadAppData(), baseline);

    storageFull = false;
    const restored = restore();
    assert.ok(restored);
    assert.equal(writes.size, 1);
    assert.deepEqual(loadAppData(), restored);
    assert.deepEqual(restored.channels, []);
    assert.equal(restored.language, 'system');

    storageFull = true;
    assert.equal(updateAppData(() => ({ language: 'en' })), null);
    assert.deepEqual(loadAppData(), restored);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('history and favorites preserve the channel snapshot and survive a new read', (context) => {
  const values = new Map<string, string>();
  const writes: string[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        writes.push(key);
        values.set(key, value);
      },
      removeItem: (key: string) => values.delete(key),
    },
  });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const initial = updateAppData(() => ({ channels: [], favoriteIds: ['before'] }));
  const libraryKey = writes[0];
  const saved = updateAppData(() => ({
    favoriteIds: ['after'],
    recentEntries: [{ channelId: 'after', playedAt: 1 }],
  }));
  assert.notEqual(writes[1], libraryKey);
  assert.equal(saved?.channels, initial?.channels);
  assert.deepEqual(loadAppData().favoriteIds, ['after']);
  assert.deepEqual(loadAppData().recentEntries, [{ channelId: 'after', playedAt: 1 }]);

  // A new library snapshot invalidates activity saved against the old one.
  updateAppData(() => ({ channels: [], favoriteIds: [], recentEntries: [] }));
  assert.equal(writes[2], libraryKey);
  assert.deepEqual(loadAppData().favoriteIds, []);
  assert.deepEqual(loadAppData().recentEntries, []);
});

test('clear works at quota and restores removed records if the final deletion fails', (context) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map([['unrelated', 'keep']]);
  let full = false;
  let blockRemoval = false;
  let writes = 0;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem(key: string, value: string) {
        writes++;
        if (full) throw new DOMException('Full', 'QuotaExceededError');
        values.set(key, value);
      },
      removeItem(key: string) {
        if (blockRemoval && key === 'jingkan_tv_channels_v1') throw new Error('Deletion denied');
        values.delete(key);
      },
    },
  });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  assert.ok(updateAppData(() => ({ channels: [], favoriteIds: ['before'] })));
  const saved = updateAppData(() => ({
    favoriteIds: ['after'], recentEntries: [{ channelId: 'after', playedAt: 1 }],
  }));
  blockRemoval = true;
  assert.equal(clearAllStoredData(), false);
  assert.deepEqual(loadAppData(), saved);

  full = true;
  blockRemoval = false;
  writes = 0;
  assert.equal(clearAllStoredData(), true);
  assert.deepEqual([...values], [['unrelated', 'keep']]);
  assert.deepEqual(loadAppData().recentEntries, []);
  values.set('jingkan_tv_favorites_v1', JSON.stringify(['legacy']));
  assert.equal(clearAllStoredData(), true);
  assert.deepEqual([...values], [['unrelated', 'keep']]);
  assert.equal(writes, 0);
});

test('backup excludes recent history, permissions, and UI language, and sanitizes invalid logos', () => {
  const sources: PlaylistSource[] = [
    {
      id: 'src_1',
      name: '家庭源',
      kind: 'url',
      url: 'https://example.com/list.m3u',
      enabled: true,
      encoding: 'UTF-8',
      channelCount: 1,
      routeCount: 1,
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  const channels: ChannelRecord[] = [
    {
      id: 'ch_1',
      identityKey: 'tvg:demo.cn',
      tvgId: 'Demo.cn',
      name: '示例台',
      group: '综合',
      logo: 'http://192.168.1.10/bad-logo.png', // Invalid private LAN logo URL
      routes: [
        {
          id: 'rt_1',
          sourceId: 'src_1',
          url: 'https://example.com/live/demo.m3u8',
          logo: 'ftp://invalid.example.com/logo.png',
        },
      ],
    },
  ];

  const payload = createBackupPayload({
    sources,
    channels,
    favoriteIds: ['ch_1'],
    preferences: {
      ...DEFAULT_PLAYBACK_PREFERENCES,
      audioOnlyDefault: true,
    },
  });

  // Verify excluded keys are not present in serialized backup
  const raw = payload as unknown as Record<string, unknown>;
  assert.equal('recent' in raw, false);
  assert.equal('permissions' in raw, false);
  assert.equal('language' in raw, false);

  // Invalid logos are sanitized to null while keeping channel & favorite
  assert.equal(payload.channels.length, 1);
  assert.equal(payload.channels[0].logo, null);
  assert.equal(payload.channels[0].routes[0].logo, null);
  assert.deepEqual(payload.favoriteIds, ['ch_1']);

  // Restore resets permissions to defaults and UI language to follow-system
  const restored = parseAndValidateBackupJson(JSON.stringify(payload));
  assert.equal(restored.sources.length, 1);
  assert.equal(restored.channels.length, 1);
  assert.deepEqual(restored.favoriteIds, ['ch_1']);
  assert.equal(restored.preferences.audioOnlyDefault, true);
  assert.deepEqual(restored.permissions, DEFAULT_NETWORK_PERMISSIONS);
  assert.equal(restored.language, 'system');
});

test('a failed read cannot migrate or overwrite the library', (context) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let writes = 0;
  let unreadable = true;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem() {
        if (unreadable) throw new Error('Read denied');
        return '{';
      },
      setItem() { writes++; },
      removeItem() { writes++; },
    },
  });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  for (unreadable of [true, false]) {
    assert.throws(loadAppData);
    assert.equal(updateAppData(() => ({ language: 'en' })), null);
    assert.equal(clearAllStoredData(), false);
    assert.equal(writes, 0);
  }
});

test('restore rejects malformed or ambiguous records before replacing local data', () => {
  const source = { id: 's', name: 'Source', kind: 'file', channelCount: 999 };
  const route = { id: 'r', sourceId: 's', url: 'https://example.com/play' };
  const channel = { id: 'c', name: 'Channel', routes: [route] };
  const parse = (sources: unknown[], channels: unknown[], favoriteIds: unknown[] = []) =>
    parseAndValidateBackupJson(JSON.stringify({ schemaVersion: 1, sources, channels, favoriteIds }));
  assert.throws(() => parse([{}], [{}]));
  assert.throws(() => parse([source, source], [channel]));
  assert.throws(() => parse([source], [channel, channel]));
  assert.throws(() => parse([source], [{ ...channel, routes: [route, route] }]));
  assert.throws(() => parse([], [channel]));
  assert.throws(() => parse([source], [channel], ['missing']));
  assert.equal(parse([source], [channel]).sources[0].channelCount, 1);
  assert.equal(parse([], []).channels.length, 0);
});

test('backup preserves LAN source and route URLs while keeping logos public-only and resetting permissions', () => {
  const sources: PlaylistSource[] = [
    {
      id: 'src_lan',
      name: '路由组播',
      kind: 'url',
      url: 'http://192.168.1.1:8080/iptv.m3u',
      enabled: true,
      encoding: 'UTF-8',
      channelCount: 1,
      routeCount: 1,
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  const channels: ChannelRecord[] = [
    {
      id: 'ch_lan',
      identityKey: 'src:src_lan:0:http://192.168.1.1:4022/udp/239.0.0.1:5000',
      name: '内网高清台',
      group: '家庭',
      logo: 'http://192.168.1.1/logo.png',
      routes: [
        {
          id: 'rt_lan',
          sourceId: 'src_lan',
          url: 'http://192.168.1.1:4022/udp/239.0.0.1:5000',
        },
      ],
    },
  ];

  const payload = createBackupPayload({
    sources,
    channels,
    favoriteIds: ['ch_lan'],
    preferences: DEFAULT_PLAYBACK_PREFERENCES,
  });
  assert.equal(payload.sources[0].url, 'http://192.168.1.1:8080/iptv.m3u');
  assert.equal(payload.channels[0].logo, null);
  assert.equal(payload.channels[0].routes[0].url, 'http://192.168.1.1:4022/udp/239.0.0.1:5000');

  const restored = parseAndValidateBackupJson(JSON.stringify(payload));
  assert.equal(restored.sources[0].url, 'http://192.168.1.1:8080/iptv.m3u');
  assert.equal(restored.channels[0].routes[0].url, 'http://192.168.1.1:4022/udp/239.0.0.1:5000');
  assert.equal(restored.permissions.allowPrivateNetworks, false);
});
