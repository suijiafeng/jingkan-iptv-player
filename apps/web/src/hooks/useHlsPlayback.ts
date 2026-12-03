import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import Hls from 'hls.js';
import type { ChannelRecord, PlaybackPreferences } from '../types';
import {
  buildStreamProxyPath,
  isExplicitHlsUrl,
  shouldPreferHlsPlayback,
  shouldProxyStreamUrl,
} from '../domain/streamProxy';
import { clampVolume, isAutoplayBlockedError } from '../lib/audioPolicy';
import { IS_STATIC_PREVIEW } from '../previewMode';

export type StreamPlaybackStatus = 'idle' | 'loading' | 'playing' | 'error';

interface UseHlsPlaybackOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  channel: ChannelRecord | null;
  activeRouteIndex: number;
  preferences: PlaybackPreferences;
  volume: number;
  isMuted: boolean;
  onSelectRouteIndex: (nextIndex: number) => void;
  onAutoplayMuted?: () => void;
  onNativeAudioChange?: (muted: boolean, volume: number) => void;
}

export function useHlsPlayback({
  videoRef,
  channel,
  activeRouteIndex,
  preferences,
  volume,
  isMuted,
  onSelectRouteIndex,
  onAutoplayMuted,
  onNativeAudioChange,
}: UseHlsPlaybackOptions) {
  const hlsInstanceRef = useRef<Hls | null>(null);
  const attemptedRouteIndicesRef = useRef<Set<number>>(new Set());
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  const onAutoplayMutedRef = useRef(onAutoplayMuted);
  const onNativeAudioChangeRef = useRef(onNativeAudioChange);

  volumeRef.current = volume;
  isMutedRef.current = isMuted;
  onAutoplayMutedRef.current = onAutoplayMuted;
  onNativeAudioChangeRef.current = onNativeAudioChange;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(NaN);
  const [playbackStatus, setPlaybackStatus] = useState<StreamPlaybackStatus>('idle');
  const [failoverTarget, setFailoverTarget] = useState<{
    nextRouteNumber: number;
    totalRoutes: number;
  } | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const activeRoute = channel?.routes[activeRouteIndex] ?? channel?.routes[0] ?? null;
  const activeStreamUrl = activeRoute?.url ?? null;

  // Reset attempted route tracking whenever channel changes
  useEffect(() => {
    attemptedRouteIndicesRef.current = new Set();
    setFailoverTarget(null);
  }, [channel?.id]);

  // Keep HTMLMediaElement volume and mute synced
  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;
    videoElement.volume = clampVolume(volume);
    videoElement.muted = isMuted;
  }, [videoRef, volume, isMuted]);

  // Attach HLS or native playback without depending on locale so language switch never remounts media
  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement || !channel || !activeStreamUrl) {
      if (hlsInstanceRef.current) {
        hlsInstanceRef.current.destroy();
        hlsInstanceRef.current = null;
      }
      setPlaybackStatus('idle');
      setIsBuffering(false);
      return;
    }

    let isDisposed = false;
    let failureHandled = false;
    let playbackRequested = false;
    let hasPlayed = false;
    let lastMediaTime = 0;
    let connectionTimeoutId: number | null = null;
    let stallTimeoutId: number | null = null;
    let failoverTimeoutId: number | null = null;
    const requiresProxy = shouldProxyStreamUrl(activeStreamUrl, IS_STATIC_PREVIEW ? 'https:' : undefined);
    let hasAttemptedProxy = IS_STATIC_PREVIEW || requiresProxy;

    const clearConnectionTimeout = () => {
      if (connectionTimeoutId !== null) {
        window.clearTimeout(connectionTimeoutId);
        connectionTimeoutId = null;
      }
    };

    const clearStallTimeout = () => {
      if (stallTimeoutId !== null) {
        window.clearTimeout(stallTimeoutId);
        stallTimeoutId = null;
      }
    };

    const destroyHls = () => {
      if (hlsInstanceRef.current) {
        hlsInstanceRef.current.destroy();
        hlsInstanceRef.current = null;
      }
    };

    setPlaybackStatus('loading');
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(NaN);

    const handleRouteFailure = () => {
      if (isDisposed || failureHandled) return;
      failureHandled = true;
      clearConnectionTimeout();
      clearStallTimeout();
      destroyHls();
      attemptedRouteIndicesRef.current.add(activeRouteIndex);

      if (preferences.autoFailover && channel.routes.length > 1) {
        const nextUntriedIndex = channel.routes.findIndex(
          (_route, routeIndex) => !attemptedRouteIndicesRef.current.has(routeIndex)
        );
        if (nextUntriedIndex !== -1) {
          setFailoverTarget({
            nextRouteNumber: nextUntriedIndex + 1,
            totalRoutes: channel.routes.length,
          });
          failoverTimeoutId = window.setTimeout(() => {
            failoverTimeoutId = null;
            if (!isDisposed) {
              onSelectRouteIndex(nextUntriedIndex);
            }
          }, 900);
          return;
        }
      }

      setFailoverTarget(null);
      setIsPlaying(false);
      setIsBuffering(false);
      setPlaybackStatus('error');
    };

    const timeoutMs = Math.max(3, preferences.failoverTimeoutSec) * 1000;
    const explicitHls = isExplicitHlsUrl(activeStreamUrl);
    let tryHlsEngine = shouldPreferHlsPlayback(activeStreamUrl);
    let hasFallbackToNativeElement = false;
    let usingNativeElement = false;

    const resetNativeVideoElement = () => {
      if (!usingNativeElement) return;
      usingNativeElement = false;
      videoElement.removeAttribute('src');
      videoElement.load();
    };

    const attemptPlayback = async () => {
      if (isDisposed) return;
      const requestedMuted = isMutedRef.current;
      videoElement.volume = clampVolume(volumeRef.current);
      videoElement.muted = requestedMuted;

      try {
        await videoElement.play();
        if (!isDisposed && !requestedMuted && videoElement.muted) {
          onAutoplayMutedRef.current?.();
        }
      } catch (error) {
        if (isDisposed) return;
        if (!videoElement.muted && isAutoplayBlockedError(error)) {
          videoElement.muted = true;
          onAutoplayMutedRef.current?.();
          try {
            await videoElement.play();
          } catch {
            // Still blocked until direct user interaction
          }
        }
      }
    };

    const attachSource = (useProxy: boolean) => {
      if (isDisposed || failureHandled) return;
      clearConnectionTimeout();
      clearStallTimeout();
      hasPlayed = false;
      destroyHls();
      resetNativeVideoElement();

      const targetSourceUrl = useProxy
        ? buildStreamProxyPath(activeStreamUrl)
        : activeStreamUrl;

      connectionTimeoutId = window.setTimeout(() => {
        if (!isDisposed && videoElement.readyState < 2) {
          if (!hasAttemptedProxy) {
            hasAttemptedProxy = true;
            attachSource(true);
          } else {
            handleRouteFailure();
          }
        }
      }, timeoutMs);

      if (tryHlsEngine && Hls.isSupported()) {
        let mediaRecoveryCount = 0;
        let lastMediaRecoveryAt = 0;
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 30,
          manifestLoadingTimeOut: timeoutMs,
          levelLoadingTimeOut: timeoutMs,
        });
        hlsInstanceRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (isDisposed || hlsInstanceRef.current !== hls) return;
          setFailoverTarget(null);
          void attemptPlayback();
        });

        hls.on(Hls.Events.ERROR, (_event, errorData) => {
          if (isDisposed || hlsInstanceRef.current !== hls || !errorData.fatal) return;

          // Recover transient live PTS discontinuities and codec switches before failing
          if (errorData.type === Hls.ErrorTypes.MEDIA_ERROR) {
            const now = Date.now();
            if (mediaRecoveryCount === 0) {
              mediaRecoveryCount = 1;
              lastMediaRecoveryAt = now;
              hls.recoverMediaError();
              return;
            }
            if (mediaRecoveryCount === 1 && now - lastMediaRecoveryAt > 1500) {
              mediaRecoveryCount = 2;
              lastMediaRecoveryAt = now;
              hls.swapAudioCodec();
              hls.recoverMediaError();
              return;
            }
          }

          clearConnectionTimeout();
          destroyHls();

          // If an extensionless URL turned out to be progressive media rather than #EXTM3U, try <video> directly
          if (
            !explicitHls &&
            !hasFallbackToNativeElement &&
            errorData.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR
          ) {
            hasFallbackToNativeElement = true;
            tryHlsEngine = false;
            attachSource(useProxy);
            return;
          }

          // If a direct HTTPS stream hits CORS or network errors, retry once via same-origin proxy
          if (
            !hasAttemptedProxy &&
            errorData.type === Hls.ErrorTypes.NETWORK_ERROR
          ) {
            hasAttemptedProxy = true;
            attachSource(true);
            return;
          }

          handleRouteFailure();
        });

        hls.loadSource(targetSourceUrl);
        hls.attachMedia(videoElement);
      } else {
        usingNativeElement = true;
        videoElement.src = targetSourceUrl;
        videoElement.load();
        void attemptPlayback();
      }
    };

    const onCanPlay = () => {
      if (isDisposed || failureHandled) return;
      clearConnectionTimeout();
      setFailoverTarget(null);
      if (stallTimeoutId === null) setIsBuffering(false);
      setPlaybackStatus('playing');
    };
    const onPlay = () => {
      playbackRequested = true;
      setIsPlaying(true);
    };
    const onPlaying = () => {
      if (isDisposed || failureHandled) return;
      clearConnectionTimeout();
      clearStallTimeout();
      playbackRequested = true;
      hasPlayed = true;
      lastMediaTime = videoElement.currentTime;
      setFailoverTarget(null);
      setIsPlaying(true);
      setIsBuffering(false);
      setPlaybackStatus('playing');
    };
    const onWaiting = () => {
      if (isDisposed || failureHandled || !playbackRequested) return;
      setIsBuffering(true);
      if (!hasPlayed || stallTimeoutId !== null || videoElement.seeking) return;
      stallTimeoutId = window.setTimeout(() => {
        stallTimeoutId = null;
        if (playbackRequested && !videoElement.paused && !videoElement.seeking) {
          handleRouteFailure();
        }
      }, timeoutMs);
    };
    const onPause = () => {
      playbackRequested = false;
      clearStallTimeout();
      setIsPlaying(false);
      setIsBuffering(false);
    };
    const onTimeUpdate = () => {
      const time = videoElement.currentTime;
      if (time !== lastMediaTime && !videoElement.seeking && stallTimeoutId !== null) {
        clearStallTimeout();
        setIsBuffering(false);
      }
      lastMediaTime = time;
      setCurrentTime(time);
    };
    const onDurationChange = () => setDuration(videoElement.duration);
    const onVolumeChange = () => {
      if (isDisposed) return;
      onNativeAudioChangeRef.current?.(videoElement.muted, videoElement.volume);
    };
    const onNativeError = () => {
      if (isDisposed || failureHandled) return;
      if (!tryHlsEngine || !Hls.isSupported()) {
        if (!hasAttemptedProxy) {
          hasAttemptedProxy = true;
          attachSource(true);
          return;
        }
        handleRouteFailure();
      }
    };

    videoElement.addEventListener('canplay', onCanPlay);
    videoElement.addEventListener('play', onPlay);
    videoElement.addEventListener('playing', onPlaying);
    videoElement.addEventListener('waiting', onWaiting);
    videoElement.addEventListener('pause', onPause);
    videoElement.addEventListener('ended', onPause);
    videoElement.addEventListener('seeking', clearStallTimeout);
    videoElement.addEventListener('timeupdate', onTimeUpdate);
    videoElement.addEventListener('durationchange', onDurationChange);
    videoElement.addEventListener('volumechange', onVolumeChange);
    videoElement.addEventListener('error', onNativeError);

    if (IS_STATIC_PREVIEW && requiresProxy) {
      handleRouteFailure();
    } else {
      attachSource(requiresProxy);
    }

    return () => {
      isDisposed = true;
      clearConnectionTimeout();
      clearStallTimeout();
      if (failoverTimeoutId !== null) window.clearTimeout(failoverTimeoutId);
      videoElement.removeEventListener('canplay', onCanPlay);
      videoElement.removeEventListener('play', onPlay);
      videoElement.removeEventListener('playing', onPlaying);
      videoElement.removeEventListener('waiting', onWaiting);
      videoElement.removeEventListener('pause', onPause);
      videoElement.removeEventListener('ended', onPause);
      videoElement.removeEventListener('seeking', clearStallTimeout);
      videoElement.removeEventListener('timeupdate', onTimeUpdate);
      videoElement.removeEventListener('durationchange', onDurationChange);
      videoElement.removeEventListener('volumechange', onVolumeChange);
      videoElement.removeEventListener('error', onNativeError);
      destroyHls();
      resetNativeVideoElement();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    channel?.id,
    activeStreamUrl,
    activeRouteIndex,
    retryCounter,
    preferences.autoFailover,
    preferences.failoverTimeoutSec,
  ]);

  const togglePlayPause = useCallback(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;
    if (videoElement.paused) {
      videoElement.volume = clampVolume(volumeRef.current);
      videoElement.muted = isMutedRef.current;
      void videoElement.play().catch(() => {});
    } else {
      videoElement.pause();
    }
  }, [videoRef]);

  const seekToTime = useCallback(
    (nextSeconds: number) => {
      if (videoRef.current) {
        videoRef.current.currentTime = nextSeconds;
      }
      setCurrentTime(nextSeconds);
    },
    [videoRef]
  );

  const retryActiveRoute = useCallback(() => {
    attemptedRouteIndicesRef.current.clear();
    setRetryCounter((count) => count + 1);
  }, []);

  const canSeek =
    Number.isFinite(duration) && duration > 0 && duration < 86_400 * 7;

  return {
    activeRoute,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    canSeek,
    playbackStatus,
    failoverTarget,
    togglePlayPause,
    seekToTime,
    retryActiveRoute,
  };
}
