import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChannelRecord, PlaylistSource, ProbeResult } from '../types';

export const MAX_URLS_PER_SOURCE_PROBE = 20;

export function useSourceProber(
  rawChannels: ChannelRecord[],
  sources: PlaylistSource[],
  allowed: boolean,
  allowPrivateNetworks: boolean,
  onApplyProbeResults: (source: PlaylistSource, results: ProbeResult[]) => void
) {
  const [probingSourceId, setProbingSourceId] = useState<string | null>(null);
  const [failedProbeSourceId, setFailedProbeSourceId] = useState<string | null>(null);

  const active = useRef<{ source: PlaylistSource; controller: AbortController } | null>(null);

  const stopProbe = useCallback(() => {
    active.current?.controller.abort();
    active.current = null;
    setProbingSourceId(null);
  }, []);

  useEffect(() => () => active.current?.controller.abort(), []);
  useEffect(() => {
    const task = active.current;
    if (task && (!allowed || !sources.some((source) =>
      source.id === task.source.id && source.updatedAt === task.source.updatedAt))) stopProbe();
  }, [sources, allowed, stopProbe]);

  const probeSourceRoutes = useCallback(
    async (sourceId: string) => {
      const source = sources.find((item) => item.id === sourceId);
      if (!source || active.current) return;
      const candidateUrls = Array.from(
        new Set(
          rawChannels
            .flatMap((channel) => channel.routes)
            .filter((route) => route.sourceId === sourceId)
            .map((route) => route.url)
        )
      ).slice(0, MAX_URLS_PER_SOURCE_PROBE);

      if (candidateUrls.length === 0) return;

      const controller = new AbortController();
      active.current = { source, controller };
      setFailedProbeSourceId(null);
      setProbingSourceId(sourceId);
      try {
        const response = await fetch('/api/probe-urls', {
          signal: controller.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            urls: candidateUrls,
            allowPrivateNetwork: allowPrivateNetworks,
          }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const { results } = (await response.json()) as { results?: ProbeResult[] };
        const expected = new Set(candidateUrls);
        if (!Array.isArray(results) || results.length !== expected.size ||
            results.some((row) => !row || typeof row.ok !== 'boolean' || !expected.delete(row.url))) {
          throw new Error('Invalid probe results');
        }
        if (!controller.signal.aborted) onApplyProbeResults(source, results);
      } catch {
        if (!controller.signal.aborted) setFailedProbeSourceId(sourceId);
      } finally {
        if (active.current?.controller === controller) {
          active.current = null;
          setProbingSourceId(null);
        }
      }
    },
    [rawChannels, sources, allowPrivateNetworks, onApplyProbeResults]
  );

  return {
    failedProbeSourceId,
    probingSourceId,
    probeSourceRoutes,
    stopProbe,
  };
}
