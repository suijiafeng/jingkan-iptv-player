const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  INITIAL_PLAY_TIMEOUT_MS,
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
      controller.nativeStarted(attemptId);
      controller.nativeEnded(attemptId);
    }
    assert.equal(controller.getSnapshot().phase, terminal);
    controller.networkChanged(disconnected);
    const offline = controller.getSnapshot();
    assert.deepEqual(offline, { phase: "offline", attemptId: null });
    controller.networkChanged(connected);
    assert.equal(controller.getSnapshot(), offline);
  }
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
