import { useEffect } from 'react';
import {
  resolvePlayerShortcutAction,
  type TargetElementLike,
} from '../lib/keyboardShortcuts';

interface UsePlayerShortcutsOptions {
  enabled: boolean;
  hasActiveChannel: boolean;
  canNavigateChannels: boolean;
  onTogglePlayPause: () => void;
  onToggleMute: () => void;
  onNavigateChannel: (direction: -1 | 1) => void;
}

export function usePlayerShortcuts({
  enabled,
  hasActiveChannel,
  canNavigateChannels,
  onTogglePlayPause,
  onToggleMute,
  onNavigateChannel,
}: UsePlayerShortcutsOptions) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const action = resolvePlayerShortcutAction(
        event,
        event.target as TargetElementLike | null
      );
      if (!action) return;

      if (action === 'toggle-play-pause') {
        if (!hasActiveChannel) return;
        event.preventDefault();
        onTogglePlayPause();
        return;
      }

      if (action === 'toggle-mute') {
        if (!hasActiveChannel) return;
        event.preventDefault();
        onToggleMute();
        return;
      }

      if (action === 'previous-channel' || action === 'next-channel') {
        if (!canNavigateChannels) return;
        event.preventDefault();
        onNavigateChannel(action === 'next-channel' ? 1 : -1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    enabled,
    hasActiveChannel,
    canNavigateChannels,
    onTogglePlayPause,
    onToggleMute,
    onNavigateChannel,
  ]);
}
