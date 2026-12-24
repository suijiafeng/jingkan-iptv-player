import assert from 'node:assert/strict';
import test from 'node:test';
import { createMediaRecoveryBudget, createPlaybackDeadline, nextRouteIndex, preferredRouteId } from './mediaRecovery';

const routes = ['a', 'b', 'c'].map((id) => ({ id, sourceId: 'source', url: `https://example.com/${id}` }));
const channel = { id: 'tv', identityKey: 'tv', name: 'TV', group: 'Live', routes };

test('remembers successful playback by channel and route ID across playlist reordering', () => {
  const history = [
    { channelId: 'other', routeId: 'c', playedAt: 2 },
    { channelId: 'tv', routeId: 'b', playedAt: 1 },
  ];
  assert.equal(preferredRouteId(channel, history), 'b');
  assert.equal(preferredRouteId({ ...channel, routes: [routes[2], routes[0], routes[1]] }, history), 'b');
  assert.equal(preferredRouteId({ ...channel, routes: [routes[2], routes[0]] }, history), 'c');
  assert.equal(preferredRouteId(channel, []), 'a');
});

test('failover wraps once and skips already failed addresses even under another route ID', () => {
  const [a, b, c] = routes;
  const withDuplicate = [...routes, { ...b, id: 'duplicate' }];
  const failed = new Set([b.url]);
  assert.equal(nextRouteIndex(withDuplicate, b.url, failed), 2);
  failed.add(c.url);
  assert.equal(nextRouteIndex(withDuplicate, c.url, failed), 0);
  failed.add(a.url);
  assert.equal(nextRouteIndex(withDuplicate, a.url, failed), -1);
  assert.equal(nextRouteIndex([a], a.url, new Set()), -1);
  assert.equal(nextRouteIndex([a], b.url, new Set()), -1);
});

test('short playback, buffering and seeks do not restart a failover round', () => {
  const budget = createMediaRecoveryBudget();
  for (let i = 0; i < 9; i++) assert.equal(budget.advance(1), false);
  budget.interrupt();
  assert.equal(budget.advance(1), false);
  assert.equal(budget.advance(60), false);
  for (let i = 0; i < 9; i++) assert.equal(budget.advance(1), false);
  assert.equal(budget.advance(1), true);
});

test('stable playback restores recovery attempts', () => {
  const budget = createMediaRecoveryBudget();
  assert.equal(budget.recover(0), 'recover');
  assert.equal(budget.recover(2_000), 'swap-audio-codec');
  for (let second = 0; second < 10; second++) budget.advance(1);
  assert.equal(budget.recover(12_000), 'recover');
});

test('interruptions and large position jumps do not restore recovery attempts', () => {
  const budget = createMediaRecoveryBudget();
  assert.equal(budget.recover(0), 'recover');
  for (let second = 0; second < 8; second++) budget.advance(1);
  budget.interrupt();
  budget.advance(300);
  budget.advance(1);
  assert.equal(budget.recover(12_000), 'swap-audio-codec');
  assert.equal(budget.recover(14_000), null);
});

test('timeout changes preserve elapsed time and repeated waiting events do not restart it', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  let failures = 0;
  const deadline = createPlaybackDeadline(() => { failures++; });
  deadline.start(8000);
  t.mock.timers.tick(3000);
  deadline.start(8000);
  deadline.resize(12000);
  t.mock.timers.tick(8999);
  assert.equal(failures, 0);
  t.mock.timers.tick(1);
  assert.equal(failures, 1);
  assert.equal(deadline.active, false);
  deadline.start(12000);
  t.mock.timers.tick(6000);
  deadline.resize(5000);
  t.mock.timers.tick(1);
  assert.equal(failures, 2);
});

test('changing timeout while paused leaves the watchdog stopped', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const deadline = createPlaybackDeadline(() => assert.fail('unexpected failover'));
  deadline.start(8000);
  deadline.clear();
  deadline.resize(5000);
  t.mock.timers.tick(10000);
  assert.equal(deadline.active, false);
});
