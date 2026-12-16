import assert from 'node:assert/strict';
import test from 'node:test';
import { dragFloatingBox, fitFloatingBox } from './floatingPlayer';

const bounds = { width: 800, height: 480 };
const box = { width: 320, right: 120, bottom: 90 };

test('fitting preserves valid offsets and clamps the player after a viewport change', () => {
  assert.deepEqual(fitFloatingBox(box, bounds), box);
  assert.deepEqual(fitFloatingBox(box, { width: 360, height: 198 }), {
    width: 320, right: 40, bottom: 18,
  });
  assert.deepEqual(fitFloatingBox({ width: 100, right: -1, bottom: -5 }, bounds), {
    width: 272, right: 0, bottom: 0,
  });
});

test('available width and height take priority over the minimum size', () => {
  assert.deepEqual(fitFloatingBox(box, { width: 240, height: 480 }), {
    width: 240, right: 0, bottom: 90,
  });
  const short = { width: 800, height: 126 };
  const fitted = { width: 224, right: 120, bottom: 0 };
  assert.deepEqual(fitFloatingBox(box, short), fitted);
  assert.deepEqual(dragFloatingBox(box, short, 'se', 400, 400), fitted);
  assert.deepEqual(fitFloatingBox(box, { width: 0, height: 0 }), {
    width: 0, right: 0, bottom: 0,
  });
});

test('moving follows pointer direction and stops at all four edges', () => {
  assert.deepEqual(dragFloatingBox(box, bounds, 'move', 24, 9), { width: 320, right: 96, bottom: 81 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'move', 1000, 1000), { width: 320, right: 0, bottom: 0 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'move', -1000, -1000), { width: 320, right: 480, bottom: 300 });
});

test('each corner resizes at 16:9 while keeping its opposite corner fixed', () => {
  assert.deepEqual(dragFloatingBox(box, bounds, 'nw', -80, -45), { width: 400, right: 120, bottom: 90 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'ne', 80, -45), { width: 400, right: 40, bottom: 90 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'sw', -80, 45), { width: 400, right: 120, bottom: 45 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'se', 80, 45), { width: 400, right: 40, bottom: 45 });
});

test('corner resizing projects both pointer axes onto the diagonal', () => {
  assert.deepEqual(dragFloatingBox(box, bounds, 'se', -9, 16), box);
  assert.ok(dragFloatingBox(box, bounds, 'nw', 0, -40).width > box.width);
  assert.ok(dragFloatingBox(box, bounds, 'sw', 40, 0).width < box.width);
});

test('resizing stops at the minimum or the first edge without shifting the anchor', () => {
  assert.deepEqual(dragFloatingBox(box, bounds, 'se', -500, -500), { width: 272, right: 168, bottom: 117 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'nw', -1000, -1000), { width: 680, right: 120, bottom: 90 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'ne', 1000, -1000), { width: 440, right: 0, bottom: 90 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'sw', -1000, 1000), { width: 480, right: 120, bottom: 0 });
  assert.deepEqual(dragFloatingBox(box, bounds, 'se', 1000, 1000), { width: 440, right: 0, bottom: 22.5 });
});
