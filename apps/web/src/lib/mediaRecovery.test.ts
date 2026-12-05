import assert from 'node:assert/strict';
import test from 'node:test';
import { createMediaRecoveryBudget } from './mediaRecovery';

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
