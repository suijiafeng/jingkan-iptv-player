import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ParsedPlaylistPreview,
  PlaylistSource,
  ProbeResult,
  SourceKind,
} from '../types';
import {
  buildChannelsForSource,
  mergeEnabledChannels,
  parsePlaylistText,
} from '../domain/playlistParser';
import { SAMPLE_M3U_CONTENT, SAMPLE_M3U_NAME } from '../domain/samplePlaylists';
import {
  loadAppData,
  pushRecentEntry,
  updateAppData,
  type AppStorageData,
} from '../data/storage';

function pickLibrary({ sources, channels, favoriteIds, recentEntries }: AppStorageData) {
  return { sources, rawChannels: channels, favoriteIds, recentEntries };
}

export interface ImportCommitPayload {
  editingSourceId?: string;
  name: string;
  kind: SourceKind;
  url?: string;
  fileName?: string;
  preview: ParsedPlaylistPreview;
}

export function useAppLibrary() {
  const [{ sources, rawChannels, favoriteIds, recentEntries }, setLibrary] =
    useState(() => pickLibrary(loadAppData()));

  const commitLibrary = useCallback((update: Parameters<typeof updateAppData>[0]) => {
    const saved = updateAppData(update);
    if (!saved) return false;
    setLibrary(pickLibrary(saved));
    return true;
  }, []);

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

  const mergedChannels = useMemo(
    () => mergeEnabledChannels(sources, rawChannels),
    [sources, rawChannels]
  );

  const favoriteIdSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const recordRecentPlayback = useCallback((channelId: string, routeId?: string) => {
    commitLibrary((previous) => ({
      recentEntries: pushRecentEntry(previous.recentEntries, channelId, routeId),
    }));
  }, [commitLibrary]);

  const removeRecentPlayback = useCallback((channelId: string) => {
    commitLibrary((previous) => ({
      recentEntries: previous.recentEntries.filter((entry) => entry.channelId !== channelId),
    }));
  }, [commitLibrary]);

  const clearRecentPlayback = useCallback(() => {
    commitLibrary(() => ({ recentEntries: [] }));
  }, [commitLibrary]);

  const toggleFavoriteChannel = useCallback((channelId: string) => {
    commitLibrary(({ favoriteIds: previous }) => ({
      favoriteIds: previous.includes(channelId)
        ? previous.filter((id) => id !== channelId)
        : [channelId, ...previous],
    }));
  }, [commitLibrary]);

  const commitImportedSource = useCallback(
    (payload: ImportCommitPayload) => commitLibrary(({ sources, channels }) => {
      const timestamp = Date.now();
      const sourceId =
        payload.editingSourceId ??
        `src_${timestamp}_${Math.random().toString(36).slice(2, 7)}`;
      if (payload.editingSourceId && !sources.some((source) => source.id === sourceId)) {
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
            source.id === sourceId ? { ...source, ...details, healthSummary: undefined } : source
          )
        : [...sources, { ...details, id: sourceId, enabled: true, createdAt: timestamp }];

      const preservedChannels = channels.filter(
        (channel) => !channel.routes.every((route) => route.sourceId === sourceId)
      );
      return {
        sources: updatedSources,
        channels: [...preservedChannels, ...buildChannelsForSource(sourceId, payload.preview)],
      };
    }),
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
    commitLibrary(({ sources, channels }) => ({
      sources: sources.filter((source) => source.id !== sourceId),
      channels: channels
        .map((channel) => ({
          ...channel,
          routes: channel.routes.filter((route) => route.sourceId !== sourceId),
        }))
        .filter((channel) => channel.routes.length > 0),
    }));
  }, [commitLibrary]);

  const applyProbeResults = useCallback(
    (sourceId: string, results: ProbeResult[]) => {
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

      commitLibrary(({ sources, channels }) => ({
        channels: channels.map((channel) => ({
          ...channel,
          routes: channel.routes.map((route) =>
            probeByUrl.has(route.url)
              ? { ...route, lastProbe: probeByUrl.get(route.url) }
              : route
          ),
        })),
        sources: sources.map((source) =>
          source.id === sourceId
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
      }));
    },
    [commitLibrary]
  );

  const replaceLibraryFromBackup = useCallback(
    (restored: Omit<AppStorageData, 'recentEntries'>) =>
      commitLibrary(() => ({ ...restored, recentEntries: [] })),
    [commitLibrary]
  );

  const resetLibrary = useCallback(() => {
    setLibrary({ sources: [], rawChannels: [], favoriteIds: [], recentEntries: [] });
  }, []);

  return {
    sources,
    rawChannels,
    sourcesById,
    mergedChannels,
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
    resetLibrary,
  };
}
