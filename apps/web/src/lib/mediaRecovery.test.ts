import assert from 'node:assert/strict';
import test from 'node:test';
import { updateRecentPlayback } from '../data/storage';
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

test('starting a new route moves the channel to the top without replacing a stable preference', () => {
  const other = { channelId: 'other', routeId: 'a', playedAt: 2 };
  const history = [other, { channelId: 'merged', routeId: 'b', playedAt: 1 }];
  const members = ['tv', 'merged'];
  const play = { channelId: 'tv', routeId: 'c', playedAt: 3 };
  const started = updateRecentPlayback(history, members, { ...play, phase: 'started' });
  assert.ok(started);
  assert.deepEqual(started, [{ channelId: 'tv', routeId: 'b', playedAt: 3 }, other]);
  assert.equal(preferredRouteId(channel, started), 'b');

  const stable = updateRecentPlayback(started, members, { ...play, phase: 'stable' });
  assert.ok(stable);
  assert.deepEqual(stable, [play, other]);
  assert.equal(preferredRouteId(channel, stable), 'c');
  assert.equal(updateRecentPlayback(stable, members, { ...play, phase: 'stable' }), null);
});

test('brief first playback records history only and late confirmations respect newer plays or deletion', () => {
  const play = { channelId: 'tv', routeId: 'b', playedAt: 1 };
  const started = updateRecentPlayback([], ['tv'], { ...play, phase: 'started' });
  assert.ok(started);
  assert.equal(started[0].routeId, undefined);
  assert.equal(preferredRouteId(channel, started), 'a');
  const newer = updateRecentPlayback(started, ['tv'], { ...play, phase: 'started', routeId: 'c', playedAt: 2 });
  assert.ok(newer);
  assert.equal(updateRecentPlayback(newer, ['tv'], { ...play, phase: 'stable' }), null);
  assert.equal(updateRecentPlayback([], ['tv'], { ...play, phase: 'stable' }), null);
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

test('static preview prefers HTTPS routes and skips HTTP-only routes during failover', () => {
  const mixed = {
    ...channel,
    routes: [
      { id: 'http-1', sourceId: 's', url: 'http://example.com/1.m3u8' },
      { id: 'https-1', sourceId: 's', url: 'https://example.com/2.m3u8' },
      { id: 'http-2', sourceId: 's', url: 'http://example.com/3.m3u8' },
      { id: 'https-2', sourceId: 's', url: 'https://example.com/4.m3u8' },
    ],
  };
  assert.equal(preferredRouteId(mixed, [], false), 'http-1');
  assert.equal(preferredRouteId(mixed, [], true), 'https-1');
  assert.equal(
    preferredRouteId(mixed, [{ channelId: 'tv', routeId: 'http-1', playedAt: 1 }], true),
    'https-1'
  );
  assert.equal(
    preferredRouteId(mixed, [{ channelId: 'tv', routeId: 'https-2', playedAt: 1 }], true),
    'https-2'
  );
  assert.equal(nextRouteIndex(mixed.routes, mixed.routes[1].url, new Set(), true), 3);
  assert.equal(
    nextRouteIndex(mixed.routes, mixed.routes[3].url, new Set([mixed.routes[1].url]), true),
    -1
  );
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
