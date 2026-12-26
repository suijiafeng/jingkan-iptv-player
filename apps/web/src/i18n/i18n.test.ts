import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLocalRegion,
  formatRelativeTime,
  resolveLocale,
  t,
  translateCategory,
  translateCountry,
  translateLanguage,
} from './core';
import { parsePlaylistText, PlaylistParseError } from '../domain/playlistParser';
import { playlistFetchMessage, playlistParseMessage } from './playlistErrors';
import { EN_MESSAGES } from './en';

test('resolves follow-system locale properly', () => {
  assert.equal(resolveLocale('system', 'zh-CN'), 'zh-CN');
  assert.equal(resolveLocale('system', 'zh-Hans-SG'), 'zh-CN');
  assert.equal(resolveLocale('system', 'en-US'), 'en');
  assert.equal(resolveLocale('system', 'ja-JP'), 'en');
  assert.equal(resolveLocale('zh-CN', 'en-US'), 'zh-CN');
  assert.equal(resolveLocale('en', 'zh-CN'), 'en');
});

test('formats placeholders and English singular/plural accurately', () => {
  assert.equal(t('zh-CN', '共 {count} 个频道', { count: 1 }), '共 1 个频道');
  assert.equal(t('en', '共 {count} 个频道', { count: 1 }), '1 channel');
  assert.equal(t('en', '共 {count} 个频道', { count: 5 }), '5 channels');
  assert.equal(t('en', '{count} 条线路', { count: 1 }), '1 route');
  assert.equal(t('en', '{count} 条线路', { count: 3 }), '3 routes');
});

test('localizes the import summary and warnings in both languages', () => {
  assert.equal(t('zh-CN', '合并后 {count} 个频道', { count: 86 }), '合并后 86 个频道');
  assert.equal(t('en', '合并后 {count} 个频道', { count: 1 }), '1 channel after merging');
  assert.equal(t('en', '合并后 {count} 个频道', { count: '1,234' }), '1,234 channels after merging');
  assert.equal(t('en', '{count} 个分组', { count: 1 }), '1 group');
  assert.equal(t('en', '{count} 个分组', { count: 12 }), '12 groups');
  assert.equal(t('zh-CN', '已忽略 {count} 行无法识别的内容', { count: 2 }), '已忽略 2 行无法识别的内容');
  assert.equal(t('en', '已忽略 {count} 行无法识别的内容', { count: 2 }), 'Ignored 2 unrecognized lines');
  assert.match(t('en', '已跳过 {count} 个无效或受限地址', { count: 1 }), /1 invalid or restricted URL\b/);
});

test('translates built-in categories only at render time and preserves custom groups', () => {
  assert.equal(translateCategory('zh-CN', '综合'), '综合');
  assert.equal(translateCategory('en', '综合'), 'General');
  assert.equal(translateCategory('en', '纪录片'), 'Documentary');
  // Custom group name must remain untouched
  assert.equal(translateCategory('en', '客厅精选 4K'), '客厅精选 4K');
});

test('provides static fallbacks for country, language, relative dates, and local region', () => {
  assert.equal(translateCountry('en', 'CN'), 'China');
  assert.equal(translateCountry('zh-CN', 'JP'), '日本');
  assert.equal(translateLanguage('en', 'zh'), 'Chinese');
  assert.equal(translateLanguage('zh-CN', 'en'), '英语');

  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime('zh-CN', now - 15_000, now), '刚刚');
  assert.equal(formatRelativeTime('en', now - 15_000, now), 'Just now');
  assert.equal(formatRelativeTime('en', now - 2 * 3600_000, now), '2 hr ago');

  const region = detectLocalRegion('en', 'zh-CN', 'Asia/Shanghai');
  assert.equal(region.regionCode, 'CN');
  assert.equal(region.regionLabel, 'China');
});

test('all English translation entries keep matching placeholder variables', () => {
  const extractVars = (str: string) => {
    const vars = new Set<string>();
    const stripped = str.replace(
      /\{(\w+),\s*plural,\s*one\s*\{[^}]*\}\s*other\s*\{[^}]*\}\}/g,
      (_m, name: string) => {
        vars.add(name);
        return '';
      }
    );
    for (const m of stripped.matchAll(/\{(\w+)\}/g)) {
      vars.add(m[1]);
    }
    return vars;
  };
  for (const [zhKey, enVal] of Object.entries(EN_MESSAGES)) {
    const zhVars = extractVars(zhKey);
    const enVars = extractVars(enVal);
    assert.deepEqual(enVars, zhVars, `Placeholder mismatch for key: ${zhKey}`);
  }
});

test('playlist parser and fetch errors are translated in the selected language', () => {
  assert.throws(() => parsePlaylistText('invalid playlist'), (error) => {
    assert.ok(error instanceof PlaylistParseError);
    const { key, params } = playlistParseMessage(error.code);
    assert.equal(t('zh-CN', key, params), error.message);
    assert.match(t('en', key, params), /No valid HTTP\/HTTPS channels/);
    return true;
  });
  const errors = [
    ...(['EMPTY_CONTENT', 'TOO_LARGE', 'TOO_MANY_ENTRIES', 'HLS_MEDIA_PLAYLIST'] as const).map(playlistParseMessage),
    ...['PRIVATE_NETWORK_DISABLED', 'PRIVATE_UPSTREAM_ADDRESS_DISABLED', 'INVALID_URL', 'TOO_LARGE', 'EMPTY_BODY', 'INVALID_UPSTREAM_ADDRESS', 'INVALID_REDIRECT_URL',
      'TIMEOUT', 'FETCH_FAILED', 'RATE_LIMITED', 'UPSTREAM_ERROR', undefined].map(code => playlistFetchMessage(code, 404, 502)),
  ];
  for (const { key, params } of errors) {
    assert.ok(Object.hasOwn(EN_MESSAGES, key), key);
    assert.doesNotMatch(t('en', key, params), /[\p{Script=Han}{}]/u);
  }
  const upstream = playlistFetchMessage('UPSTREAM_ERROR', 404, 502);
  assert.equal(t('en', upstream.key, upstream.params), 'The remote server returned HTTP 404.');
});
