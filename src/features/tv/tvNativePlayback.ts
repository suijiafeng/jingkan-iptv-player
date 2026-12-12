import type { VideoPlayer, VideoPlayerEvents, VideoSource } from "expo-video";
import type { PlaybackController } from "../player/playbackController";
import { setNativeSleepDeadline } from "../player/sleepTimer";
import { classifyPlayerError } from "../player/sourceFailover";
import type { createStreamFormatCache } from "../player/streamFormat";

export interface TvNativeAttemptProps {
  uri: string;
  channelId: string;
  title: string;
  attemptId: number;
  controller: PlaybackController;
}

export interface TvVideoSurface {
  player: VideoPlayer;
  key: number;
  play: () => void;
  firstFrame: () => void;
}

const STOP_CONFIRM_MS = 400;

export class TvNativePlayback {
  private player?: VideoPlayer;
  private sleepDeadline: number | null = null;
  private stopAttempt?: () => void;
  private queue: Promise<void> = Promise.resolve();
  private generation = 0;

  constructor(
    private readonly createPlayer: () => VideoPlayer,
    private readonly formats: ReturnType<typeof createStreamFormatCache>,
    private readonly present: (surface: TvVideoSurface | null) => void,
  ) {}

  setSleepDeadline(deadline: number | null) {
    this.sleepDeadline = deadline;
    if (this.player) setNativeSleepDeadline(this.player, deadline);
  }

  private enqueue(task: () => Promise<void>) {
    const result = this.queue.then(task);
    this.queue = result.catch(() => {});
    return result;
  }

  private release(player: VideoPlayer) {
    if (this.player !== player) return;
    this.player = undefined;
    try {
      player.release();
    } catch {
      // The operating system may already have closed the player.
    }
  }

  dispose() {
    this.stopAttempt?.();
    if (this.player) this.release(this.player);
    this.queue = Promise.resolve();
  }

  start({
    uri,
    channelId,
    title,
    attemptId,
    controller,
  }: TvNativeAttemptProps) {
    this.stopAttempt?.();
    const generation = ++this.generation;
    const sourceTag = `tv-attempt-${generation}`;
    const abort = new AbortController();
    const subscriptions: { remove: () => void }[] = [];
    const current = () =>
      !abort.signal.aborted &&
      controller.isCurrentAttempt(attemptId) &&
      (this.sleepDeadline === null || Date.now() < this.sleepDeadline);
    let player: VideoPlayer | undefined;
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    const cancelStop = () => clearTimeout(stopTimer);
    const reportError = (message?: string) => {
      if (!current()) return;
      const httpStatus = /\bResponse code:\s*([45]\d{2})\b/i.exec(
        message ?? "",
      )?.[1];
      if (httpStatus)
        controller.diagnostic("player_http_error", attemptId, httpStatus);
      const kind = classifyPlayerError(message);
      if (kind === "media") this.formats.invalidate(uri);
      controller.nativeStatus(attemptId, "error", kind);
    };
    const reportSetupError = () => {
      if (!current()) return;
      controller.diagnostic("player_setup_failed", attemptId);
      reportError();
    };

    const stop = () => {
      if (abort.signal.aborted) return;
      abort.abort();
      cancelStop();
      this.stopAttempt = undefined;
      this.present(null);
      for (const subscription of subscriptions) {
        try {
          subscription.remove();
        } catch {
          controller.diagnostic("player_listener_remove_failed", attemptId);
        }
      }
      const previous = player;
      if (!previous) return;
      try {
        previous.pause();
      } catch {
        this.release(previous);
        return;
      }
      // Clear the old request even while we are sniffing the next stream.
      void this.enqueue(async () => {
        if (this.player !== previous) return;
        try {
          await previous.replaceAsync(null);
        } catch {
          this.release(previous);
        }
      });
    };
    this.stopAttempt = stop;
    if (!current()) return stop;

    void this.formats
      .resolve(uri, abort.signal)
      .then((contentType) =>
        this.enqueue(async () => {
          if (!current()) return;
          if (!this.player) {
            controller.diagnostic("player_create_begin", attemptId, channelId);
            this.player = this.createPlayer();
            setNativeSleepDeadline(this.player, this.sleepDeadline);
            controller.diagnostic("player_created", attemptId);
          } else {
            controller.diagnostic("tv_player_reused", attemptId);
          }
          const native = this.player;
          player = native;
          let sourceMatches = false;
          let replaced = false;
          let started = false;
          let firstFrameReported = false;
          let earlyError: string | undefined;
          const acceptsEvents = () => started && current();
          const listen = <Event extends keyof VideoPlayerEvents>(
            event: Event,
            listener: VideoPlayerEvents[Event],
          ) => {
            subscriptions.push(native.addListener(event, listener));
          };
          const begin = () => {
            if (!sourceMatches || !replaced || started || !current()) return;
            if (native.status === "error") {
              reportError(earlyError);
              return;
            }
            started = true;
            this.present({
              player: native,
              key: generation,
              play: () => {
                if (!acceptsEvents()) return;
                try {
                  native.play();
                } catch {
                  reportSetupError();
                }
              },
              firstFrame: () => {
                if (!acceptsEvents() || firstFrameReported) return;
                firstFrameReported = true;
                controller.diagnostic("player_first_frame", attemptId);
                controller.nativeFirstFrame(attemptId);
              },
            });
          };

          listen("sourceChange", ({ source }) => {
            if (
              current() &&
              source &&
              typeof source === "object" &&
              source.metadata?.artist === sourceTag
            ) {
              sourceMatches = true;
              try {
                begin();
              } catch {
                reportSetupError();
              }
            }
          });
          listen("statusChange", ({ status, error }) => {
            if (!current() || status !== native.status) return;
            if (status === "error") {
              // Expo can emit this before sourceChange. Hold it until the
              // replacement and its matching source are both confirmed.
              earlyError = error?.message;
              if (sourceMatches && replaced) reportError(earlyError);
              return;
            }
            earlyError = undefined;
            if (acceptsEvents()) {
              if (status !== "readyToPlay") cancelStop();
              controller.nativeStatus(attemptId, status);
            }
          });
          listen("playingChange", ({ isPlaying }) => {
            if (!acceptsEvents() || isPlaying !== native.playing) return;
            cancelStop();
            if (isPlaying) controller.nativeStarted(attemptId);
            else if (native.status === "readyToPlay")
              stopTimer = setTimeout(() => {
                if (
                  acceptsEvents() &&
                  !native.playing &&
                  native.status === "readyToPlay"
                )
                  controller.nativeStopped(attemptId);
              }, STOP_CONFIRM_MS);
          });
          listen("timeUpdate", ({ currentTime }) => {
            if (acceptsEvents() && native.playing)
              controller.nativeProgress(attemptId, currentTime);
          });
          listen("playToEnd", () => {
            if (!acceptsEvents() || native.status !== "idle") return;
            cancelStop();
            controller.nativeEnded(attemptId);
          });
          const source: VideoSource = {
            uri,
            useCaching: false,
            // Expo echoes metadata in sourceChange, including retries of the same URI.
            metadata: { title, artist: sourceTag },
            ...(contentType === "auto" ? {} : { contentType }),
          };
          controller.diagnostic("player_load_begin", attemptId, contentType);
          try {
            await native.replaceAsync(source);
          } catch (reason: unknown) {
            reportError(reason instanceof Error ? reason.message : undefined);
            return;
          }
          replaced = true;
          begin();
        }),
      )
      .catch(reportSetupError);
    return stop;
  }
}
