import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isEditableKeyboardTarget,
  resolveAdjacentChannelIndex,
  resolvePlayerShortcutAction,
} from './keyboardShortcuts.ts';

test('resolvePlayerShortcutAction maps Space, M, and Arrow keys accurately', () => {
  assert.equal(resolvePlayerShortcutAction({ key: ' ', code: 'Space' }, null), 'toggle-play-pause');
  assert.equal(resolvePlayerShortcutAction({ key: 'm' }, null), 'toggle-mute');
  assert.equal(resolvePlayerShortcutAction({ key: 'M' }, null), 'toggle-mute');
  assert.equal(resolvePlayerShortcutAction({ key: 'ArrowUp' }, null), 'previous-channel');
  assert.equal(resolvePlayerShortcutAction({ key: 'ArrowLeft' }, null), 'previous-channel');
  assert.equal(resolvePlayerShortcutAction({ key: 'ArrowDown' }, null), 'next-channel');
  assert.equal(resolvePlayerShortcutAction({ key: 'ArrowRight' }, null), 'next-channel');
});

test('resolvePlayerShortcutAction ignores editable inputs, dialogs, modifiers, and key repeat on toggles', () => {
  assert.equal(resolvePlayerShortcutAction({ key: ' ', code: 'Space' }, { tagName: 'INPUT' }), null);
  assert.equal(resolvePlayerShortcutAction({ key: 'm' }, { tagName: 'TEXTAREA' }), null);
  assert.equal(resolvePlayerShortcutAction({ key: 'ArrowDown' }, { tagName: 'SELECT' }), null);
  assert.equal(resolvePlayerShortcutAction({ key: 'm' }, { isContentEditable: true }), null);
  assert.equal(
    resolvePlayerShortcutAction({ key: ' ', code: 'Space' }, { closest: () => ({}) }),
    null
  );
  assert.equal(resolvePlayerShortcutAction({ key: 'm', ctrlKey: true }, null), null);
  assert.equal(resolvePlayerShortcutAction({ key: 'm', metaKey: true }, null), null);
  assert.equal(resolvePlayerShortcutAction({ key: 'ArrowLeft', altKey: true }, null), null);
  assert.equal(resolvePlayerShortcutAction({ key: ' ', code: 'Space', repeat: true }, null), null);
  assert.equal(resolvePlayerShortcutAction({ key: 'm', repeat: true }, null), null);
  assert.equal(isEditableKeyboardTarget({ tagName: 'BUTTON' }), false);
});

test('player shortcuts leave button activation and settings radio groups alone', () => {
  const button = { tagName: 'BUTTON' };
  assert.equal(resolvePlayerShortcutAction({ key: ' ', code: 'Space' }, button), null);
  assert.equal(resolvePlayerShortcutAction({ key: 'm' }, button), 'toggle-mute');
  const radio = { ...button, closest: (selector: string) => selector.includes('[role="radiogroup"]') };
  assert.equal(resolvePlayerShortcutAction({ key: 'ArrowRight' }, radio), null);
});

test('resolveAdjacentChannelIndex wraps forward/backward and handles unselected state', () => {
  assert.equal(resolveAdjacentChannelIndex(0, -1, 1), -1);
  assert.equal(resolveAdjacentChannelIndex(5, -1, 1), 0);
  assert.equal(resolveAdjacentChannelIndex(5, -1, -1), 4);
  assert.equal(resolveAdjacentChannelIndex(5, 0, -1), 4);
  assert.equal(resolveAdjacentChannelIndex(5, 4, 1), 0);
  assert.equal(resolveAdjacentChannelIndex(5, 2, 1), 3);
  assert.equal(resolveAdjacentChannelIndex(5, 2, -1), 1);
});
