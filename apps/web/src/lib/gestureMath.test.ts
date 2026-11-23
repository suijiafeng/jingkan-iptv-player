import test from 'node:test';
import assert from 'node:assert/strict';
import { isDoubleTapPair } from './gestureMath';

test('isDoubleTapPair matches rapid taps within time and distance bounds', () => {
  assert.equal(
    isDoubleTapPair(
      { x: 180, y: 120, timestamp: 1000 },
      { x: 192, y: 128, timestamp: 1200 }
    ),
    true
  );

  // Too slow
  assert.equal(
    isDoubleTapPair(
      { x: 180, y: 120, timestamp: 1000 },
      { x: 182, y: 122, timestamp: 1400 }
    ),
    false
  );

  // Too far apart
  assert.equal(
    isDoubleTapPair(
      { x: 50, y: 50, timestamp: 1000 },
      { x: 250, y: 50, timestamp: 1150 }
    ),
    false
  );

  // Missing previous tap
  assert.equal(isDoubleTapPair(null, { x: 100, y: 100, timestamp: 1000 }), false);
});
