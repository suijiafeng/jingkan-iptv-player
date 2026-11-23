import test from 'node:test';
import assert from 'node:assert/strict';
import { formatByteSize, formatMediaClock } from './formatters';
import {
  inferLanguageAndCountryFromTvgId,
  inferQualityFromText,
  normalizeCategoryGroup,
} from '../domain/channelMetadata';

test('formatMediaClock formats seconds into MM:SS and H:MM:SS safely', () => {
  assert.equal(formatMediaClock(0), '00:00');
  assert.equal(formatMediaClock(65), '01:05');
  assert.equal(formatMediaClock(3661), '1:01:01');
  assert.equal(formatMediaClock(NaN), '00:00');
  assert.equal(formatMediaClock(-10), '00:00');
});

test('formatByteSize formats KiB and MiB accurately', () => {
  assert.equal(formatByteSize(2048), '2.0 KiB');
  assert.equal(formatByteSize(2 * 1024 * 1024), '2.00 MiB');
});

test('channelMetadata normalizes built-in categories and infers quality/country/language', () => {
  assert.equal(normalizeCategoryGroup('Documentary'), '纪录片');
  assert.equal(normalizeCategoryGroup('客厅自建 4K'), '客厅自建 4K');
  assert.equal(normalizeCategoryGroup(''), '未分组');

  assert.equal(inferQualityFromText('CCTV-1 FHD 直播'), '1080p');
  assert.equal(inferQualityFromText('体育 UHD'), '4K');

  assert.deepEqual(inferLanguageAndCountryFromTvgId('NHK.jp', 'NHK'), {
    country: 'JP',
    language: 'ja',
  });
  assert.deepEqual(inferLanguageAndCountryFromTvgId(undefined, '综合示范台'), {
    country: undefined,
    language: 'zh',
  });
});
