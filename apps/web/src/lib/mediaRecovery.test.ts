import assert from 'node:assert/strict';
import test from 'node:test';
import { createMediaRecoveryBudget, createPlaybackDeadline } from './mediaRecovery';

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
