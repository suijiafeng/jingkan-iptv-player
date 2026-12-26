import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type Hls from 'hls.js';
import type { ChannelRecord, PlaybackHistoryEvent, PlaybackPreferences } from '../types';
import {
  buildStreamProxyPath,
  isExplicitHlsUrl,
  shouldPreferHlsPlayback,
  shouldProxyStreamUrl,
} from '../domain/streamProxy';
import { isPrivateNetworkUrl } from '../domain/urlValidation';
import { clampVolume, isAutoplayBlockedError } from '../lib/audioPolicy';
import { createMediaRecoveryBudget, createPlaybackDeadline, nextRouteIndex } from '../lib/mediaRecovery';
import { IS_STATIC_PREVIEW } from '../previewMode';

export type StreamPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

type HlsConstructor = typeof Hls;
let cachedHlsConstructor: HlsConstructor | null = null;
let hlsModulePromise: Promise<HlsConstructor | null> | null = null;

function loadHlsConstructor(): Promise<HlsConstructor | null> {
  if (cachedHlsConstructor) return Promise.resolve(cachedHlsConstructor);
  if (!hlsModulePromise) {
    hlsModulePromise = import('hls.js')
      .then((module) => {
        cachedHlsConstructor = module.default;
        return cachedHlsConstructor;
      })
      .catch(() => {
        hlsModulePromise = null;
        return null;
      });
  }
  return hlsModulePromise;
}

interface UseHlsPlaybackOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  channel: ChannelRecord | null;
  activeRouteIndex: number;
  preferences: PlaybackPreferences;
  allowPrivateNetworks: boolean;
  volume: number;
  isMuted: boolean;
  onSelectRouteIndex: (nextIndex: number) => void;
  onPlaybackHistory: (event: PlaybackHistoryEvent) => void;
  onAutoplayMuted?: () => void;
  onNativeAudioChange?: (muted: boolean, volume: number) => void;
}

export function useHlsPlayback({
  videoRef,
  channel,
  activeRouteIndex,
  preferences,
  allowPrivateNetworks,
  volume,
  isMuted,
  onSelectRouteIndex,
  onPlaybackHistory,
  onAutoplayMuted,
  onNativeAudioChange,
}: UseHlsPlaybackOptions) {
  const activeRoute = channel?.routes[activeRouteIndex] ?? channel?.routes[0] ?? null;
  const activeStreamUrl = activeRoute?.url ?? null;
  const channelId = channel?.id;
  const hlsInstanceRef = useRef<Hls | null>(null);
  // Only an automatic switch carries failures into the next playback attempt.
  const pendingFallback = useRef<{ channelId: string; url: string; failed: Set<string> } | null>(null);
  const latest = useRef({ channel, activeRoute, onSelectRouteIndex, onPlaybackHistory, preferences });
  const deadlineRef = useRef<ReturnType<typeof createPlaybackDeadline> | null>(null);
  const volumeRef = useRef(volume);
  const isMutedRef = useRef(isMuted);
  const onAutoplayMutedRef = useRef(onAutoplayMuted);
  const onNativeAudioChangeRef = useRef(onNativeAudioChange);

  volumeRef.current = volume;
  isMutedRef.current = isMuted;
  onAutoplayMutedRef.current = onAutoplayMuted;
  onNativeAudioChangeRef.current = onNativeAudioChange;
  latest.current = { channel, activeRoute, onSelectRouteIndex, onPlaybackHistory, preferences };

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

  // Keep HTMLMediaElement volume and mute synced
  useEffect(() => {
    const videoElement = videoRef.current;
    if (!videoElement) return;
    videoElement.volume = clampVolume(volume);
    videoElement.muted = isMuted;
  }, [videoRef, volume, isMuted]);

  useEffect(() => {
    deadlineRef.current?.resize(Math.max(3, preferences.failoverTimeoutSec) * 1000);
  }, [preferences.failoverTimeoutSec]);

  // Only route changes or an explicit retry should reattach the video.
  useEffect(() => {
    const videoElement = videoRef.current;
    const pending = pendingFallback.current;
    pendingFallback.current = null;
    setFailoverTarget(null);
    if (!videoElement || !channelId || !activeStreamUrl) {
      if (hlsInstanceRef.current) {
        hlsInstanceRef.current.destroy();
        hlsInstanceRef.current = null;
      }
      setPlaybackStatus('idle');
      setIsBuffering(false);
      return;
    }

    const failed = pending?.channelId === channelId && pending.url === activeStreamUrl
      ? pending.failed
      : new Set<string>();
    let isDisposed = false;
    let failureHandled = false;
    let playbackRequested = false;
    let hasPlayed = false;
    let sourceAttempt = 0;
    let playedAt: number | undefined;
    let routeConfirmed = false;
    let lastMediaTime: number | null = null;
    let failoverTimeoutId: number | null = null;
    const mediaRecovery = createMediaRecoveryBudget();
    const isPrivateStream = isPrivateNetworkUrl(activeStreamUrl);
    const blockedPrivateStream = isPrivateStream && !allowPrivateNetworks;
    const requiresProxy = shouldProxyStreamUrl(activeStreamUrl, IS_STATIC_PREVIEW ? 'https:' : undefined);
    let canRetryViaProxy = !IS_STATIC_PREVIEW && !requiresProxy && !blockedPrivateStream;

    const destroyHls = () => {
      if (hlsInstanceRef.current) {
        hlsInstanceRef.current.destroy();
        hlsInstanceRef.current = null;
      }
    };

    setCurrentTime(0);
    setDuration(NaN);

    const fallbackIndex = () => {
      const { channel, preferences } = latest.current;
      if (!preferences.autoFailover || channel?.id !== channelId) return -1;
      return nextRouteIndex(channel.routes, activeStreamUrl, failed, IS_STATIC_PREVIEW);
    };
    const handleRouteFailure = () => {
      if (isDisposed || failureHandled) return;
      failureHandled = true;
      setIsPlaying(false);
      setIsBuffering(false);
      deadline.clear();
      destroyHls();
      resetNativeVideoElement();
      failed.add(activeStreamUrl);

      const next = fallbackIndex();
      const routes = latest.current.channel?.routes;
      if (next < 0 || !routes) return reportError();
      setFailoverTarget({ nextRouteNumber: next + 1, totalRoutes: routes.length });
      failoverTimeoutId = window.setTimeout(() => {
        if (isDisposed) return;
        // A playlist update or a settings change can invalidate the proposed route.
        const index = fallbackIndex();
        const route = latest.current.channel?.routes[index];
        if (!route) return reportError();
        pendingFallback.current = { channelId, url: route.url, failed };
        latest.current.onSelectRouteIndex(index);
      }, 900);
    };
    const reportError = () => {
      setFailoverTarget(null);
      setPlaybackStatus('error');
    };

    const timeoutMs = () => Math.max(3, latest.current.preferences.failoverTimeoutSec) * 1000;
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

    const pausePlayback = () => {
      playbackRequested = false;
      mediaRecovery.interrupt();
      deadline.clear();
      setIsPlaying(false);
      setIsBuffering(false);
      setPlaybackStatus('paused');
    };

    const attemptPlayback = async () => {
      const attempt = sourceAttempt;
      const current = () => !isDisposed && !failureHandled && attempt === sourceAttempt;
      if (!current()) return;
      const requestedMuted = isMutedRef.current;
      videoElement.volume = clampVolume(volumeRef.current);
      videoElement.muted = requestedMuted;

      try {
        await videoElement.play();
        if (current() && !requestedMuted && videoElement.muted) {
          onAutoplayMutedRef.current?.();
        }
      } catch (error) {
        if (!current() || !isAutoplayBlockedError(error)) return;
        if (!videoElement.muted) {
          videoElement.muted = true;
          onAutoplayMutedRef.current?.();
          try {
            await videoElement.play();
            return;
          } catch (retryError) {
            if (!current() || !isAutoplayBlockedError(retryError)) return;
          }
        }
        // A gesture is required. A different route cannot fix this.
        pausePlayback();
      }
    };

    // First-frame timeouts and network errors share one proxy retry per route.
    const retryViaProxyOrFail = () => {
      if (!canRetryViaProxy) return handleRouteFailure();
      canRetryViaProxy = false;
      attachSource(true);
    };

    // HAVE_CURRENT_DATA and canplay can both precede a stalled first frame.
    // Keep a single deadline through play/waiting until playing is observed.
    const deadline = createPlaybackDeadline(() => {
      if (isDisposed || failureHandled) return;
      if (hasPlayed) {
        if (playbackRequested && !videoElement.paused && !videoElement.seeking) {
          handleRouteFailure();
        }
      } else {
        retryViaProxyOrFail();
      }
    });
    deadlineRef.current = deadline;

    const attachNativeSource = (targetSourceUrl: string) => {
      usingNativeElement = true;
      videoElement.src = targetSourceUrl;
      videoElement.load();
      void attemptPlayback();
    };

    const attachWithHls = (HlsCtor: HlsConstructor, targetSourceUrl: string, useProxy: boolean) => {
      const hls = new HlsCtor({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 30,
        manifestLoadingTimeOut: timeoutMs(),
        levelLoadingTimeOut: timeoutMs(),
      });
      hlsInstanceRef.current = hls;

      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
        if (isDisposed || hlsInstanceRef.current !== hls) return;
        setFailoverTarget(null);
        void attemptPlayback();
      });

      hls.on(HlsCtor.Events.ERROR, (_event, errorData) => {
        if (isDisposed || hlsInstanceRef.current !== hls || !errorData.fatal) return;

        // Recover transient live PTS discontinuities and codec switches before failing
        if (errorData.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
          const recovery = mediaRecovery.recover(performance.now());
          if (recovery) {
            if (recovery === 'swap-audio-codec') hls.swapAudioCodec();
            hls.recoverMediaError();
            return;
          }
        }

        deadline.clear();
        destroyHls();

        // If an extensionless URL turned out to be progressive media rather than #EXTM3U, try <video> directly
        if (
          !explicitHls &&
          !hasFallbackToNativeElement &&
          errorData.details === HlsCtor.ErrorDetails.MANIFEST_PARSING_ERROR
        ) {
          hasFallbackToNativeElement = true;
          tryHlsEngine = false;
          attachSource(useProxy);
          return;
        }

        if (errorData.type === HlsCtor.ErrorTypes.NETWORK_ERROR) retryViaProxyOrFail();
        else handleRouteFailure();
      });

      hls.loadSource(targetSourceUrl);
      hls.attachMedia(videoElement);
    };

    const attachSource = (useProxy: boolean) => {
      if (isDisposed || failureHandled) return;
      deadline.clear();
      sourceAttempt++;
      const attempt = sourceAttempt;
      hasPlayed = false;
      playbackRequested = false;
      setPlaybackStatus('loading');
      setIsPlaying(false);
      setIsBuffering(false);
      mediaRecovery.reset();
      destroyHls();
      resetNativeVideoElement();

      const targetSourceUrl = useProxy
        ? buildStreamProxyPath(activeStreamUrl, allowPrivateNetworks)
        : activeStreamUrl;

      deadline.start(timeoutMs());

      if (!tryHlsEngine) {
        attachNativeSource(targetSourceUrl);
        return;
      }

      if (cachedHlsConstructor) {
        if (cachedHlsConstructor.isSupported()) {
          attachWithHls(cachedHlsConstructor, targetSourceUrl, useProxy);
        } else {
          attachNativeSource(targetSourceUrl);
        }
        return;
      }

      void loadHlsConstructor().then((HlsCtor) => {
        if (isDisposed || failureHandled || attempt !== sourceAttempt) return;
        if (HlsCtor && HlsCtor.isSupported()) {
          attachWithHls(HlsCtor, targetSourceUrl, useProxy);
        } else {
          attachNativeSource(targetSourceUrl);
        }
      });
    };

    const onPlay = () => {
      if (isDisposed || failureHandled) return;
      playbackRequested = true;
      setIsPlaying(true);
      if (!hasPlayed) {
        setPlaybackStatus('loading');
        deadline.start(timeoutMs());
      }
    };
    const recordHistory = (phase: PlaybackHistoryEvent['phase']) => {
      const current = latest.current;
      if (current.channel?.id !== channelId || current.activeRoute?.url !== activeStreamUrl) return;
      playedAt ??= Date.now();
      current.onPlaybackHistory({ phase, channelId, routeId: current.activeRoute.id, playedAt });
    };
    const onPlaying = () => {
      if (isDisposed || failureHandled) return;
      deadline.clear();
      playbackRequested = true;
      hasPlayed = true;
      lastMediaTime = videoElement.currentTime;
      setFailoverTarget(null);
      setIsPlaying(true);
      setIsBuffering(false);
      setPlaybackStatus('playing');
      if (playedAt === undefined) recordHistory('started');
    };
    const onWaiting = () => {
      if (isDisposed || failureHandled || !playbackRequested) return;
      mediaRecovery.interrupt();
      setIsBuffering(true);
      if (hasPlayed && !videoElement.seeking) deadline.start(timeoutMs());
    };
    const onPause = () => {
      if (isDisposed || failureHandled || !playbackRequested) return;
      pausePlayback();
    };
    const onSeeking = () => {
      // Even a short seek can look like a normal timeupdate after seeking ends.
      lastMediaTime = null;
      mediaRecovery.interrupt();
      if (hasPlayed) deadline.clear();
    };
    const onTimeUpdate = () => {
      if (isDisposed || failureHandled) return;
      const time = videoElement.currentTime;
      const elapsed = lastMediaTime === null || videoElement.seeking ? 0 : time - lastMediaTime;
      if (hasPlayed && deadline.active && elapsed > 0) {
        deadline.clear();
        setIsBuffering(false);
      }
      if (hasPlayed && playbackRequested && !videoElement.paused && mediaRecovery.advance(elapsed)) {
        // After stable playback a later outage gets a fresh set of alternatives.
        failed.clear();
        if (!routeConfirmed && playedAt !== undefined) {
          routeConfirmed = true;
          recordHistory('stable');
        }
      }
      lastMediaTime = videoElement.seeking ? null : time;
      setCurrentTime(time);
    };
    const onDurationChange = () => setDuration(videoElement.duration);
    const onVolumeChange = () => {
      if (isDisposed) return;
      onNativeAudioChangeRef.current?.(videoElement.muted, videoElement.volume);
    };
    const onNativeError = () => {
      if (isDisposed || failureHandled) return;
      if (usingNativeElement) {
        retryViaProxyOrFail();
      }
    };

    videoElement.addEventListener('play', onPlay);
    videoElement.addEventListener('playing', onPlaying);
    videoElement.addEventListener('waiting', onWaiting);
    videoElement.addEventListener('pause', onPause);
    videoElement.addEventListener('ended', onPause);
    videoElement.addEventListener('seeking', onSeeking);
    videoElement.addEventListener('timeupdate', onTimeUpdate);
    videoElement.addEventListener('durationchange', onDurationChange);
    videoElement.addEventListener('volumechange', onVolumeChange);
    videoElement.addEventListener('error', onNativeError);

    if (blockedPrivateStream || (IS_STATIC_PREVIEW && requiresProxy)) {
      handleRouteFailure();
    } else {
      attachSource(requiresProxy);
    }

    return () => {
      isDisposed = true;
      deadlineRef.current = null;
      deadline.clear();
      if (failoverTimeoutId !== null) window.clearTimeout(failoverTimeoutId);
      videoElement.removeEventListener('play', onPlay);
      videoElement.removeEventListener('playing', onPlaying);
      videoElement.removeEventListener('waiting', onWaiting);
      videoElement.removeEventListener('pause', onPause);
      videoElement.removeEventListener('ended', onPause);
      videoElement.removeEventListener('seeking', onSeeking);
      videoElement.removeEventListener('timeupdate', onTimeUpdate);
      videoElement.removeEventListener('durationchange', onDurationChange);
      videoElement.removeEventListener('volumechange', onVolumeChange);
      videoElement.removeEventListener('error', onNativeError);
      destroyHls();
      resetNativeVideoElement();
    };
  }, [
    videoRef,
    channelId,
    activeStreamUrl,
    allowPrivateNetworks,
    retryCounter,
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
