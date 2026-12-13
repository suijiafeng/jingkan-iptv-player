const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  INITIAL_PLAY_TIMEOUT_MS,
  FALLBACK_CONNECT_TIMEOUT_MS,
  STALLED_PLAY_TIMEOUT_MS,
  LIVE_RECONNECT_LIMIT,
  LIVE_RECONNECT_WINDOW_MS,
  PlaybackController,
} = require("../src/features/player/playbackController.ts");

const connected = { type: "WIFI", isConnected: true };
const disconnected = { type: "NONE", isConnected: false };

function createController(testContext, remoteAllowed = true) {
  const controller = new PlaybackController({
    remoteAllowed,
    mobileWarning: false,
    checkNetwork: async () => connected,
    isAppActive: () => true,
    onStarted: () => {},
  });
  testContext.after(() => controller.dispose());
  return controller;
}

test("只在首帧或播放进度推进后记住线路，忽略旧尝试的迟到事件", async (context) => {
  const controller = createController(context);
  let verified = 0;
  controller.setOnVerified(() => verified++);
  await controller.requestPlay();
  const first = controller.getSnapshot().attemptId;
  controller.nativeStarted(first);
  assert.equal(verified, 0);
  controller.nativeFirstFrame(first);
  controller.nativeFirstFrame(first);
  assert.equal(verified, 1);
  await controller.requestPlay();
  const second = controller.getSnapshot().attemptId;
  controller.nativeFirstFrame(first);
  controller.nativeStarted(second);
  controller.nativeProgress(second, 0);
  assert.equal(verified, 1);
  controller.nativeProgress(second, 1);
  assert.equal(verified, 2);
});

test("确认断网可覆盖已结束的尝试，联网恢复不会自行起播", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  for (const terminal of ["error", "timeout", "ended"]) {
    const controller = createController(context);
    await controller.requestPlay();
    const { attemptId } = controller.getSnapshot();
    assert.notEqual(attemptId, null);
    if (terminal === "error")
      controller.nativeStatus(attemptId, "error", "network");
    else if (terminal === "timeout")
      context.mock.timers.tick(INITIAL_PLAY_TIMEOUT_MS);
    else {
      for (let count = 0; count <= LIVE_RECONNECT_LIMIT; count += 1) {
        const current = controller.getSnapshot().attemptId;
        controller.nativeStarted(current);
        controller.nativeEnded(current);
        if (count < LIVE_RECONNECT_LIMIT) await Promise.resolve();
      }
    }
    assert.equal(controller.getSnapshot().phase, terminal);
    controller.networkChanged(disconnected);
    const offline = controller.getSnapshot();
    assert.deepEqual(offline, { phase: "offline", attemptId: null });
    controller.networkChanged(connected);
    assert.equal(controller.getSnapshot(), offline);
  }
});

test("播放后持续缓冲会超时，正常进度、用户暂停或换台会取消旧计时", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createController(context);
  const begin = async () => {
    await controller.requestPlay();
    const id = controller.getSnapshot().attemptId;
    controller.nativeStarted(id);
    return id;
  };
  const first = await begin();
  controller.nativeStatus(first, "loading");
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS - 1);
  controller.nativeStatus(first, "loading");
  context.mock.timers.tick(1);
  assert.equal(controller.getSnapshot().phase, "timeout");
  const second = await begin();
  controller.nativeProgress(second, 1);
  controller.nativeProgress(second, 2);
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS - 1);
  controller.nativeProgress(second, 3);
  context.mock.timers.tick(1);
  assert.equal(controller.getSnapshot().phase, "playing");
  controller.userPaused(second);
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS);
  assert.equal(controller.getSnapshot().phase, "paused");
  await controller.requestPlay();
  const third = controller.getSnapshot().attemptId;
  controller.nativeStatus(second, "loading");
  controller.nativeProgress(second, 4);
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS);
  assert.equal(controller.getSnapshot().attemptId, third);
  controller.nativeStarted(third);
  controller.nativeProgress(third, 1);
  controller.nativeProgress(third, 2);
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS);
  assert.equal(controller.getSnapshot().phase, "timeout");
});

test("首帧后进度始终为零且没有缓冲事件时，达到卡顿阈值才超时", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createController(context);
  controller.setHasFallback(true);
  await controller.requestPlay();
  const id = controller.getSnapshot().attemptId;
  controller.nativeFirstFrame(id);
  controller.nativeProgress(id, 0);
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS - 1);
  controller.nativeProgress(id, 0);
  assert.equal(controller.getSnapshot().phase, "playing");
  context.mock.timers.tick(1);
  assert.equal(controller.getSnapshot().phase, "timeout");
});

test("已有备用地址时，已起播线路的媒体故障直接交给自动切线", async (context) => {
  const controller = createController(context);
  controller.setHasFallback(true);
  await controller.requestPlay();
  const id = controller.getSnapshot().attemptId;
  controller.nativeStarted(id);
  controller.nativeStatus(id, "error", "media");
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().failure, "media");
});

test("延迟读取到备用线路时沿用原连接起点，单路等待时间不变", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const controller = createController(context);
  await controller.requestPlay();
  context.mock.timers.tick(5000);
  controller.setHasFallback(true);
  context.mock.timers.tick(FALLBACK_CONNECT_TIMEOUT_MS - 5001);
  assert.equal(controller.getSnapshot().phase, "connecting");
  context.mock.timers.tick(1);
  assert.equal(controller.getSnapshot().phase, "timeout");
  controller.setHasFallback(false);
  await controller.requestPlay();
  context.mock.timers.tick(INITIAL_PLAY_TIMEOUT_MS - 1);
  assert.equal(controller.getSnapshot().phase, "connecting");
  context.mock.timers.tick(1);
  assert.equal(controller.getSnapshot().phase, "timeout");
});

test("断网不会改变已暂停或禁止联网的播放状态", async (context) => {
  const controller = createController(context);
  for (const reason of ["manual", "background"]) {
    await controller.requestPlay();
    controller.pause(reason);
    const paused = controller.getSnapshot();
    controller.networkChanged(disconnected);
    controller.networkChanged(connected);
    assert.equal(controller.getSnapshot(), paused);
  }
  const blocked = createController(context, false);
  const snapshot = blocked.getSnapshot();
  blocked.networkChanged(disconnected);
  assert.equal(blocked.getSnapshot(), snapshot);
});

test("已起播线路后续缓冲超时会保留已播放标记，避免将可用线路记为死链", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createController(context);
  await controller.requestPlay();
  const id = controller.getSnapshot().attemptId;
  controller.nativeStarted(id);
  controller.nativeStatus(id, "loading");
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS - 1);
  assert.equal(controller.getSnapshot().phase, "buffering");
  context.mock.timers.tick(1);
  assert.deepEqual(controller.getSnapshot(), {
    phase: "timeout",
    attemptId: null,
    played: true,
  });
});

test("原位暂停恢复后立即进入缓冲监控，恢复期间报错或超时不会被暂停态吞掉", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const controller = createController(context);
  await controller.requestPlay();
  const first = controller.getSnapshot().attemptId;
  assert.equal(controller.resume(first), false);
  controller.nativeStarted(first);
  assert.equal(controller.userPaused(first), true);
  assert.equal(controller.resume(first), true);
  assert.equal(controller.getSnapshot().phase, "buffering");
  controller.nativeStatus(first, "error", "network");
  assert.deepEqual(controller.getSnapshot(), {
    phase: "error",
    attemptId: null,
    failure: "network",
    played: true,
  });

  await controller.requestPlay();
  const second = controller.getSnapshot().attemptId;
  controller.nativeStarted(second);
  assert.equal(controller.userPaused(second), true);
  assert.equal(controller.resume(second), true);
  context.mock.timers.tick(STALLED_PLAY_TIMEOUT_MS);
  assert.deepEqual(controller.getSnapshot(), {
    phase: "timeout",
    attemptId: null,
    played: true,
  });
});

test("本轮备用线路耗尽后不再报告存在未试备用线路", () => {
  const {
    advanceRound,
    hasUntriedFallback,
  } = require("../src/features/player/sourceFailover.ts");
  const sources = [
    { id: "a", groupKey: "g", streamUrl: "https://example.com/a.m3u8" },
    { id: "b", groupKey: "g", streamUrl: "https://example.com/b.m3u8" },
  ];
  assert.equal(hasUntriedFallback(sources, sources[0], null), true);
  const step = advanceRound(null, sources[0], sources, "timeout");
  assert.equal(step.next?.id, "b");
  assert.equal(hasUntriedFallback(sources, step.next, step.round), false);
});

test("安卓视频补丁在视图延迟挂载与直播缓冲期间同步保持屏幕常亮", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { patchAndroidVideo } = require("../scripts/patch-android-video.cjs");
  patchAndroidVideo();
  assert.equal(patchAndroidVideo(), false);
  const root = path.join(
    path.dirname(require.resolve("expo-video/package.json")),
    "android/src/main/java/expo/modules/video",
  );
  const manager = fs.readFileSync(
    path.join(root, "managers/VideoManager.kt"),
    "utf8",
  );
  const keepAwake = fs.readFileSync(
    path.join(root, "player/VideoPlayerKeepAwake.kt"),
    "utf8",
  );
  assert.match(
    manager,
    /fun registerVideoView\(videoView: VideoView\) \{\s*videoViews\[videoView\.videoViewId\] = videoView\s*videoView\.keepScreenOn = playersRequestingKeepAwake\.isNotEmpty\(\)/,
  );
  assert.match(keepAwake, /override fun onPlayWhenReadyChanged/);
  assert.match(keepAwake, /Player\.STATE_BUFFERING/);
});

function createMobileLifecycle(
  context,
  backgroundAllowed,
  recoverOnForeground = true,
  options = {},
) {
  let active = true;
  const controller = new PlaybackController({
    remoteAllowed: true,
    mobileWarning: false,
    backgroundAllowed,
    recoverOnForeground,
    checkNetwork: async () => connected,
    isAppActive: () => active,
    onStarted: () => {},
    ...options,
  });
  context.after(() => controller.dispose());
  return {
    controller,
    appState(state) {
      active = state === "active";
      controller.appStateChanged(state);
    },
    async start() {
      await controller.requestPlay();
      const id = controller.getSnapshot().attemptId;
      controller.nativeFirstFrame(id);
      return id;
    },
  };
}

test("退到后台关闭播放时，回前台只重新连接一次，并忽略旧实例的事件", async (context) => {
  const { controller, appState, start } = createMobileLifecycle(context, false);
  const old = await start();
  appState("inactive");
  appState("background");
  assert.deepEqual(controller.getSnapshot(), {
    phase: "paused",
    pauseReason: "background",
    attemptId: null,
  });
  appState("active");
  appState("active");
  await Promise.resolve();
  const next = controller.getSnapshot();
  assert.equal(next.phase, "connecting");
  assert.equal(next.attemptId, old + 2);
  controller.nativeStopped(old);
  controller.nativeFirstFrame(next.attemptId);
  assert.equal(controller.getSnapshot().phase, "playing");
});

test("开启后台播放时保留健康的实例，系统中断时才重连", async (context) => {
  const { controller, appState, start } = createMobileLifecycle(context, true);
  const old = await start();
  appState("background");
  appState("active");
  assert.equal(controller.getSnapshot().attemptId, old);
  appState("background");
  controller.nativeStopped(old);
  assert.equal(controller.getSnapshot().pauseReason, "interrupted");
  appState("active");
  await Promise.resolve();
  assert.equal(controller.getSnapshot().phase, "connecting");
  assert.notEqual(controller.getSnapshot().attemptId, old);
});

test("手机息屏断网，回前台仍离线；网络恢复后自动连接一次", async (context) => {
  for (const backgroundAllowed of [false, true]) {
    let network = connected;
    const { controller, appState, start } = createMobileLifecycle(
      context,
      backgroundAllowed,
      true,
      {
        checkNetwork: async () => network,
      },
    );
    const old = await start();
    appState("background");
    network = disconnected;
    controller.networkChanged(network);
    appState("active");
    await Promise.resolve();
    assert.equal(controller.getSnapshot().phase, "offline");
    network = connected;
    controller.networkChanged(network);
    const next = controller.getSnapshot();
    assert.equal(next.phase, "connecting");
    assert.notEqual(next.attemptId, old);
    controller.networkChanged(network);
    controller.nativeFirstFrame(old);
    assert.equal(controller.getSnapshot(), next);
    controller.nativeFirstFrame(next.attemptId);
    assert.equal(controller.getSnapshot().phase, "playing");
  }
});

test("前台重新查询漏报的断网，后台恢复网络后在下次打开时检查流量策略", async (context) => {
  let network = connected;
  const { controller, appState, start } = createMobileLifecycle(
    context,
    true,
    true,
    {
      mobileWarning: true,
      checkNetwork: async () => network,
    },
  );
  await start();
  appState("background");
  network = disconnected;
  appState("active");
  await Promise.resolve();
  assert.equal(controller.getSnapshot().phase, "offline");
  appState("background");
  network = { type: "CELLULAR", isConnected: true };
  controller.networkChanged(network);
  assert.equal(controller.getSnapshot().phase, "offline");
  appState("active");
  await Promise.resolve();
  assert.equal(controller.getSnapshot().phase, "cellular");
});

test("前台迟到的网络查询不会覆盖新事件，手动暂停和撤销权限不会被唤醒", async (context) => {
  let finish;
  const { controller, appState } = createMobileLifecycle(context, true, true, {
    checkNetwork: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const play = controller.requestPlay();
  finish(connected);
  await play;
  const id = controller.getSnapshot().attemptId;
  controller.nativeStarted(id);
  appState("background");
  appState("active");
  controller.networkChanged(connected);
  finish(disconnected);
  await Promise.resolve();
  assert.equal(controller.getSnapshot().phase, "playing");
  controller.userPaused(id);
  controller.networkChanged(disconnected);
  appState("background");
  controller.networkChanged(connected);
  appState("active");
  assert.equal(controller.getSnapshot().pauseReason, "manual");
  controller.setPolicy(false, false);
  controller.networkChanged(disconnected);
  controller.networkChanged(connected);
  assert.equal(controller.getSnapshot().phase, "blocked");
});

test("原生停止事件晚于前台事件仍恢复，之后不会反复重连", async (context) => {
  const { controller, appState, start } = createMobileLifecycle(context, true);
  const old = await start();
  appState("background");
  appState("active");
  controller.nativeStopped(old);
  await Promise.resolve();
  const next = controller.getSnapshot().attemptId;
  assert.notEqual(next, old);
  controller.nativeFirstFrame(next);
  controller.nativeStopped(next);
  assert.equal(controller.getSnapshot().pauseReason, "interrupted");
});

test("手动暂停不被后台或重新打开小窗覆盖，允许重试系统暂停", async (context) => {
  const {
    shouldCloseWhenReturning,
  } = require("../src/features/player/playbackController.ts");
  const { controller, appState, start } = createMobileLifecycle(context, false);
  const old = await start();
  assert.equal(controller.userPaused(old), true);
  appState("background");
  appState("active");
  assert.equal(controller.getSnapshot().pauseReason, "manual");
  assert.equal(shouldCloseWhenReturning(controller.getSnapshot()), true);
  assert.equal(controller.retryAfterInterruption(), false);
  const resumed = await start();
  controller.nativeStopped(resumed);
  assert.equal(shouldCloseWhenReturning(controller.getSnapshot()), false);
  assert.equal(controller.retryAfterInterruption(), true);
  await Promise.resolve();
  assert.equal(controller.getSnapshot().phase, "connecting");
});

test("没有开启前台自动恢复的电视控制器维持原行为", async (context) => {
  const { controller, appState, start } = createMobileLifecycle(
    context,
    false,
    false,
  );
  await start();
  appState("background");
  appState("active");
  assert.equal(controller.getSnapshot().pauseReason, "background");
});

test("直播流周期性触发结束事件时自动重连，短时高频结束有界停止且不唤醒手动暂停", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000 });
  const cellular = { type: "CELLULAR", isConnected: true };
  const controller = new PlaybackController({
    hasFallback: true,
    remoteAllowed: true,
    mobileWarning: true,
    checkNetwork: async () => cellular,
    isAppActive: () => true,
    onStarted: () => {},
  });
  context.after(() => controller.dispose());

  const playFor = (attemptId, durationMs) => {
    controller.nativeFirstFrame(attemptId);
    for (let elapsed = 2_000; elapsed <= durationMs; elapsed += 2_000) {
      context.mock.timers.tick(2_000);
      controller.nativeProgress(attemptId, elapsed / 1_000);
    }
  };
  // 用户首次确认使用移动网络播放后，每隔三四分钟遇到流末尾（EOF/#EXT-X-ENDLIST）可持续自动重连
  await controller.requestPlay(true);
  for (let cycle = 0; cycle < 5; cycle += 1) {
    const attemptId = controller.getSnapshot().attemptId;
    assert.notEqual(attemptId, null);
    playFor(attemptId, 180_000);
    controller.nativeEnded(attemptId);
    await Promise.resolve();
    assert.equal(controller.getSnapshot().phase, "connecting");
    assert.notEqual(controller.getSnapshot().attemptId, attemptId);
  }

  // 手动原位暂停期间收到流结束事件只释放实例并保持暂停，不会自动恢复播放
  const pausedAttempt = controller.getSnapshot().attemptId;
  controller.nativeFirstFrame(pausedAttempt);
  assert.equal(controller.userPaused(pausedAttempt), true);
  controller.nativeEnded(pausedAttempt);
  assert.deepEqual(controller.getSnapshot(), {
    phase: "paused",
    pauseReason: "manual",
    attemptId: null,
    played: true,
  });

  // 先收到未播放被记为 interrupted，随后同次尝试补发结束事件时仍自动重连
  context.mock.timers.tick(LIVE_RECONNECT_WINDOW_MS);
  await controller.requestPlay(true);
  const interruptedAttempt = controller.getSnapshot().attemptId;
  controller.nativeFirstFrame(interruptedAttempt);
  controller.nativeStopped(interruptedAttempt);
  assert.equal(controller.getSnapshot().pauseReason, "interrupted");
  controller.nativeEnded(interruptedAttempt);
  await Promise.resolve();
  assert.equal(controller.getSnapshot().phase, "connecting");

  // 短时间内连续结束超过配额时有界进入 ended，避免短视频垫片死循环
  const activeAttempt = controller.getSnapshot().attemptId;
  playFor(activeAttempt, LIVE_RECONNECT_WINDOW_MS);
  controller.nativeEnded(activeAttempt);
  await Promise.resolve();
  for (let count = 1; count <= LIVE_RECONNECT_LIMIT; count += 1) {
    const current = controller.getSnapshot().attemptId;
    assert.notEqual(current, null);
    controller.nativeFirstFrame(current);
    context.mock.timers.tick(5_000);
    controller.nativeEnded(current);
    if (count < LIVE_RECONNECT_LIMIT) {
      await Promise.resolve();
      assert.equal(controller.getSnapshot().phase, "connecting");
    }
  }
  assert.deepEqual(controller.getSnapshot(), {
    phase: "ended",
    attemptId: null,
    played: true,
  });
});
