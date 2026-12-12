import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { AppState, StyleSheet, View } from "react-native";
import { createVideoPlayer, VideoView, type VideoContentFit } from "expo-video";
import { createStreamFormatCache } from "../player/streamFormat";
import {
  TvNativePlayback,
  type TvNativeAttemptProps,
  type TvVideoSurface,
} from "./tvNativePlayback";

const PlaybackContext = createContext<TvNativePlayback | null>(null);

function createTvPlayer() {
  const player = createVideoPlayer(null);
  try {
    player.audioMixingMode = "doNotMix";
    player.staysActiveInBackground = false;
    player.showNowPlayingNotification = false;
    player.allowsExternalPlayback = false;
    player.keepScreenOnWhilePlaying = true;
    player.loop = false;
    player.timeUpdateEventInterval = 2;
    player.bufferOptions = {
      preferredForwardBufferDuration: 25,
      minBufferForPlayback: 2.5,
      maxBufferBytes: 32 * 1024 * 1024,
      prioritizeTimeOverSizeThreshold: false,
    };
    return player;
  } catch (error) {
    try {
      player.release();
    } catch {
      // Keep the original player setup error.
    }
    throw error;
  }
}

function TvNativeSurface({
  surface,
  contentFit,
}: {
  surface: TvVideoSurface;
  contentFit: VideoContentFit;
}) {
  useLayoutEffect(() => surface.play(), [surface]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <VideoView
        player={surface.player}
        style={StyleSheet.absoluteFill}
        contentFit={contentFit}
        surfaceType="textureView"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        allowsVideoFrameAnalysis={false}
        useExoShutter
        onFirstFrameRender={surface.firstFrame}
      />
    </View>
  );
}

/** Keep the player above the channel and attempt keys. */
export function TvNativePlayer({
  children,
  contentFit,
  sleepDeadline = null,
}: {
  children: ReactNode;
  contentFit: VideoContentFit;
  sleepDeadline?: number | null;
}) {
  const [surface, setSurface] = useState<TvVideoSurface | null>(null);
  const [playback] = useState(
    () =>
      new TvNativePlayback(
        createTvPlayer,
        createStreamFormatCache(),
        setSurface,
      ),
  );
  useEffect(() => {
    playback.setSleepDeadline(sleepDeadline);
  }, [playback, sleepDeadline]);
  useLayoutEffect(() => {
    const appState = AppState.addEventListener("change", (state) => {
      if (state !== "active") playback.dispose();
    });
    return () => {
      appState.remove();
      playback.dispose();
    };
  }, [playback]);
  return (
    <PlaybackContext.Provider value={playback}>
      {surface && (
        <TvNativeSurface
          key={surface.key}
          surface={surface}
          contentFit={contentFit}
        />
      )}
      {children}
    </PlaybackContext.Provider>
  );
}

export function TvNativeAttempt({
  uri,
  channelId,
  title,
  attemptId,
  controller,
}: TvNativeAttemptProps) {
  const playback = useContext(PlaybackContext);
  useLayoutEffect(
    () => playback?.start({ uri, channelId, title, attemptId, controller }),
    [attemptId, channelId, controller, playback, title, uri],
  );
  return null;
}
