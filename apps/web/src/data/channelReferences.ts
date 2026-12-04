import { indexChannels } from '../domain/playlistParser';
import type { ChannelRecord, RecentEntry } from '../types';
import type { AppStorageData } from './storage';

export function projectRecentEntries(
  entries: readonly RecentEntry[],
  groupIds: ReadonlyMap<string, string>
): RecentEntry[] {
  const byGroup = new Map<string, RecentEntry>();
  for (const entry of entries) {
    const channelId = groupIds.get(entry.channelId);
    if (!channelId) continue;
    const current = byGroup.get(channelId);
    if (!current || current.playedAt < entry.playedAt) {
      byGroup.set(channelId, { ...entry, channelId });
    }
  }
  return Array.from(byGroup.values()).sort((left, right) => right.playedAt - left.playedAt);
}

/** Preserve references when an old representative is removed but its group survives. */
export function keepChannelReferences(
  previous: AppStorageData,
  channels: readonly ChannelRecord[]
): Pick<AppStorageData, 'favoriteIds' | 'recentEntries'> {
  const survivingIds = new Set(channels.map((channel) => channel.id));
  const survivingRoutes = new Set(channels.flatMap((channel) => channel.routes.map((route) => route.id)));
  const { groupIds, membersByGroup } = indexChannels(previous.sources, previous.channels);
  const fallbackByGroup = new Map<string, string>();
  for (const [groupId, members] of membersByGroup) {
    const fallback = members.find((id) => survivingIds.has(id));
    if (fallback) fallbackByGroup.set(groupId, fallback);
  }
  const destinations = new Map<string, string>();
  for (const [id, groupId] of groupIds) {
    const nextId = survivingIds.has(id) ? id : fallbackByGroup.get(groupId);
    if (nextId) destinations.set(id, nextId);
  }
  const favoriteIds = Array.from(new Set(previous.favoriteIds.flatMap((id) => {
    const nextId = destinations.get(id);
    return nextId ? [nextId] : [];
  })));
  const recentEntries = projectRecentEntries(previous.recentEntries, destinations).map((entry) =>
    entry.routeId && !survivingRoutes.has(entry.routeId) ? { ...entry, routeId: undefined } : entry
  );
  return { favoriteIds, recentEntries };
}
