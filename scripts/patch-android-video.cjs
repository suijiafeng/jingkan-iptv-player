const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const EXPECTED_VERSION = "58.0.11";
const ANDROID_SOURCE = "android/src/main/java/expo/modules/video";
const hash = (source) => createHash("sha256").update(source).digest("hex");
const fail = (message) => {
  throw new Error(
    `${message} Review scripts/patch-android-video.cjs against the installed expo-video source before upgrading or rebuilding.`,
  );
};

function replaceExact(source, before, after, expectedCount = 1) {
  const parts = source.split(before);
  if (parts.length - 1 !== expectedCount)
    fail(`Android video patch expected ${expectedCount} exact source anchors.`);
  return parts.join(after);
}

function patchAudioFocusSource(source) {
  let patched = replaceExact(
    source,
    "  private var players: MutableList<WeakReference<VideoPlayer>> = mutableListOf()",
    "  private val players: MutableList<WeakReference<VideoPlayer>> = mutableListOf()",
  );
  patched = replaceExact(
    patched,
    "    get() = players.toList().any {",
    "    get() = snapshotPlayers().any {",
  );
  patched = replaceExact(
    patched,
    `  fun registerPlayer(player: VideoPlayer) {
    players.find { it.get() == player } ?: run {
      players.add(WeakReference(player))
    }
    player.addListener(this)`,
    `  fun registerPlayer(player: VideoPlayer) {
    synchronized(players) {
      players.find { it.get() == player } ?: run {
        players.add(WeakReference(player))
      }
    }
    player.addListener(this)`,
  );
  patched = replaceExact(
    patched,
    "    players.removeAll { it.get() == player }",
    `    synchronized(players) {
      players.removeAll { it.get() == player }
    }`,
  );
  patched = replaceExact(
    patched,
    "          players.forEach {",
    "          snapshotPlayers().forEach {",
    4,
  );
  patched = replaceExact(
    patched,
    "    val playersSnapshot = players.toList()",
    "    val playersSnapshot = snapshotPlayers()",
  );
  patched = replaceExact(
    patched,
    "  // Utils\n\n",
    `  // Utils

  // JSI construction/release and main-thread audio callbacks share this list.
  // Copy under the same lock as mutations; call player/audio APIs outside it.
  private fun snapshotPlayers(): List<WeakReference<VideoPlayer>> =
    synchronized(players) { players.toList() }

`,
  );
  return patched;
}

function patchPlaybackServiceSource(source) {
  let patched = replaceExact(
    source,
    "import java.lang.ref.WeakReference\n",
    "import java.lang.ref.WeakReference\nimport java.util.concurrent.atomic.AtomicLong\n",
  );
  patched = replaceExact(
    patched,
    "  companion object {\n",
    "  companion object {\n    private val nextSessionId = AtomicLong()\n\n",
  );
  // Media3 unregisters released sessions asynchronously. Each registration
  // needs its own ID while the previous controller is still disconnecting.
  patched = replaceExact(
    patched,
    '.setId("ExpoVideoPlaybackService_${player.hashCode()}")',
    '.setId("ExpoVideoPlaybackService_${nextSessionId.getAndIncrement()}")',
  );
  // Register with Media3 before exposing the session to the JSI close path.
  patched = replaceExact(
    patched,
    "        .build()\n\n      // Replace the basic media session",
    "        .build()\n      addSession(mediaSession)\n\n      // Replace the basic media session",
  );
  patched = replaceExact(
    patched,
    "      mediaSessions[player] = mediaSession\n      addSession(mediaSession)\n",
    "      mediaSessions[player] = mediaSession\n",
  );
  patched = replaceExact(
    patched,
    "  private var isForeground: Boolean = false\n",
    "  private var isForeground: Boolean = false\n  private var destroyed = false\n",
  );
  patched = replaceExact(
    patched,
    "      if (mediaSessions[player] != null) {",
    "      if (destroyed || mediaSessions[player] != null) {",
  );
  patched = replaceExact(
    patched,
    "  override fun onDestroy() {\n    cleanup()",
    "  override fun onDestroy() {\n    destroyed = true\n    cleanup()",
  );
  // The three cleanup callers are already on Main. Finish cleanup in place
  // so a queued registration cannot be cleared after it has run.
  return replaceExact(
    patched,
    `  private fun cleanup() {
    appContext.mainQueue.launch {
      stopForeground(Service.STOP_FOREGROUND_REMOVE)
      isForeground = false

      hideAllNotifications()

      val sessionsToRelease = mediaSessions.values.toList()
      mediaSessions.clear()
      for (session in sessionsToRelease) {
        session.release()
      }

      val notificationManager: NotificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        notificationManager.deleteNotificationChannel(CHANNEL_ID)
      }
    }
  }
`,
    `  @MainThread
  private fun cleanup() {
    stopForeground(Service.STOP_FOREGROUND_REMOVE)
    isForeground = false

    hideAllNotifications()

    val sessionsToRelease = mediaSessions.values.toList()
    mediaSessions.clear()
    mostRecentInteractionSession = null
    for (session in sessionsToRelease) {
      session.release()
    }

    val notificationManager: NotificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      notificationManager.deleteNotificationChannel(CHANNEL_ID)
    }
  }
`,
  );
}

function guardServiceRegistration(source) {
  let patched = replaceExact(
    source,
    "      if (destroyed || mediaSessions[player] != null) {",
    "      if (destroyed || videoPlayer.isClosed || mediaSessions[player] != null) {",
  );
  patched = replaceExact(
    patched,
    "      val session = mediaSessions.remove(player)\n      session?.release()",
    "      val session = mediaSessions.remove(player) ?: return@launch\n      session.release()",
  );
  return patched;
}

function patchPlaybackNotifications(source) {
  let patched = replaceExact(
    source,
    "      hidePlayerNotification(player)\n      val session = mediaSessions.remove(player) ?: return@launch\n      session.release()",
    `      val session = mediaSessions.remove(player) ?: return@launch
      hidePlayerNotification(player)
      if (mostRecentInteractionSession === session) {
        mostRecentInteractionSession = null
      }
      session.release()`,
  );
  patched = replaceExact(
    patched,
    "      if (startInForegroundRequired && session.wantsToShowNotification()) {",
    `      // Media3 can deliver an update after the old player is removed.
      if (destroyed || mediaSessions[session.player] !== session) return@launch
      if (startInForegroundRequired && session.wantsToShowNotification()) {`,
  );
  patched = replaceExact(
    patched,
    `
    val notificationManager: NotificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      notificationManager.deleteNotificationChannel(CHANNEL_ID)
    }
`,
    "",
  );
  return replaceExact(
    patched,
    "      notificationManager.createNotificationChannel(",
    `      // Android posts foreground notifications asynchronously. The channel
      // persists across player switches and service restarts.
      notificationManager.createNotificationChannel(`,
  );
}

function patchPlayerLifetime(source) {
  let patched = replaceExact(
    source,
    "import java.lang.ref.WeakReference\n",
    "import java.lang.ref.WeakReference\nimport java.util.concurrent.atomic.AtomicBoolean\n",
  );
  patched = replaceExact(
    patched,
    "  val serviceConnection = PlaybackServiceConnection(WeakReference(this), appContext)",
    `  private val closing = AtomicBoolean()
  internal val isClosed: Boolean get() = closing.get()
  // Binding counts before onServiceConnected delivers its callback.
  private var serviceBound = false
  val serviceConnection = PlaybackServiceConnection(WeakReference(this), appContext)`,
  );
  const begin = patched.indexOf("  override fun close() {");
  const end = patched.indexOf(
    "\n  override fun sharedObjectDidRelease()",
    begin,
  );
  if (begin < 0 || end < 0)
    fail("Android video patch could not find player cleanup.");
  patched =
    patched.slice(0, begin) +
    `  override fun close() {
    if (!closing.compareAndSet(false, true)) return

    // The view, service callbacks and ExoPlayer use the main looper. Keep
    // cleanup on that looper and retain it across React context reloads.
    GlobalScope.launch(Dispatchers.Main) {
      val attached = currentVideoView
      if (attached != null && attached.videoPlayer === this@VideoPlayer) {
        changeVideoView(null)
        attached.videoPlayer = null
      }
      keepScreenOnWhilePlaying = false
      intervalUpdateClock.interval = 0L
      synchronized(listeners) { listeners.clear() }

      if (serviceBound) {
        serviceBound = false
        try {
          appContext?.reactContext?.unbindService(serviceConnection)
        } catch (_: IllegalArgumentException) {
          // The React context may already have unbound the service on teardown.
        }
      }
      serviceConnection.playbackServiceBinder?.service?.unregisterPlayer(player)
      mediaSession.release()
      VideoManager.unregisterVideoPlayer(this@VideoPlayer)
      firstFrameEventGenerator.release()
      player.removeListener(playerListener)
      player.removeAnalyticsListener(analyticsListener)
      player.release()
      uncommittedSource = null
      commitedSource = null
    }
  }
` +
    patched.slice(end);
  patched = replaceExact(
    patched,
    "  fun prepare() {",
    "  fun prepare() {\n    if (isClosed) return",
  );
  patched = replaceExact(
    patched,
    "    if (serviceConnection.playbackServiceBinder?.service != null) {",
    "    if (isClosed) return false\n    if (serviceBound) {",
  );
  patched = replaceExact(
    patched,
    "    return serviceStarted",
    "    serviceBound = serviceStarted\n    return serviceStarted",
  );
  patched = replaceExact(
    patched,
    "  private fun serviceSetShowNotification(showNotification: Boolean) {",
    "  private fun serviceSetShowNotification(showNotification: Boolean) {\n    if (isClosed) return",
  );
  patched = replaceExact(
    patched,
    "  private fun sendEvent(event: PlayerEvent) {",
    "  private fun sendEvent(event: PlayerEvent) {\n    if (isClosed) return",
  );
  return patched;
}

function patchQueuedPlayerCommands(source) {
  let patched = replaceExact(
    source,
    "        appContext.mainQueue.launch {\n          ref.player.play()",
    "        appContext.mainQueue.launch {\n          if (ref.isClosed) return@launch\n          ref.player.play()",
  );
  patched = replaceExact(
    patched,
    "        appContext.mainQueue.launch {\n          ref.player.pause()",
    "        appContext.mainQueue.launch {\n          if (ref.isClosed) return@launch\n          ref.player.pause()",
  );
  patched = replaceExact(
    patched,
    "      ref.uncommittedSource = videoSource\n      ref.prepare()\n      promise?.resolve()",
    `      if (ref.isClosed) {
        promise?.resolve()
        return@launch
      }
      try {
        ref.uncommittedSource = videoSource
        ref.prepare()
        promise?.resolve()
      } catch (error: Exception) {
        if (promise == null) throw error
        promise.reject("ERR_VIDEO_REPLACE", "Could not prepare the video source", error)
      }`,
  );
  return replaceExact(
    patched,
    "    view.videoPlayer = player\n",
    "    view.videoPlayer = player?.takeUnless { it.isClosed }\n",
  );
}

function patchServiceConnection(source) {
  return replaceExact(
    source,
    "    val player = player.get() ?: return\n",
    "    val player = player.get()?.takeUnless { it.isClosed } ?: return\n",
  );
}

function patchVideoManagerKeepAwake(source) {
  return replaceExact(
    source,
    "  fun registerVideoView(videoView: VideoView) {\n    videoViews[videoView.videoViewId] = videoView\n",
    "  fun registerVideoView(videoView: VideoView) {\n    videoViews[videoView.videoViewId] = videoView\n    videoView.keepScreenOn = playersRequestingKeepAwake.isNotEmpty()\n",
  );
}

function patchVideoPlayerKeepAwake(source) {
  let patched = replaceExact(
    source,
    "    set(value) {\n      if (value) {",
    "    set(value) {\n      if (field == value) return\n      if (value) {",
  );
  patched = replaceExact(
    patched,
    "        if (isPlaying) {\n          VideoManager.requestKeepAwake(videoPlayer)\n        } else {",
    "        if (isPlaying || (videoPlayer.player.playWhenReady && videoPlayer.player.playbackState == Player.STATE_BUFFERING)) {\n          VideoManager.requestKeepAwake(videoPlayer)\n        } else {",
  );
  patched = replaceExact(
    patched,
    "      override fun onPlaybackStateChanged(playbackState: Int) {",
    `      override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        val videoPlayer = this@VideoPlayerKeepAwake.videoPlayer.get() ?: return
        val state = videoPlayer.player.playbackState
        if (playWhenReady && (state == Player.STATE_READY || state == Player.STATE_BUFFERING)) {
          VideoManager.requestKeepAwake(videoPlayer)
        } else if (!playWhenReady) {
          VideoManager.releaseKeepAwake(videoPlayer)
        }
      }

      override fun onPlaybackStateChanged(playbackState: Int) {`,
  );
  return replaceExact(
    patched,
    "          Player.STATE_ENDED, Player.STATE_IDLE -> {\n            VideoManager.requestKeepAwake(videoPlayer)\n          }",
    `          Player.STATE_ENDED -> {
            VideoManager.releaseKeepAwake(videoPlayer)
          }
          Player.STATE_IDLE -> {
            if (!videoPlayer.player.playWhenReady) {
              VideoManager.releaseKeepAwake(videoPlayer)
            }
          }`,
  );
}

function patchPlayerSleepDeadline(source) {
  let patched = replaceExact(source, "  private val closing = AtomicBoolean()\n", `  private val closing = AtomicBoolean()
  private val sleepHandler = android.os.Handler(android.os.Looper.getMainLooper())
  private var sleepDeadlineElapsed = 0L
  private val sleepAlarmManager by lazy {
    context.getSystemService(android.app.AlarmManager::class.java)
  }
  private val sleepAlarmListener = android.app.AlarmManager.OnAlarmListener {
    sleepHandler.post { checkSleepDeadline() }
  }
  private val sleepStop = Runnable { checkSleepDeadline() }

  private fun cancelSleepTimers() {
    sleepHandler.removeCallbacks(sleepStop)
    runCatching { sleepAlarmManager?.cancel(sleepAlarmListener) }
  }

  private fun checkSleepDeadline() {
    if (isClosed) return
    val target = sleepDeadlineElapsed
    if (target <= 0L) return
    val remaining = target - android.os.SystemClock.elapsedRealtime()
    if (remaining <= 0L) {
      cancelSleepTimers()
      close()
    } else {
      sleepHandler.removeCallbacks(sleepStop)
      sleepHandler.postDelayed(sleepStop, remaining)
    }
  }

  fun setSleepDeadline(timestamp: Long) {
    sleepHandler.post {
      if (isClosed) return@post
      val elapsedNow = android.os.SystemClock.elapsedRealtime()
      if (sleepDeadlineElapsed > 0L && sleepDeadlineElapsed <= elapsedNow) {
        cancelSleepTimers()
        close()
        return@post
      }
      cancelSleepTimers()
      if (timestamp <= 0L) {
        sleepDeadlineElapsed = 0L
        return@post
      }
      val delayMs = timestamp - System.currentTimeMillis()
      if (delayMs <= 0L) {
        sleepDeadlineElapsed = elapsedNow
        close()
        return@post
      }
      val target = elapsedNow + delayMs
      sleepDeadlineElapsed = target
      sleepHandler.postDelayed(sleepStop, delayMs)
      runCatching {
        sleepAlarmManager?.set(
          android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP,
          target,
          "expo-video-sleep",
          sleepAlarmListener,
          sleepHandler,
        )
      }
    }
  }
`);
  return replaceExact(patched,
    "    if (!closing.compareAndSet(false, true)) return\n",
    "    if (!closing.compareAndSet(false, true)) return\n    cancelSleepTimers()\n");
}

function patchModuleSleepDeadline(source) {
  return replaceExact(source, '      Property("staysActiveInBackground")\n', `      Function("setSleepTimerDeadline") { ref: VideoPlayer, timestamp: Double ->
        ref.setSleepDeadline(timestamp.toLong())
      }

      Property("staysActiveInBackground")
`);
}

function patchApplePlayerSleepDeadline(source) {
  return replaceExact(source, "  private let didRelease = Mutex(false)\n", `  private let didRelease = Mutex(false)
  private var sleepDeadlineUptime: TimeInterval = 0
  private var sleepStop: DispatchWorkItem?

  func setSleepDeadline(_ timestamp: Double) {
    runOnMainThread { [weak self] in
      guard let self, !self.hasBeenReleased else { return }
      let uptimeNow = ProcessInfo.processInfo.systemUptime
      self.sleepStop?.cancel()
      self.sleepStop = nil
      if self.sleepDeadlineUptime > 0 && self.sleepDeadlineUptime <= uptimeNow {
        self.releasePlayer()
        return
      }
      guard timestamp > 0 else {
        self.sleepDeadlineUptime = 0
        return
      }
      let delaySeconds = (timestamp - Date().timeIntervalSince1970 * 1000) / 1000
      if delaySeconds <= 0 {
        self.sleepDeadlineUptime = uptimeNow
        self.releasePlayer()
        return
      }
      self.sleepDeadlineUptime = uptimeNow + delaySeconds
      let stop = DispatchWorkItem { [weak self] in self?.releasePlayer() }
      self.sleepStop = stop
      DispatchQueue.main.asyncAfter(deadline: .now() + delaySeconds, execute: stop)
    }
  }
`).replace(
    "    observer?.notifyPlayerDeinit(player: self)\n",
    "    sleepStop?.cancel()\n    observer?.notifyPlayerDeinit(player: self)\n",
  );
}

function patchAppleModuleSleepDeadline(source) {
  return replaceExact(source, '      Property("staysActiveInBackground") { player -> Bool in\n', `      Function("setSleepTimerDeadline") { (player: VideoPlayer, timestamp: Double) in
        player.setSleepDeadline(timestamp)
      }

      Property("staysActiveInBackground") { player -> Bool in
`);
}

const OLD_ANDROID_SLEEP_BLOCK = `  private val closing = AtomicBoolean()
  private val sleepHandler = android.os.Handler(android.os.Looper.getMainLooper())
  private var sleepDeadline = 0L
  private val sleepStop = Runnable { close() }

  fun setSleepDeadline(timestamp: Long) {
    sleepHandler.post {
      if (isClosed) return@post
      val now = System.currentTimeMillis()
      if (sleepDeadline > 0L && sleepDeadline <= now) {
        close()
        return@post
      }
      sleepHandler.removeCallbacks(sleepStop)
      sleepDeadline = timestamp
      if (timestamp > 0L) {
        if (timestamp <= now) close()
        else sleepHandler.postDelayed(sleepStop, timestamp - now)
      }
    }
  }
`;

function upgradePlayerSleepDeadline(source) {
  const reverted = replaceExact(
    replaceExact(
      source,
      OLD_ANDROID_SLEEP_BLOCK,
      "  private val closing = AtomicBoolean()\n",
    ),
    "    if (!closing.compareAndSet(false, true)) return\n    sleepHandler.removeCallbacks(sleepStop)\n",
    "    if (!closing.compareAndSet(false, true)) return\n",
  );
  return patchPlayerSleepDeadline(reverted);
}

const OLD_APPLE_SLEEP_BLOCK = `  private let didRelease = Mutex(false)
  private var sleepDeadline: Double = 0
  private var sleepStop: DispatchWorkItem?

  func setSleepDeadline(_ timestamp: Double) {
    runOnMainThread { [weak self] in
      guard let self, !self.hasBeenReleased else { return }
      let now = Date().timeIntervalSince1970 * 1000
      self.sleepStop?.cancel()
      if (self.sleepDeadline > 0 && self.sleepDeadline <= now) || (timestamp > 0 && timestamp <= now) {
        self.releasePlayer()
        return
      }
      self.sleepDeadline = timestamp
      guard timestamp > 0 else { return }
      let stop = DispatchWorkItem { [weak self] in self?.releasePlayer() }
      self.sleepStop = stop
      DispatchQueue.main.asyncAfter(deadline: .now() + (timestamp - now) / 1000, execute: stop)
    }
  }
`;

function upgradeApplePlayerSleepDeadline(source) {
  const reverted = replaceExact(
    replaceExact(
      source,
      OLD_APPLE_SLEEP_BLOCK,
      "  private let didRelease = Mutex(false)\n",
    ),
    "    sleepStop?.cancel()\n    observer?.notifyPlayerDeinit(player: self)\n",
    "    observer?.notifyPlayerDeinit(player: self)\n",
  );
  return patchApplePlayerSleepDeadline(reverted);
}

const applePatches = [
  {
    file: "VideoPlayer.swift",
    original: "4a5f6498f6a4fca5e70ff92e9d4edd04b789d08fc72ad66c9622d4d3dbe75bc3",
    previous: {
      "3a5adabd8a4b2dc965cef9792e3c92d564258d9abbfc623626d9107deb7ba193":
        upgradeApplePlayerSleepDeadline,
    },
    patched: "b8ddfbccfe93a5dc1ff19b5493f248d6b08d7171fc8bc2d8f67660b545234be8",
    update: patchApplePlayerSleepDeadline,
  },
  { file: "VideoModule.swift", original: "f9cfae4f0e09e8587c8c6b2052ae7cc97f7d0e31dca689acd3301160b6a8ce05", patched: "bea3f4bcd3c1f4349fb99ef000637bc236e1af6aadccc0a997d8eb8a128802b3", update: patchAppleModuleSleepDeadline },
];

const patches = [
  {
    file: "managers/AudioFocusManager.kt",
    original:
      "650b80361503b474f53940b9ac3b7da47df9ea28244408b8bbd730939588eeb2",
    patched: "35737fde004eae139deb04715e9e064a1d9e8592b2558591243d588fd5b240a6",
    update: patchAudioFocusSource,
  },
  {
    file: "playbackService/ExpoVideoPlaybackService.kt",
    original:
      "f7797529a1dfe7e8f076bf437b50f700c6fbf9c5d0a63432531eeb56c1b33155",
    previous: {
      "e2ccfddd0ed6158bd1d05a5e3be55e67bdefddd92653b0f399998fc016b58327": (source) =>
        patchPlaybackNotifications(guardServiceRegistration(source)),
      "bfcc95c762ab7e65bb4343b0c4358215e00ced04fd96202569c6139889a8d9a3":
        patchPlaybackNotifications,
    },
    patched: "944e1017ac929655969b6856aa7d45628bc82d9c0bb38cb0ccf4e0b0ed685ae9",
    update: (source) =>
      patchPlaybackNotifications(
        guardServiceRegistration(patchPlaybackServiceSource(source)),
      ),
  },
  {
    file: "player/VideoPlayer.kt",
    original:
      "1d56ccd1c5483ff4d9148a926a84dd6a7d421a62fb76b3c0df5b6442cf7ae5a9",
    previous: {
      "1e99b09c29066935b43c4c3014ef6f9a27e236324c6ff116993a31418412daa0":
        patchPlayerSleepDeadline,
      "66e8ae3d31d2af3ba452d597c318c634cef2b7a7f0f67c786ec57a3682d806b4":
        upgradePlayerSleepDeadline,
    },
    patched: "8c08a6ead184c5851dc9cbbd87746ee9fcab83140988fec332fc861d30ec86d5",
    update: (source) => patchPlayerSleepDeadline(patchPlayerLifetime(source)),
  },
  {
    file: "VideoModule.kt",
    original:
      "85f677d7ea0697813050949ded63cf2bd7d4322538fc4ebfd0cdf93efa466d6e",
    previous: { "340f2204eff07215ad4431f5695f456683bd118ffa4f6f7241191483723f8ed0": patchModuleSleepDeadline },
    patched: "2e0ac3063c5bae334ab687eeeb9fe5852d76670de76bcd1042e9d0e9961e5124",
    update: (source) => patchModuleSleepDeadline(patchQueuedPlayerCommands(source)),
  },
  {
    file: "playbackService/PlaybackServiceConnection.kt",
    original:
      "235ae8a89a7b0c02b7e0d6c1bc5c6e911a1128b18b30b800f9a20e73318ddd56",
    patched: "b6e954978b8d44c7a0a74ddbb7867b453fac237a7d5738d89d451aca120b4f15",
    update: patchServiceConnection,
  },
  {
    file: "managers/VideoManager.kt",
    original:
      "1384ee3fa34b2f3966ddaeb269ba6e5df9a79bc594de8587b0c7673858a4fb73",
    patched: "911dd6e270efb145e2970c9de87b686c57fe3e65ce6ab3aad46e060d9cd2edc4",
    update: patchVideoManagerKeepAwake,
  },
  {
    file: "player/VideoPlayerKeepAwake.kt",
    original:
      "2d0cfb57b90ff1ae65f16b2fd97d079ad1294e26caa33e4c16e0dea6840712ee",
    patched: "311fce669cb0a93429c82a19f1172a9269c5d60cd4a487abb2f12f7aa34f87f1",
    update: patchVideoPlayerKeepAwake,
  },
];

module.exports = { patchAndroidVideo };

/** Called after dependency installation for Android and iOS playback builds. */
function patchAndroidVideo() {
  let packageFilename;
  try {
    packageFilename = require.resolve("expo-video/package.json");
  } catch {
    fail("The required expo-video dependency is not installed.");
  }
  const { version } = JSON.parse(fs.readFileSync(packageFilename, "utf8"));
  if (version !== EXPECTED_VERSION)
    fail(
      `Android video patch supports expo-video ${EXPECTED_VERSION}; found ${version}.`,
    );
  const sourceRoot = path.join(path.dirname(packageFilename), ANDROID_SOURCE);
  const changes = [];
  for (const patch of [
    ...patches.map((entry) => ({ ...entry, root: sourceRoot })),
    ...applePatches.map((entry) => ({ ...entry, root: path.join(path.dirname(packageFilename), "ios") })),
  ]) {
    const filename = path.join(patch.root, patch.file);
    const source = fs.readFileSync(filename, "utf8");
    const digest = hash(source);
    if (digest === patch.patched) continue;
    const update =
      digest === patch.original ? patch.update : patch.previous?.[digest];
    if (!update)
      fail(`Unrecognized ${patch.file} for expo-video ${version}.`);
    const updated = update(source);
    if (hash(updated) !== patch.patched)
      fail(`Android video patch output did not match reviewed ${patch.file}.`);
    changes.push({ filename, updated });
  }
  // Validate every input and output before writing any file.
  for (const { filename, updated } of changes)
    fs.writeFileSync(filename, updated, "utf8");
  return changes.length > 0;
}

if (require.main === module) {
  try {
    const changed = patchAndroidVideo();
    console.log(
      `Native video playback patch: ${changed ? "applied" : "already applied"}.`,
    );
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Android video patch failed.",
    );
    process.exitCode = 1;
  }
}
