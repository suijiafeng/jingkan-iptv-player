import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackupPayload, parseAndValidateBackupJson } from './backup';
import { DEFAULT_NETWORK_PERMISSIONS, DEFAULT_PLAYBACK_PREFERENCES } from './storage';
import type { ChannelRecord, PlaylistSource } from '../types';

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
