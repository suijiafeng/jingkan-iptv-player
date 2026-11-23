import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  ChannelRecord,
  ParsedPlaylistPreview,
  PlaylistSource,
  ProbeResult,
  RecentEntry,
  SourceKind,
} from '../types';
import {
  buildChannelsForSource,
  mergeEnabledChannels,
  parsePlaylistText,
} from '../domain/playlistParser';
import { SAMPLE_M3U_CONTENT, SAMPLE_M3U_NAME } from '../domain/samplePlaylists';
import {
  loadChannels,
  loadFavoriteIds,
  loadRecentEntries,
  loadSources,
  pushRecentEntry,
  saveChannels,
  saveFavoriteIds,
  saveRecentEntries,
  saveSources,
} from '../data/storage';

export interface ImportCommitPayload {
  editingSourceId?: string;
  name: string;
  kind: SourceKind;
  url?: string;
  fileName?: string;
  preview: ParsedPlaylistPreview;
}

export function useAppLibrary() {
  const [sources, setSources] = useState<PlaylistSource[]>(() => loadSources());
  const [rawChannels, setRawChannels] = useState<ChannelRecord[]>(() => loadChannels());
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteIds());
  const [recentEntries, setRecentEntries] = useState<RecentEntry[]>(() =>
    loadRecentEntries()
  );

  // Optional ?autostart=1 helper for direct populated-workspace testing
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('autostart') !== '1' || loadSources().length > 0) return;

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

    setSources([sampleSource]);
    setRawChannels(sampleChannels);
    saveSources([sampleSource]);
    saveChannels(sampleChannels);
  }, []);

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
    setRecentEntries((previous) => {
      const updated = pushRecentEntry(previous, channelId, routeId);
      saveRecentEntries(updated);
      return updated;
    });
  }, []);

  const removeRecentPlayback = useCallback((channelId: string) => {
    setRecentEntries((previous) => {
      const updated = previous.filter((entry) => entry.channelId !== channelId);
      saveRecentEntries(updated);
      return updated;
    });
  }, []);

  const clearRecentPlayback = useCallback(() => {
    setRecentEntries([]);
    saveRecentEntries([]);
  }, []);

  const toggleFavoriteChannel = useCallback((channelId: string) => {
    setFavoriteIds((previous) => {
      const updated = previous.includes(channelId)
        ? previous.filter((id) => id !== channelId)
        : [channelId, ...previous];
      saveFavoriteIds(updated);
      return updated;
    });
  }, []);

  const commitImportedSource = useCallback(
    (payload: ImportCommitPayload) => {
      const timestamp = Date.now();
      const sourceId =
        payload.editingSourceId ??
        `src_${timestamp}_${Math.random().toString(36).slice(2, 7)}`;

      const importedChannels = buildChannelsForSource(sourceId, payload.preview);

      const updatedSources: PlaylistSource[] = payload.editingSourceId
        ? sources.map((existing) =>
            existing.id === sourceId
              ? {
                  ...existing,
                  name: payload.name,
                  kind: payload.kind,
                  url: payload.url,
                  fileName: payload.fileName,
                  encoding: payload.preview.encoding,
                  channelCount: payload.preview.channels.length,
                  routeCount: payload.preview.totalRoutes,
                  updatedAt: timestamp,
                  healthSummary: undefined,
                }
              : existing
          )
        : [
            ...sources,
            {
              id: sourceId,
              name: payload.name,
              kind: payload.kind,
              url: payload.url,
              fileName: payload.fileName,
              enabled: true,
              encoding: payload.preview.encoding,
              channelCount: payload.preview.channels.length,
              routeCount: payload.preview.totalRoutes,
              createdAt: timestamp,
              updatedAt: timestamp,
            },
          ];

      const preservedChannels = rawChannels.filter(
        (channel) => !channel.routes.every((route) => route.sourceId === sourceId)
      );
      const updatedChannels = [...preservedChannels, ...importedChannels];

      setSources(updatedSources);
      setRawChannels(updatedChannels);
      saveSources(updatedSources);
      saveChannels(updatedChannels);
    },
    [sources, rawChannels]
  );

  const toggleSourceEnabled = useCallback((sourceId: string) => {
    setSources((previous) => {
      const updated = previous.map((source) =>
        source.id === sourceId ? { ...source, enabled: !source.enabled } : source
      );
      saveSources(updated);
      return updated;
    });
  }, []);

  const removeSource = useCallback((sourceId: string) => {
    setSources((previous) => {
      const updated = previous.filter((source) => source.id !== sourceId);
      saveSources(updated);
      return updated;
    });

    setRawChannels((previous) => {
      const updated = previous
        .map((channel) => ({
          ...channel,
          routes: channel.routes.filter((route) => route.sourceId !== sourceId),
        }))
        .filter((channel) => channel.routes.length > 0);
      saveChannels(updated);
      return updated;
    });
  }, []);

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

      setRawChannels((previous) => {
        const updated = previous.map((channel) => ({
          ...channel,
          routes: channel.routes.map((route) =>
            probeByUrl.has(route.url)
              ? { ...route, lastProbe: probeByUrl.get(route.url) }
              : route
          ),
        }));
        saveChannels(updated);
        return updated;
      });

      setSources((previous) => {
        const updated = previous.map((source) =>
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
        );
        saveSources(updated);
        return updated;
      });
    },
    []
  );

  const replaceLibraryFromBackup = useCallback(
    (
      restoredSources: PlaylistSource[],
      restoredChannels: ChannelRecord[],
      restoredFavoriteIds: string[]
    ) => {
      setSources(restoredSources);
      setRawChannels(restoredChannels);
      setFavoriteIds(restoredFavoriteIds);
      setRecentEntries([]);
      saveSources(restoredSources);
      saveChannels(restoredChannels);
      saveFavoriteIds(restoredFavoriteIds);
      saveRecentEntries([]);
    },
    []
  );

  const resetLibrary = useCallback(() => {
    setSources([]);
    setRawChannels([]);
    setFavoriteIds([]);
    setRecentEntries([]);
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
