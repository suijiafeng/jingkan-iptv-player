import { useCallback, useEffect, useMemo } from 'react';
import type {
  ParsedPlaylistPreview,
  PlaylistSource,
  ProbeResult,
  SourceKind,
} from '../types';
import {
  buildChannelsForSource,
  indexChannels,
  parsePlaylistText,
} from '../domain/playlistParser';
import { SAMPLE_M3U_CONTENT, SAMPLE_M3U_NAME } from '../domain/samplePlaylists';
import {
  pushRecentEntry,
  updateAppData,
  type AppStorageData,
} from '../data/storage';
import { keepChannelReferences, projectRecentEntries } from '../data/channelReferences';

export type CommitData = (update: Parameters<typeof updateAppData>[0]) => boolean;

export interface ImportCommitPayload {
  editingSourceId?: string;
  expectedUpdatedAt?: number;
  name: string;
  kind: SourceKind;
  url?: string;
  fileName?: string;
  preview: ParsedPlaylistPreview;
}

export function useAppLibrary(data: AppStorageData, commitLibrary: CommitData) {
  const { sources, channels: rawChannels, favoriteIds, recentEntries: savedRecentEntries } = data;

  // Optional ?autostart=1 helper for direct populated-workspace testing
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('autostart') !== '1') return;

    const preview = parsePlaylistText(SAMPLE_M3U_CONTENT, {
      encoding: 'UTF-8',
      autoCompleteLanguage: true,
    });
    const sourceId = `src_${Date.now()}`;
    const timestamp = Date.now();

    const sampleSource: PlaylistSource = {
      id: sourceId,
      name: SAMPLE_M3U_NAME,
      kind: 'file',
      fileName: 'sample.m3u',
      enabled: true,
      encoding: preview.encoding,
      channelCount: preview.channels.length,
      routeCount: preview.totalRoutes,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const sampleChannels = buildChannelsForSource(sourceId, preview);

    commitLibrary((previous) =>
      previous.sources.length === 0 ? { sources: [sampleSource], channels: sampleChannels } : null
    );
  }, [commitLibrary]);

  const sourcesById = useMemo(() => {
    const lookup = new Map<string, PlaylistSource>();
    for (const source of sources) {
      lookup.set(source.id, source);
    }
    return lookup;
  }, [sources]);

  const catalog = useMemo(
    () => indexChannels(sources, rawChannels),
    [sources, rawChannels]
  );

  const favoriteIdSet = useMemo(() => new Set(favoriteIds.flatMap((id) => {
    const groupId = catalog.groupIds.get(id);
    return groupId ? [groupId] : [];
  })), [favoriteIds, catalog]);
  const recentEntries = useMemo(
    () => projectRecentEntries(savedRecentEntries, catalog.groupIds),
    [savedRecentEntries, catalog]
  );

  const recordRecentPlayback = useCallback((channelId: string, routeId: string) => {
    const group = catalog.visibleByMember.get(channelId);
    const route = group?.routes.find((item) => item.id === routeId);
    if (!group || !route) return;
    const members = new Set(group.memberIds);
    commitLibrary((previous) => {
      if (!previous.sources.some((source) => source.id === route.sourceId && source.enabled)) return null;
      const remaining = previous.recentEntries.filter((entry) => !members.has(entry.channelId));
      return { recentEntries: pushRecentEntry(remaining, group.id, routeId) };
    });
  }, [catalog, commitLibrary]);

  const removeRecentPlayback = useCallback((channelId: string) => {
    const members = new Set(catalog.membersByGroup.get(channelId) ?? [channelId]);
    commitLibrary((previous) => ({
      recentEntries: previous.recentEntries.filter((entry) => !members.has(entry.channelId)),
    }));
  }, [catalog, commitLibrary]);

  const clearRecentPlayback = useCallback(() => {
    commitLibrary(() => ({ recentEntries: [] }));
  }, [commitLibrary]);

  const toggleFavoriteChannel = useCallback((channelId: string) => {
    const members = new Set(catalog.membersByGroup.get(channelId) ?? [channelId]);
    commitLibrary(({ favoriteIds: previous }) => ({
      favoriteIds: previous.some((id) => members.has(id))
        ? previous.filter((id) => !members.has(id))
        : [channelId, ...previous],
    }));
  }, [catalog, commitLibrary]);

  const commitImportedSource = useCallback(
    (payload: ImportCommitPayload) => {
      let stale = false;
      const saved = commitLibrary((previous) => {
        const { sources, channels } = previous;
        const timestamp = Math.max(Date.now(), (payload.expectedUpdatedAt ?? 0) + 1);
        const sourceId =
          payload.editingSourceId ??
          `src_${timestamp}_${Math.random().toString(36).slice(2, 7)}`;
        if (payload.editingSourceId && !sources.some((source) => source.id === sourceId && source.updatedAt === payload.expectedUpdatedAt)) {
          stale = true;
          return null;
        }

        const details = {
          name: payload.name,
          kind: payload.kind,
          url: payload.url,
          fileName: payload.fileName,
          encoding: payload.preview.encoding,
          channelCount: payload.preview.channels.length,
          routeCount: payload.preview.totalRoutes,
          updatedAt: timestamp,
        };
        const updatedSources = payload.editingSourceId
          ? sources.map((source) =>
              source.id === sourceId ? { ...source, ...details, lastCheckedAt: undefined, healthSummary: undefined } : source
            )
          : [...sources, { ...details, id: sourceId, enabled: true, createdAt: timestamp }];

        const replacedChannels = channels.filter(
          (channel) => channel.routes.every((route) => route.sourceId === sourceId)
        );
        const preservedChannels = channels.flatMap((channel) => {
          const routes = channel.routes.filter((route) => route.sourceId !== sourceId);
          return routes.length ? [{ ...channel, routes }] : [];
        });
        const updatedChannels = [
          ...preservedChannels,
          ...buildChannelsForSource(sourceId, payload.preview, replacedChannels),
        ];
        return {
          ...keepChannelReferences(previous, updatedChannels),
          sources: updatedSources,
          channels: updatedChannels,
        };
      });
      return saved ? 'saved' : stale ? 'stale' : 'failed';
    },
    [commitLibrary]
  );

  const toggleSourceEnabled = useCallback((sourceId: string) => {
    commitLibrary(({ sources }) => ({
      sources: sources.map((source) =>
        source.id === sourceId ? { ...source, enabled: !source.enabled } : source
      ),
    }));
  }, [commitLibrary]);

  const removeSource = useCallback((sourceId: string) => {
    commitLibrary((previous) => {
      const channels = previous.channels
        .map((channel) => ({
          ...channel,
          routes: channel.routes.filter((route) => route.sourceId !== sourceId),
        }))
        .filter((channel) => channel.routes.length > 0);
      return {
        ...keepChannelReferences(previous, channels),
        sources: previous.sources.filter((source) => source.id !== sourceId),
        channels,
      };
    });
  }, [commitLibrary]);

  const applyProbeResults = useCallback(
    (checkedSource: PlaylistSource, results: ProbeResult[]) => {
      const probeByUrl = new Map<string, ProbeResult>();
      for (const result of results) {
        probeByUrl.set(result.url, result);
      }

      const reachableResults = results.filter((result) => result.ok);
      const averageLatencyMs =
        reachableResults.length > 0
          ? Math.round(
              reachableResults.reduce((sum, item) => sum + (item.latencyMs ?? 0), 0) /
                reachableResults.length
            )
          : undefined;

      commitLibrary(({ sources, channels, permissions }) => {
        if (!permissions.allowPlaylistNetwork || !sources.some((source) =>
          source.id === checkedSource.id && source.updatedAt === checkedSource.updatedAt)) return null;
        return {
          channels: channels.map((channel) => ({
            ...channel,
            routes: channel.routes.map((route) =>
              route.sourceId === checkedSource.id && probeByUrl.has(route.url)
                ? { ...route, lastProbe: probeByUrl.get(route.url) }
                : route
            ),
          })),
          sources: sources.map((source) =>
            source.id === checkedSource.id
              ? {
                  ...source,
                  lastCheckedAt: Date.now(),
                  healthSummary: {
                    checked: results.length,
                    reachable: reachableResults.length,
                    avgLatencyMs: averageLatencyMs,
                  },
                }
              : source
          ),
        };
      });
    },
    [commitLibrary]
  );

  const replaceLibraryFromBackup = useCallback(
    (restored: Omit<AppStorageData, 'recentEntries'>) =>
      commitLibrary(() => ({ ...restored, recentEntries: [] })),
    [commitLibrary]
  );

  return {
    sources,
    rawChannels,
    sourcesById,
    mergedChannels: catalog.channels,
    visibleByMember: catalog.visibleByMember,
    favoriteIds,
    favoriteIdSet,
    recentEntries,
    commitImportedSource,
    toggleSourceEnabled,
    removeSource,
    toggleFavoriteChannel,
    recordRecentPlayback,
    removeRecentPlayback,
    clearRecentPlayback,
    applyProbeResults,
    replaceLibraryFromBackup,
  };
}
