import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AppState } from "react-native";
import * as Network from "expo-network";
import type { Repository } from "../../data/channelRepository";
import type { Channel } from "../../domain/types";
import { sourceGroupKey } from "../player/sourceFailover";
import { probeStream } from "../source/streamProbe";
import { TvAvailability } from "./tvAvailability";

interface Options {
  active: boolean;
  categoryKey: string;
  channels: readonly Channel[];
  repo: Pick<Repository, "listChannelSources"> | null;
  sourceRevision: number;
  measureResponse?: boolean;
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
  measureResponse,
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

  const channelsRef = useRef(channels);
  useLayoutEffect(() => {
    channelsRef.current = channels;
  }, [channels]);
  const channelSignature = useMemo(
    () => channels.map(sourceGroupKey).join("\0"),
    [channels],
  );

  useLayoutEffect(() => {
    if (!active || !repo || !channelSignature) return;
    let live = true;
    let foreground =
      AppState.currentState !== "background" &&
      AppState.currentState !== "inactive";
    let offline: boolean | undefined;
    let networkChanged = false;
    let stopScanning: (() => void) | undefined;
    const cancel = () => {
      stopScanning?.();
      stopScanning = undefined;
    };
    const schedule = () => {
      if (!live || !foreground || offline !== false || stopScanning) return;
      stopScanning = availability.watch({
        channels: channelsRef.current,
        measureResponse,
        listSources: (key) => repo.listChannelSources(key),
        probe: (url, signal) =>
          probeStream(url, signal, { retryTemporary: false }),
      });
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
  }, [
    active,
    availability,
    categoryKey,
    channelSignature,
    measureResponse,
    repo,
    sourceRevision,
  ]);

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
  return {
    unavailableKeys,
    reportPlayback,
    recordPlaybackSuccess,
    routeEvidence: availability.routeEvidence,
  };
}
