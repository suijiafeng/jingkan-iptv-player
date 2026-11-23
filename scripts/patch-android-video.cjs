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

const patches = [
  {
    file: "managers/AudioFocusManager.kt",
    original: "650b80361503b474f53940b9ac3b7da47df9ea28244408b8bbd730939588eeb2",
    patched: "35737fde004eae139deb04715e9e064a1d9e8592b2558591243d588fd5b240a6",
    update: patchAudioFocusSource,
  },
  {
    file: "playbackService/ExpoVideoPlaybackService.kt",
    original: "f7797529a1dfe7e8f076bf437b50f700c6fbf9c5d0a63432531eeb56c1b33155",
    patched: "e2ccfddd0ed6158bd1d05a5e3be55e67bdefddd92653b0f399998fc016b58327",
    update: patchPlaybackServiceSource,
  },
];

/** Called after dependency installation for both Android targets; iOS code is untouched. */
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
  for (const patch of patches) {
    const filename = path.join(sourceRoot, patch.file);
    const source = fs.readFileSync(filename, "utf8");
    const digest = hash(source);
    if (digest === patch.patched) continue;
    if (digest !== patch.original)
      fail(`Unrecognized ${patch.file} for expo-video ${version}.`);
    const updated = patch.update(source);
    if (hash(updated) !== patch.patched)
      fail(`Android video patch output did not match reviewed ${patch.file}.`);
    changes.push({ filename, updated });
  }
  // Validate every input and output before writing either file.
  for (const { filename, updated } of changes)
    fs.writeFileSync(filename, updated, "utf8");
  return changes.length > 0;
}

if (require.main === module) {
  try {
    const changed = patchAndroidVideo();
    console.log(
      `Android video playback patch: ${changed ? "applied" : "already applied"}.`,
    );
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Android video patch failed.",
    );
    process.exitCode = 1;
  }
}
