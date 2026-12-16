/**
 * Pure keyboard shortcut matching and channel-zapping index math for the video player.
 */

export type PlayerShortcutAction =
  | 'toggle-play-pause'
  | 'toggle-mute'
  | 'previous-channel'
  | 'next-channel';

export interface KeyboardEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
}

export interface TargetElementLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isEditableKeyboardTarget(target: TargetElementLike | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  if (typeof target.tagName === 'string' && EDITABLE_TAGS.has(target.tagName.toUpperCase())) {
    return true;
  }
  if (typeof target.closest === 'function') {
    if (target.closest('[contenteditable="true"], [role="dialog"], [role="menu"], [role="radiogroup"]')) {
      return true;
    }
  }
  return false;
}

export function resolvePlayerShortcutAction(
  event: KeyboardEventLike,
  target: TargetElementLike | null | undefined
): PlayerShortcutAction | null {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  if (isEditableKeyboardTarget(target)) {
    return null;
  }

  if (event.code === 'Space' || event.key === ' ') {
    // Let the browser activate the focused control, including Retry and Close.
    return event.repeat || target?.tagName?.toUpperCase() === 'BUTTON' ? null : 'toggle-play-pause';
  }

  if (event.key.toLowerCase() === 'm') {
    return event.repeat ? null : 'toggle-mute';
  }

  if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    return 'previous-channel';
  }

  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    return 'next-channel';
  }

  return null;
}

export function resolveAdjacentChannelIndex(
  totalChannels: number,
  currentIndex: number,
  direction: -1 | 1
): number {
  if (totalChannels <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= totalChannels) {
    return direction === 1 ? 0 : totalChannels - 1;
  }
  return (currentIndex + direction + totalChannels) % totalChannels;
}
