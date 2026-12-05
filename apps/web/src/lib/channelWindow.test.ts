import assert from 'node:assert/strict';
import test from 'node:test';
import { visibleChannelWindow } from './channelWindow';

test('renders a bounded window with extra rows around the viewport', () => {
  assert.deepEqual(visibleChannelWindow(10_000, -30_000, 600), { start: 492, end: 518 });
  assert.deepEqual(visibleChannelWindow(10_000, 800, 600), { start: 0, end: 8 });
  assert.deepEqual(visibleChannelWindow(10_000, -600_100, 600), { start: 9992, end: 10_000 });
});
