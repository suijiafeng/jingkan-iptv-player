import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PLAYBACK_VOLUME,
  clampVolume,
  isAutoplayBlockedError,
  resolveRestoreVolume,
} from './audioPolicy.ts';

test('isAutoplayBlockedError identifies browser NotAllowedError and autoplay messages', () => {
  assert.equal(isAutoplayBlockedError({ name: 'NotAllowedError' }), true);
  assert.equal(
    isAutoplayBlockedError(
      new Error("play() failed because the user didn't interact with the document first.")
    ),
    true
  );
  assert.equal(isAutoplayBlockedError({ name: 'AbortError', message: 'aborted' }), false);
  assert.equal(isAutoplayBlockedError(null), false);
});

test('clampVolume and resolveRestoreVolume keep volume bounded and audible on unmute', () => {
  assert.equal(clampVolume(1.5), 1);
  assert.equal(clampVolume(-0.2), 0);
  assert.equal(clampVolume(Number.NaN), DEFAULT_PLAYBACK_VOLUME);
  assert.equal(resolveRestoreVolume(0), DEFAULT_PLAYBACK_VOLUME);
  assert.equal(resolveRestoreVolume(0.6), 0.6);
});
