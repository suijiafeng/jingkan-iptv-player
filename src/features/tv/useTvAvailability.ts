import {
  useCallback,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { AppState } from "react-native";
import * as Network from "expo-network";
import type { Repository } from "../../data/channelRepository";
import type { Channel } from "../../domain/types";
import { probeStream } from "../source/streamProbe";
import { TvAvailability } from "./tvAvailability";

const CATEGORY_SETTLE_MS = 300;

interface Options {
  active: boolean;
  categoryKey: string;
  channels: readonly Channel[];
  repo: Pick<Repository, "listChannelSources"> | null;
  sourceRevision: number;
}

function isOffline(network: Network.NetworkState) {
  return (
    network.type === Network.NetworkStateType.NONE ||
    (network.type !== Network.NetworkStateType.UNKNOWN &&
      network.isConnected === false)
  );
}

export function useTvAvailability({
  active,
  categoryKey,
  channels,
  repo,
  sourceRevision,
}: Options) {
  const [availability] = useState(() => new TvAvailability());
  const unavailableKeys = useSyncExternalStore(
    availability.subscribe,
    availability.getUnavailableKeys,
    availability.getUnavailableKeys,
  );
  useLayoutEffect(() => {
    return () => availability.clear();
  }, [availability, repo, sourceRevision]);

  useLayoutEffect(() => {
    if (!active || !repo || !channels.length) return;
    let live = true;
    let foreground =
      AppState.currentState !== "background" &&
      AppState.currentState !== "inactive";
    let offline: boolean | undefined;
    let networkChanged = false;
    let scan: AbortController | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      clearTimeout(debounce);
      debounce = undefined;
      scan?.abort();
      scan = undefined;
    };
    const schedule = () => {
      if (!live || !foreground || offline !== false || debounce || scan) return;
      debounce = setTimeout(() => {
        debounce = undefined;
        const controller = new AbortController();
        scan = controller;
        void availability
          .scan({
            channels,
            signal: controller.signal,
            listSources: (key) => repo.listChannelSources(key),
            probe: (url, signal) =>
              probeStream(url, signal, { retryTemporary: false }),
          })
          .catch(() => {
            if (scan === controller) scan = undefined;
          });
      }, CATEGORY_SETTLE_MS);
    };
    const handleNetwork = (network: Network.NetworkState) => {
      offline = isOffline(network);
      if (offline) cancel();
      else schedule();
    };
    let networkSubscription:
      ReturnType<typeof Network.addNetworkStateListener> | undefined;
    try {
      networkSubscription = Network.addNetworkStateListener((network) => {
        if (!live) return;
        networkChanged = true;
        handleNetwork(network);
      });
    } catch {
      // The initial snapshot can still allow checks if the listener is unavailable.
    }
    void Network.getNetworkStateAsync().then(
      (network) => {
        if (live && !networkChanged) handleNetwork(network);
      },
      () => {
        // No verified network state yet. A later network event can start the scan.
      },
    );
    const appSubscription = AppState.addEventListener("change", (state) => {
      foreground = state === "active";
      if (foreground) schedule();
      else cancel();
    });
    return () => {
      live = false;
      cancel();
      networkSubscription?.remove();
      appSubscription.remove();
    };
  }, [active, availability, categoryKey, channels, repo, sourceRevision]);

  const reportPlayback = useCallback(
    (channel: Channel, failed: boolean) => {
      availability.reportPlayback(channel, failed);
    },
    [availability],
  );

  const recordPlaybackSuccess = useCallback(
    (channel: Channel) => {
      availability.recordPlaybackSuccess(channel);
    },
    [availability],
  );
  return { unavailableKeys, reportPlayback, recordPlaybackSuccess };
}
