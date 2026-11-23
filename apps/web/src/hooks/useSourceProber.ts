import { useCallback, useState } from 'react';
import type { ChannelRecord, ProbeResult } from '../types';

const MAX_URLS_PER_SOURCE_PROBE = 20;

export function useSourceProber(
  rawChannels: ChannelRecord[],
  onApplyProbeResults: (sourceId: string, results: ProbeResult[]) => void
) {
  const [probingSourceId, setProbingSourceId] = useState<string | null>(null);
  const [failedProbeSourceId, setFailedProbeSourceId] = useState<string | null>(null);

  const probeSourceRoutes = useCallback(
    async (sourceId: string) => {
      const candidateUrls = Array.from(
        new Set(
          rawChannels
            .flatMap((channel) => channel.routes)
            .filter((route) => route.sourceId === sourceId)
            .map((route) => route.url)
        )
      ).slice(0, MAX_URLS_PER_SOURCE_PROBE);

      if (candidateUrls.length === 0) return;

      setFailedProbeSourceId(null);
      setProbingSourceId(sourceId);
      try {
        const response = await fetch('/api/probe-urls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urls: candidateUrls }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const { results } = (await response.json()) as { results?: ProbeResult[] };
        if (!Array.isArray(results)) throw new Error('Missing probe results');
        onApplyProbeResults(sourceId, results);
      } catch {
        setFailedProbeSourceId(sourceId);
      } finally {
        setProbingSourceId(null);
      }
    },
    [rawChannels, onApplyProbeResults]
  );

  return {
    failedProbeSourceId,
    probingSourceId,
    probeSourceRoutes,
  };
}
