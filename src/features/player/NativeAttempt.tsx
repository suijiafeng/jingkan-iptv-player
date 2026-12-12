import { t } from "../../i18n/core";
import React, { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet } from "react-native";
import {
  createVideoPlayer,
  VideoView,
  type VideoContentFit,
  type VideoPlayer,
  type VideoSource,
  type VideoTrack,
  isPictureInPictureSupported,
} from "expo-video";
import type { MediaHandle } from "./mediaHandle";
import { PlaybackController } from "./playbackController";
import { classifyPlayerError } from "./sourceFailover";
import { resolveContentType } from "./streamFormat";

import { setNativeSleepDeadline } from "./sleepTimer";

interface Props {
  audioOnly?: boolean;
  muted?: boolean;
  /** 播放器音量，范围为 0 到 1；由全屏右侧边缘拖动设置。 */
  volume?: number;
  backgroundAllowed?: boolean;
  sleepDeadline?: number | null;
  title?: string;
  contentFit?: VideoContentFit;
  uri: string;
  channelId: string;
  attemptId: number;
  controller: PlaybackController;
  /** 应用自己的覆盖控件通过此句柄驱动播放、暂停和跳转。 */
  media?: MediaHandle;
  onVideoSize?: (size: VideoTrack["size"]) => void;
}

/** 未播放状态需持续多久，才判断为暂停。 */
const STOP_CONFIRM_MS = 400;

// 这是目标值，不保证能缓存这么多：直播清单窗口外可能没有后续分片，
// 直播窗口以外的片段无法预读，因此实际可保留的缓冲通常更短。
// 大小限制优先于缓冲时长，对高码率电视流尤其重要。
// expo-video 会在首次起播和缓冲停顿后继续时都应用 minBufferForPlayback；
// 卡顿时；2.5 秒可避免 1～2 秒缓冲在抖动网络上造成的反复卡顿与恢复
// 减少网络抖动造成的反复卡顿，同时保持换台响应速度。
const playbackBuffer = (audioOnly: boolean) => ({
  preferredForwardBufferDuration: audioOnly ? 45 : 25,
  minBufferForPlayback: 2.5,
  maxBufferBytes: (audioOnly ? 16 : 32) * 1024 * 1024,
  prioritizeTimeOverSizeThreshold: false,
});

/** 一次尝试只持有一个播放器实例，绝不替换上一频道的实例。 */
export function NativeAttempt({
  uri,
  channelId,
  attemptId,
  controller,
  media,
  onVideoSize,
  backgroundAllowed = false,
  sleepDeadline = null,
  title = t("app.shortName"),
  contentFit = "contain",
  muted = false,
  volume = 1,
  audioOnly = false,
}: Props) {
  const [player, setPlayer] = useState<VideoPlayer | null>(null);
  const view = useRef<VideoView>(null);
  const backgroundPolicy = useRef(backgroundAllowed);
  const mutePolicy = useRef(muted);
  const volumePolicy = useRef(volume);
  const audioPolicy = useRef(audioOnly);
  const pipActive = useRef(false);
  const exitPictureInPicture = useRef<(() => void) | null>(null);
  const pendingPip = useRef<{
    resolve: () => void;
    reject: () => void;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const alive = useRef(false);
  const firstFrameReported = useRef(false);
  const currentInstance = useRef<VideoPlayer | null>(null);
  const deadlineRef = useRef(sleepDeadline);
  useEffect(() => {
    deadlineRef.current = sleepDeadline;
    const instance = currentInstance.current;
    if (instance) setNativeSleepDeadline(instance, sleepDeadline);
  }, [sleepDeadline]);
  useEffect(() => {
    audioPolicy.current = audioOnly;
    const native = currentInstance.current;
    if (!native) return;
    try {
      native.keepScreenOnWhilePlaying = !audioOnly;
      native.bufferOptions = playbackBuffer(audioOnly);
      native.timeUpdateEventInterval = audioOnly ? 5 : 2;
    } catch {
      controller.nativeStatus(attemptId, "error");
    }
  }, [audioOnly, controller, attemptId]);
  useEffect(() => {
    mutePolicy.current = muted;
    if (!currentInstance.current) return;
    try {
      currentInstance.current.muted = muted;
    } catch {
      controller.nativeStatus(attemptId, "error");
    }
  }, [muted, controller, attemptId]);
  useEffect(() => {
    volumePolicy.current = volume;
    if (!currentInstance.current) return;
    try {
      currentInstance.current.volume = volume;
    } catch {
      controller.nativeStatus(attemptId, "error");
    }
  }, [volume, controller, attemptId]);
  useEffect(() => {
    backgroundPolicy.current = backgroundAllowed;
    if (!currentInstance.current) return;
    try {
      currentInstance.current.staysActiveInBackground =
        backgroundAllowed || pipActive.current || !!pendingPip.current;
      currentInstance.current.showNowPlayingNotification =
        backgroundAllowed || pipActive.current || !!pendingPip.current;
    } catch {
      controller.nativeStatus(attemptId, "error");
    }
  }, [backgroundAllowed, controller, attemptId]);

  useEffect(() => {
    alive.current = true;
    let live = true;
    let instance: VideoPlayer | undefined;
    firstFrameReported.current = false;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;
    // 收到未播放报告后，先等待以确认是否只是缓冲。
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    const cancelStop = () => {
      if (stopTimer !== undefined) clearTimeout(stopTimer);
      stopTimer = undefined;
    };
    let settleExit: (() => void) | undefined;
    const sniff = new AbortController();
    const subscriptions: { remove: () => void }[] = [];
    const current = () => live && controller.isCurrentAttempt(attemptId);
    try {
      // 先创建空实例：控制器允许后，才向它提供媒体来源。
      controller.diagnostic("player_create_begin", attemptId, channelId);
      instance = createVideoPlayer(null);
      controller.diagnostic("player_created", attemptId);
      const ownedPlayer = instance;
      const confirmStopped = () => {
        cancelStop();
        stopTimer = setTimeout(() => {
          stopTimer = undefined;
          if (
            current() &&
            !ownedPlayer.playing &&
            ownedPlayer.status === "readyToPlay"
          )
            controller.nativeStopped(attemptId);
        }, STOP_CONFIRM_MS);
      };
      currentInstance.current = instance;
      setNativeSleepDeadline(ownedPlayer, deadlineRef.current);
      ownedPlayer.audioMixingMode = "doNotMix";
      ownedPlayer.muted = mutePolicy.current;
      ownedPlayer.volume = volumePolicy.current;
      ownedPlayer.staysActiveInBackground = backgroundPolicy.current;
      ownedPlayer.showNowPlayingNotification = backgroundPolicy.current;
      ownedPlayer.allowsExternalPlayback = false;
      ownedPlayer.keepScreenOnWhilePlaying = !audioPolicy.current;
      ownedPlayer.bufferOptions = playbackBuffer(audioPolicy.current);
      ownedPlayer.loop = false;
      // 降低原生桥接频率；纯音频模式无需高频更新覆盖层时间轴。
      ownedPlayer.timeUpdateEventInterval = audioPolicy.current ? 5 : 2;
      settleExit = () => {
        if (exitTimer !== undefined) clearTimeout(exitTimer);
        exitTimer = undefined;
        if (!live) return;
        pipActive.current = false;
        media?.setPictureInPicture(ownedPlayer, false);
        ownedPlayer.staysActiveInBackground = backgroundPolicy.current;
        ownedPlayer.showNowPlayingNotification = backgroundPolicy.current;
        controller.setPictureInPicture(attemptId, false);
      };
      exitPictureInPicture.current = () => {
        if (exitTimer !== undefined) clearTimeout(exitTimer);
        // Android 可能在 React Native 收到 onResume 之前报告退出画中画。
        // 在这段有界的事件顺序差内保留同一次播放尝试；真正的
        // 在关闭后台播放时，系统小窗被关闭后仍会延迟一秒暂停。
        if (AppState.currentState === "active") settleExit?.();
        else exitTimer = setTimeout(() => settleExit?.(), 1000);
      };
      media?.attach(ownedPlayer);
      media?.attachPictureInPicture(ownedPlayer, async () => {
        if (!current() || !view.current || !isPictureInPictureSupported())
          throw new Error("Picture in picture unavailable");
        if (pendingPip.current || pipActive.current) return;
        // 原生调用之前先预留状态：Android 可能将 Activity 切到后台
        // 然后才向 JavaScript 发送 onPictureInPictureStart。
        controller.setPictureInPicture(attemptId, true);
        ownedPlayer.staysActiveInBackground = true;
        ownedPlayer.showNowPlayingNotification = true;
        let entryTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await new Promise<void>((resolve, reject) => {
            const failed = () => reject(new Error("Picture in picture failed"));
            entryTimer = setTimeout(failed, 5000);
            pendingPip.current = { resolve, reject: failed, timer: entryTimer };
            void view.current!.startPictureInPicture().catch(failed);
          });
        } catch {
          if (current()) {
            ownedPlayer.staysActiveInBackground = backgroundPolicy.current;
            ownedPlayer.showNowPlayingNotification = backgroundPolicy.current;
            controller.setPictureInPicture(attemptId, false);
          }
          throw new Error("Picture in picture failed");
        } finally {
          if (entryTimer !== undefined) clearTimeout(entryTimer);
          pendingPip.current = null;
        }
      });
      subscriptions.push(
        ownedPlayer.addListener("statusChange", ({ status, error }) => {
          if (!current()) return;
          if (status !== "readyToPlay") cancelStop();
          media?.sample(ownedPlayer);
          // 只有粗粒度错误分类离开这个闭包，原始错误消息不会外传。
          if (status === "error") {
            const http = /\bResponse code:\s*([45]\d{2})\b/i.exec(
              error?.message ?? "",
            )?.[1];
            if (http)
              controller.diagnostic("player_http_error", attemptId, http);
          }
          controller.nativeStatus(
            attemptId,
            status,
            classifyPlayerError(error?.message),
          );
        }),
        ownedPlayer.addListener("timeUpdate", ({ currentTime }) => {
          if (!current()) return;
          media?.sample(ownedPlayer);
          controller.nativeProgress(attemptId, currentTime);
        }),
        ownedPlayer.addListener("playingChange", ({ isPlaying }) => {
          if (!current()) return;
          cancelStop();
          if (isPlaying) controller.nativeStarted(attemptId);
          else if (ownedPlayer.status === "readyToPlay")
            // 卡顿可能先报告未播放，随后才报告加载中
            // 状态；只有就绪时持续发生的暂停才算播放被中断
            // 否则会被误认为“音频被其它应用占用”。
            confirmStopped();
        }),
        ownedPlayer.addListener("playToEnd", () => {
          if (!current()) return;
          cancelStop();
          controller.nativeEnded(attemptId);
        }),
        AppState.addEventListener("change", (state) => {
          if (!live) return;
          if (state === "active") {
            if (exitTimer !== undefined) settleExit?.();
            controller.appStateChanged(state);
            if (!current() || controller.getSnapshot().phase === "paused")
              return;
            // JS 恢复时原生播放器可能已停下，期间的状态事件不一定会重发。
            const status = ownedPlayer.status;
            if (status === "readyToPlay") {
              if (ownedPlayer.playing) controller.nativeStarted(attemptId);
              else confirmStopped();
            } else if (status === "idle") {
              controller.nativeStopped(attemptId);
            } else {
              controller.nativeStatus(attemptId, status);
            }
          }
          if (state !== "active" && !controller.canContinueOutsideApp()) {
            // 在 React 提交控制器卸载之前，先同步暂停。
            ownedPlayer.pause();
            controller.appStateChanged(state);
          }
        }),
      );
      if (onVideoSize) {
        subscriptions.push(
          ownedPlayer.addListener("videoTrackChange", ({ videoTrack }) => {
            if (current() && videoTrack) onVideoSize(videoTrack.size);
          }),
        );
      }
      // 这个 effect 持有外部原生资源，因此不能在
      // 不能在渲染过程中创建；构造完成后再向 VideoView 提供句柄。
      setPlayer(ownedPlayer);
      const canLoad = () =>
        current() && (deadlineRef.current === null || Date.now() < deadlineRef.current);
      if (canLoad()) {
        // 对没有后缀的地址，先做一次限制为 1 KiB 的格式探测；
        // 否则 ExoPlayer 会把无扩展名的 HLS 当作普通文件打开。
        void resolveContentType(uri, sniff.signal)
          .then((contentType) => {
            if (!canLoad()) return;
            const source: VideoSource = {
              uri,
              useCaching: false,
              metadata: { title },
              ...(contentType === "auto" ? {} : { contentType }),
            };
            controller.diagnostic("player_load_begin", attemptId, contentType);
            return ownedPlayer.replaceAsync(source).then(() => {
              if (canLoad()) ownedPlayer.play();
            });
          })
          .catch((reason: unknown) => {
            // Expo 58 只提供 PlayerError.message；不能据此声称已取得 HTTP 状态码、
            // 过期或认证状态不能根据厂商的非结构化错误字符串推断。
            if (current())
              controller.nativeStatus(
                attemptId,
                "error",
                classifyPlayerError(
                  reason instanceof Error ? reason.message : null,
                ),
              );
          });
      }
    } catch {
      controller.diagnostic("player_setup_failed", attemptId);
      if (current()) controller.nativeStatus(attemptId, "error");
    }
    return () => {
      alive.current = false;
      live = false;
      if (exitTimer !== undefined) clearTimeout(exitTimer);
      cancelStop();
      exitPictureInPicture.current = null;
      if (pendingPip.current) {
        clearTimeout(pendingPip.current.timer);
        pendingPip.current.reject();
        pendingPip.current = null;
      }
      pipActive.current = false;
      controller.setPictureInPicture(attemptId, false);
      sniff.abort();
      currentInstance.current = null;
      for (const subscription of subscriptions) {
        try {
          subscription.remove();
        } catch {
          controller.diagnostic("player_listener_remove_failed", attemptId);
        }
      }
      if (instance) {
        controller.diagnostic("player_release_begin", attemptId);
        media?.detach(instance);
        try {
          instance.pause();
        } catch {
          /* 原生对象可能已经销毁。 */
        }
        try {
          instance.release();
          controller.diagnostic("player_release_requested", attemptId);
        } catch {
          controller.diagnostic("player_release_failed", attemptId);
        }
      }
    };
  }, [uri, channelId, attemptId, controller, media, title, onVideoSize]);

  if (!player) return null;
  return (
    <VideoView
      ref={view}
      testID="native-video-view"
      player={player}
      style={[StyleSheet.absoluteFill, audioOnly && { opacity: 0 }]}
      contentFit={contentFit}
      surfaceType="textureView"
      // 应用为两种模式绘制同一层覆盖控件；原生控件会额外添加一层
      // 否则会出现第二层不同步的控件，并拦截换台手势。
      nativeControls={false}
      fullscreenOptions={{ enable: false }}
      allowsPictureInPicture
      startsPictureInPictureAutomatically={false}
      allowsVideoFrameAnalysis={false}
      onPictureInPictureStart={() => {
        if (
          player !== currentInstance.current ||
          !controller.isCurrentAttempt(attemptId)
        )
          return;
        pipActive.current = true;
        pendingPip.current?.resolve();
        controller.setPictureInPicture(attemptId, true);
        media?.setPictureInPicture(player, true);
      }}
      onPictureInPictureStop={() => {
        if (currentInstance.current && player === currentInstance.current) {
          exitPictureInPicture.current?.();
        }
      }}
      useExoShutter
      onFirstFrameRender={() => {
        if (alive.current && player === currentInstance.current) {
          if (!firstFrameReported.current) {
            firstFrameReported.current = true;
            controller.diagnostic("player_first_frame", attemptId);
          }
          controller.nativeFirstFrame(attemptId);
        }
      }}
    />
  );
}
