import android.app.DownloadManager
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipFile

class JingkanAppUpdatePackage : ReactPackage {
  @Suppress("OVERRIDE_DEPRECATION")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(JingkanAppUpdateModule(reactContext), JingkanDiagnosticsModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<in Nothing, in Nothing>> = emptyList()
}

class JingkanUpdateFileProvider : FileProvider()

class JingkanAppUpdateModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private data class Patch(val url: String, val size: Long, val sha256: String, val baseSha256: String)

  private class Download(
    val token: String,
    val systemId: Long,
    val source: File,
    val verifiedFile: File,
    val spec: AppUpdateSpec,
    val patch: Patch?,
  ) {
    val transferSize = patch?.size ?: spec.sizeBytes
    val cancelled = AtomicBoolean(false)
    val stateLock = Any()
    val verificationLock = Any()
    @Volatile var verified = false
    @Volatile var installing = false
    var installRequested = false
  }

  private val work = Executors.newFixedThreadPool(2)
  private val main = Handler(Looper.getMainLooper())
  private val isTv = reactContext.packageName == AppUpdatePolicy.TV_PACKAGE
  private val downloads = ConcurrentHashMap<String, Download>()
  private val lifecycleLock = Any()
  private val initializationLock = Any()
  private val preferences by lazy {
    reactApplicationContext.getSharedPreferences("jingkan_app_update", Context.MODE_PRIVATE)
  }
  @Volatile private var initialized = false
  @Volatile private var invalidated = false

  override fun getName() = "JingkanAppUpdate"

  private fun manager(): DownloadManager =
    reactApplicationContext.getSystemService(DownloadManager::class.java)
      ?: throw AppUpdateFailure("E_UPDATE_UNAVAILABLE", "Android download service is unavailable")

  private fun requireUpdate(condition: Boolean, code: String, message: String) =
    AppUpdatePolicy.requireUpdate(condition, code, message)

  private fun reject(promise: Promise, error: Exception, fallback: String) {
    if (error is AppUpdateFailure) promise.reject(error.code, error.message)
    else promise.reject(fallback, "The Android update operation could not be completed")
  }

  private fun async(promise: Promise, code: String, action: () -> Unit) {
    if (invalidated) {
      promise.reject("E_UPDATE_UNAVAILABLE", "The update session has ended")
      return
    }
    try {
      work.execute {
        try {
          requireUpdate(!invalidated, "E_UPDATE_CANCELLED", "The update session has ended")
          ensureInitialized()
          action()
        } catch (error: Exception) {
          reject(promise, error, code)
        }
      }
    } catch (_: RejectedExecutionException) {
      promise.reject("E_UPDATE_UNAVAILABLE", "The update session has ended")
    }
  }

  private fun pendingIds() = preferences.getStringSet("downloads", emptySet()).orEmpty().toMutableSet()

  private fun rememberId(id: Long, add: Boolean) = synchronized(initializationLock) {
    val ids = pendingIds()
    if (add) ids.add(id.toString()) else ids.remove(id.toString())
    requireUpdate(preferences.edit().putStringSet("downloads", ids).commit(),
      "E_UPDATE_UNAVAILABLE", "Unable to save the update download session")
  }

  /** Only IDs and files created by this module are ever removed. */
  private fun ensureInitialized() = synchronized(initializationLock) {
    if (!initialized) {
      val ids = pendingIds().mapNotNull { it.toLongOrNull() }
      if (ids.isNotEmpty()) manager().remove(*ids.toLongArray())
      requireUpdate(preferences.edit().remove("downloads").commit(),
        "E_UPDATE_UNAVAILABLE", "Unable to reset the previous update session")
      val external = reactApplicationContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
      if (external != null) cleanOldFiles(File(external, "app-updates"), 0)
      // An installer can still be reading yesterday's verified private APK after
      // a React host restart. Keep recent private files until they age out.
      cleanOldFiles(File(reactApplicationContext.filesDir, "app-updates"), 24 * 60 * 60 * 1000L)
      initialized = true
    }
  }

  private fun cleanOldFiles(directory: File, maxAge: Long) {
    val name = Regex("[a-f0-9-]{36}\\.(?:apk(?:\\.partial)?|jkd)")
    for (file in directory.listFiles().orEmpty()) {
      if (file.isFile && name.matches(file.name) &&
          System.currentTimeMillis() - file.lastModified() >= maxAge) {
        requireUpdate(file.delete() || !file.exists(), "E_UPDATE_UNAVAILABLE", "Unable to remove an old update file")
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun packageInfo(): PackageInfo = reactApplicationContext.packageManager.getPackageInfo(
    reactApplicationContext.packageName,
    if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES,
  )

  @Suppress("DEPRECATION")
  private fun version(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

  @Suppress("DEPRECATION")
  private fun canInstall(): Boolean = try {
    if (Build.VERSION.SDK_INT >= 26) reactApplicationContext.packageManager.canRequestPackageInstalls()
    else Settings.Secure.getInt(reactApplicationContext.contentResolver, Settings.Secure.INSTALL_NON_MARKET_APPS, 0) == 1
  } catch (error: RuntimeException) {
    if (!isTv) throw error
    // Some TV firmware exposes only a global switch. Never report a failed query as granted.
    false
  }

  private fun checkInstallPermission(askInstaller: Boolean) {
    // On TV the user can explicitly ask the system installer to handle authorization
    // when the firmware does not expose Android's per-app permission screen.
    if (isTv && askInstaller) return
    requireUpdate(canInstall(), "E_UPDATE_PERMISSION", "Allow installation from this application first")
  }

  @ReactMethod
  fun getInstalledInfo(promise: Promise) = async(promise, "E_UPDATE_UNAVAILABLE") {
    for (download in downloads.values.filter { !it.spec.remoteTv && it.cancelled.get() }) cancel(download)
    val info = packageInfo()
    promise.resolve(Arguments.createMap().apply {
      putString("packageName", info.packageName)
      putString("versionName", info.versionName.orEmpty())
      putDouble("versionCode", version(info).toDouble())
      putInt("sdkInt", Build.VERSION.SDK_INT)
      putArray("supportedAbis", Arguments.fromArray(Build.SUPPORTED_ABIS))
      putBoolean("canInstall", canInstall())
      putBoolean("supportsDelta", true)
    })
  }

  @ReactMethod
  fun startDownload(options: ReadableMap, promise: Promise) =
    enqueueDownload(options, promise, remoteTv = false)

  @ReactMethod
  fun startTvDownload(options: ReadableMap, promise: Promise) =
    enqueueDownload(options, promise, remoteTv = true)

  private fun enqueueDownload(options: ReadableMap, promise: Promise, remoteTv: Boolean) {
    // ReadableMap belongs to the bridge call. Copy its fields before dispatching.
    val title: String
    val description: String
    val (spec, patch) = try {
      val release = AppUpdatePolicy.spec(
        options.getString("apkUrl").orEmpty(), options.getString("sha256").orEmpty(),
        options.getDouble("sizeBytes"), options.getDouble("versionCode"),
        options.getString("packageName").orEmpty(), reactApplicationContext.packageName,
        if (remoteTv) 0L else version(packageInfo()), remoteTv,
      )
      val delta = if (options.hasKey("patchUrl") && !options.isNull("patchUrl")) {
        requireUpdate(!remoteTv, "E_UPDATE_PACKAGE", "A remote TV install requires a full APK")
        requireUpdate(
          options.hasKey("patchSizeBytes") && !options.isNull("patchSizeBytes") &&
            options.hasKey("baseVersionCode") && !options.isNull("baseVersionCode"),
          "E_UPDATE_SIZE", "Missing patch metadata",
        )
        val size = options.getDouble("patchSizeBytes")
        val digest = options.getString("patchSha256").orEmpty()
        val baseDigest = options.getString("baseSha256").orEmpty()
        val baseVersion = options.getDouble("baseVersionCode")
        requireUpdate(size.isFinite() && size >= 1 && size < release.sizeBytes && size % 1.0 == 0.0,
          "E_UPDATE_SIZE", "Invalid patch size")
        requireUpdate(AppUpdatePolicy.validHash(digest) && AppUpdatePolicy.validHash(baseDigest),
          "E_UPDATE_HASH", "Invalid patch checksum")
        requireUpdate(baseVersion.isFinite() && baseVersion == version(packageInfo()).toDouble(),
          "E_UPDATE_VERSION", "The installed version does not match the patch")
        Patch(AppUpdatePolicy.patchUrl(release.apkUrl, options.getString("patchUrl").orEmpty()),
          size.toLong(), digest, baseDigest)
      } else null
      title = options.getString("title")?.trim().takeUnless { it.isNullOrEmpty() } ?: "Jingkan update"
      description = options.getString("description")?.trim().takeUnless { it.isNullOrEmpty() }
        ?: "Downloading app installation package"
      release to delta
    } catch (error: Exception) {
      reject(promise, error, "E_UPDATE_UNAVAILABLE")
      return
    }
    async(promise, "E_UPDATE_UNAVAILABLE") {
      // Replacing the TV download must not interrupt a pending phone update, or vice versa.
      for (download in downloads.values.filter { it.spec.remoteTv == remoteTv }) cancel(download)
      val token = UUID.randomUUID().toString()
      val external = reactApplicationContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
        ?: throw AppUpdateFailure("E_UPDATE_UNAVAILABLE", "Application download storage is unavailable")
      val destination = "app-updates/$token." + if (patch == null) "apk" else "jkd"
      val source = File(external, destination)
      val verified = File(reactApplicationContext.filesDir, "app-updates/$token.apk")
      requireUpdate(source.parentFile?.let { it.mkdirs() || it.isDirectory } == true,
        "E_UPDATE_UNAVAILABLE", "Unable to create application download storage")
      val request = DownloadManager.Request(Uri.parse(patch?.url ?: spec.apkUrl))
        .setMimeType(if (patch == null) "application/vnd.android.package-archive" else "application/octet-stream")
        .setTitle(title)
        .setDescription(description)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
        .setAllowedOverMetered(true)
        .setAllowedOverRoaming(false)
        .setDestinationInExternalFilesDir(reactApplicationContext, Environment.DIRECTORY_DOWNLOADS, destination)
      val id = manager().enqueue(request)
      try {
        rememberId(id, true)
        synchronized(lifecycleLock) {
          requireUpdate(!invalidated, "E_UPDATE_CANCELLED", "The update session has ended")
          downloads[token] = Download(token, id, source, verified, spec, patch)
        }
        promise.resolve(token)
      } catch (error: Exception) {
        try { manager().remove(id) } catch (_: Exception) { /* Stored ID is retried on the next launch. */ }
        throw error
      }
    }
  }

  private fun current(token: String): Download = downloads[token]
    ?.also { ensureCurrent(it) }
    ?: throw AppUpdateFailure("E_UPDATE_CANCELLED", "The update download is no longer active")

  private fun ensureCurrent(download: Download) = requireUpdate(
    !invalidated && !download.cancelled.get() && downloads[download.token] === download,
    "E_UPDATE_CANCELLED", "The update download was cancelled",
  )

  private data class Progress(val status: String, val bytes: Long, val total: Long, val reason: String? = null)

  private fun progress(download: Download): Progress {
    ensureCurrent(download)
    if (download.verified) return Progress("complete", download.transferSize, download.transferSize)
    val query = manager().query(DownloadManager.Query().setFilterById(download.systemId))
      ?: throw AppUpdateFailure("E_UPDATE_UNAVAILABLE", "The Android download query is unavailable")
    query.use { cursor ->
      requireUpdate(cursor.moveToFirst(), "E_UPDATE_UNAVAILABLE", "The Android download no longer exists")
      val status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
      val bytes = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)).coerceAtLeast(0)
      val total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
      if (bytes > download.transferSize || total > 0 && total != download.transferSize) {
        cancel(download)
        throw AppUpdateFailure("E_UPDATE_SIZE", "Downloaded APK size does not match the release")
      }
      val state = when (status) {
        DownloadManager.STATUS_PENDING -> "pending"
        DownloadManager.STATUS_RUNNING -> "downloading"
        DownloadManager.STATUS_PAUSED -> "paused"
        DownloadManager.STATUS_SUCCESSFUL -> "complete"
        DownloadManager.STATUS_FAILED -> "failed"
        else -> throw AppUpdateFailure("E_UPDATE_UNAVAILABLE", "Android returned an unknown download state")
      }
      val reason = if (state == "failed" || state == "paused")
        cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON)).toString() else null
      return Progress(state, bytes, if (total > 0) total else download.transferSize, reason)
    }
  }

  @ReactMethod
  fun getDownload(token: String, promise: Promise) = async(promise, "E_UPDATE_UNAVAILABLE") {
    val state = progress(current(token))
    promise.resolve(Arguments.createMap().apply {
      putString("status", state.status)
      putDouble("downloadedBytes", state.bytes.toDouble())
      putDouble("totalBytes", state.total.toDouble())
      state.reason?.let { putString("reason", it) }
    })
  }

  private fun checksum(file: File, download: Download, destination: File? = null,
    expectedSize: Long = download.spec.sizeBytes): String {
    requireUpdate(file.isFile && file.length() == expectedSize,
      "E_UPDATE_SIZE", "Downloaded APK length does not match the release")
    val digest = MessageDigest.getInstance("SHA-256")
    var bytes = 0L
    file.inputStream().use { input ->
      val output = destination?.outputStream()
      try {
        val buffer = ByteArray(128 * 1024)
        while (true) {
          ensureCurrent(download)
          val count = input.read(buffer)
          if (count < 0) break
          bytes += count
          requireUpdate(bytes <= expectedSize, "E_UPDATE_SIZE", "Downloaded APK is larger than the release")
          digest.update(buffer, 0, count)
          output?.write(buffer, 0, count)
        }
      } finally { output?.close() }
    }
    requireUpdate(bytes == expectedSize, "E_UPDATE_SIZE", "Downloaded APK ended before the expected length")
    return digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
  }

  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo): Set<String> {
    // Compare the actual current APK signers, including all simultaneous signers.
    // A past certificate from a rotation history alone does not authorize an update.
    val certificates = if (Build.VERSION.SDK_INT >= 28)
      info.signingInfo?.apkContentsSigners else info.signatures
    return certificates.orEmpty().map { signature ->
      MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }.toSet()
  }

  @Suppress("DEPRECATION")
  private fun archiveInfo(file: File): PackageInfo {
    // Some Android frameworks only collect archive certificates when the legacy
    // flag is present, even when callers request modern SigningInfo as well.
    return reactApplicationContext.packageManager.getPackageArchiveInfo(file.absolutePath,
      if (Build.VERSION.SDK_INT >= 28)
        (PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES)
      else PackageManager.GET_SIGNATURES)
      ?: throw AppUpdateFailure("E_UPDATE_PACKAGE", "Android could not read the downloaded APK")
  }

  /** The offline TV package has no release manifest. Read all metadata from the signed APK. */
  internal fun validatedTvVersion(file: File): Pair<String, Long> {
    val archive = archiveInfo(file)
    requireUpdate(archive.packageName == AppUpdatePolicy.TV_PACKAGE,
      "E_UPDATE_PACKAGE", "Expected the Jingkan TV package")
    val versionCode = version(archive)
    val name = archive.versionName.orEmpty()
    requireUpdate(versionCode in 1..2_100_000_000L && Regex("[0-9][A-Za-z0-9.+-]{0,63}").matches(name),
      "E_UPDATE_VERSION", "Invalid TV APK version")
    val apkSigners = signers(archive)
    requireUpdate(apkSigners.isNotEmpty() && apkSigners == signers(packageInfo()),
      "E_UPDATE_SIGNATURE", "The TV APK signer does not match this application")
    return name to versionCode
  }

  private fun validateApk(file: File, download: Download) {
    val archive = archiveInfo(file)
    val installed = packageInfo()
    AppUpdatePolicy.validatePackage(download.spec, archive.packageName, version(archive),
      installed.packageName, version(installed), signers(archive), signers(installed))
    // Both releases use the same signing key. Only the TV can enforce its own SDK and ABI.
    if (download.spec.remoteTv) return
    requireUpdate(archive.applicationInfo?.let { it.minSdkVersion <= Build.VERSION.SDK_INT } == true,
      "E_UPDATE_ANDROID_VERSION", "The downloaded APK needs a newer Android version")
    val abis = mutableSetOf<String>()
    ZipFile(file).use { apk ->
      val entries = apk.entries()
      while (entries.hasMoreElements()) {
        ensureCurrent(download)
        val name = entries.nextElement().name
        if (name.startsWith("lib/") && name.endsWith(".so"))
          name.split('/').getOrNull(1)?.let { abis.add(it) }
      }
    }
    requireUpdate(abis.isEmpty() || Build.SUPPORTED_ABIS.any { abis.contains(it) },
      "E_UPDATE_ABI", "The downloaded APK does not support this device architecture")
  }

  private fun verify(download: Download, install: Boolean = false) = synchronized(download.verificationLock) {
    ensureCurrent(download)
    if (install) {
      requireUpdate(download.verified, "E_UPDATE_INSTALL", "Verify the downloaded APK before installing")
      requireUpdate(checksum(download.verifiedFile, download) == download.spec.sha256,
        "E_UPDATE_HASH", "Verified APK checksum no longer matches the release")
      validateApk(download.verifiedFile, download)
    } else {
      requireUpdate(progress(download).status == "complete", "E_UPDATE_UNAVAILABLE", "The update download is not complete")
      download.verified = false
      val partial = File(download.verifiedFile.path + ".partial")
      requireUpdate(partial.parentFile?.let { it.mkdirs() || it.isDirectory } == true,
        "E_UPDATE_UNAVAILABLE", "Unable to create private update storage")
      try {
        val patch = download.patch
        val digest = if (patch == null) checksum(download.source, download, partial) else {
          val base = File(reactApplicationContext.applicationInfo.sourceDir)
          requireUpdate(base.length() in 1..AppUpdatePolicy.MAX_BYTES &&
            checksum(base, download, expectedSize = base.length()) == patch.baseSha256,
            "E_UPDATE_HASH", "Installed APK does not match the patch")
          requireUpdate(checksum(download.source, download, expectedSize = patch.size) == patch.sha256,
            "E_UPDATE_HASH", "Downloaded patch checksum does not match the release")
          AppUpdateDelta.apply(base, download.source, partial, download.spec.sizeBytes) { ensureCurrent(download) }
          checksum(partial, download)
        }
        requireUpdate(digest == download.spec.sha256,
          "E_UPDATE_HASH", "Downloaded APK checksum does not match the release")
        validateApk(partial, download)
        synchronized(download.stateLock) {
          ensureCurrent(download)
          requireUpdate(partial.renameTo(download.verifiedFile), "E_UPDATE_UNAVAILABLE", "Unable to save the verified APK")
          download.verified = true
        }
      } finally { partial.delete() }
    }
    ensureCurrent(download)
  }

  @ReactMethod
  fun verifyDownload(token: String, promise: Promise) = async(promise, "E_UPDATE_UNAVAILABLE") {
    verify(current(token))
    promise.resolve(null)
  }

  /** Native worker only. Recheck the private APK just before transferring it to the TV. */
  internal fun verifiedTvApk(token: String): File {
    val download = current(token)
    requireUpdate(download.spec.remoteTv, "E_UPDATE_PACKAGE", "Expected a remote TV download")
    verify(download, install = true)
    return download.verifiedFile
  }

  /** Cancellation and publication of the copied APK must not race. */
  internal fun commitSavedTvApk(token: String, sha256: String, publish: () -> Unit) {
    val download = current(token)
    synchronized(download.stateLock) {
      ensureCurrent(download)
      requireUpdate(download.spec.remoteTv && download.verified && download.spec.sha256 == sha256,
        "E_UPDATE_HASH", "The copied TV APK does not match this download")
      publish()
    }
  }

  private fun cancel(download: Download) {
    synchronized(download.stateLock) {
      if (download.installing) return
      download.cancelled.set(true)
      download.verified = false
    }
    // Keep the ID persisted if the service fails, so the next launch can remove it.
    var failure: Exception? = null
    try {
      manager().remove(download.systemId)
      rememberId(download.systemId, false)
    } catch (error: Exception) { failure = error }
    for (file in listOf(download.source, download.verifiedFile, File(download.verifiedFile.path + ".partial"))) {
      if (file.exists() && !file.delete())
        failure = AppUpdateFailure("E_UPDATE_UNAVAILABLE", "Unable to remove a cancelled update file")
    }
    failure?.let { throw it }
    // Retain cancelled records on failure so another cancel/start/check can retry
    // service removal without waiting for the whole app process to restart.
    downloads.remove(download.token, download)
  }

  @ReactMethod
  fun cancelDownload(token: String, promise: Promise) {
    // Invalidate immediately, even if a worker is hashing this APK right now.
    val download = downloads[token]
    if (download != null) synchronized(download.stateLock) {
      if (!download.installing) download.cancelled.set(true)
    }
    async(promise, "E_UPDATE_UNAVAILABLE") {
      if (download != null) cancel(download)
      promise.resolve(null)
    }
  }

  @ReactMethod
  fun openInstallSettings(promise: Promise) {
    main.post {
      try {
        requireUpdate(!invalidated, "E_UPDATE_CANCELLED", "The update session has ended")
        val intents = buildList {
          if (Build.VERSION.SDK_INT >= 26) {
            val uri = Uri.fromParts("package", reactApplicationContext.packageName, null)
            add(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, uri))
            if (isTv) add(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES))
          }
          if (isTv || Build.VERSION.SDK_INT < 26) add(Intent(Settings.ACTION_SECURITY_SETTINGS))
          if (isTv) add(Intent(Settings.ACTION_SETTINGS))
        }
        val opened = intents.any { intent ->
          try {
            reactApplicationContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
          } catch (_: RuntimeException) {
            // A vendor can omit a settings activity or restrict it to system apps.
            false
          }
        }
        requireUpdate(opened, "E_UPDATE_SETTINGS", "No accessible installation settings screen")
        promise.resolve(null)
      } catch (error: Exception) { reject(promise, error, "E_UPDATE_SETTINGS") }
    }
  }

  @ReactMethod
  fun installDownload(token: String, askInstaller: Boolean, promise: Promise) = async(promise, "E_UPDATE_INSTALL") {
    val download = current(token)
    requireUpdate(!download.spec.remoteTv, "E_UPDATE_PACKAGE", "A remote TV download cannot be installed locally")
    synchronized(download.stateLock) {
      requireUpdate(!download.installRequested,
        "E_UPDATE_INSTALL", "The Android installer is already open for this update")
      download.installRequested = true
    }
    try {
      checkInstallPermission(askInstaller)
      verify(download, install = true)
      main.post {
        try {
          synchronized(download.stateLock) {
            ensureCurrent(download)
            checkInstallPermission(askInstaller)
            val uri = FileProvider.getUriForFile(reactApplicationContext,
              "${reactApplicationContext.packageName}.jingkan.update.files", download.verifiedFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
              setDataAndType(uri, "application/vnd.android.package-archive")
              clipData = ClipData.newRawUri("APK", uri)
              addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
              reactApplicationContext.startActivity(intent)
            } catch (error: SecurityException) {
              if (!isTv) throw error
              throw AppUpdateFailure("E_UPDATE_PERMISSION", "The TV denied the installer request")
            }
            download.installing = true
            download.installRequested = false
            promise.resolve(null)
          }
        } catch (error: Exception) {
          synchronized(download.stateLock) { download.installRequested = false }
          reject(promise, error, "E_UPDATE_INSTALL")
        }
      }
    } catch (error: Exception) {
      synchronized(download.stateLock) { download.installRequested = false }
      throw error
    }
  }

  override fun invalidate() {
    val cancelled = synchronized(lifecycleLock) {
      invalidated = true
      downloads.values.filter { !it.installing }
    }
    cancelled.forEach { it.cancelled.set(true) }
    try {
      work.execute {
        for (download in cancelled) {
          try { cancel(download) } catch (_: Exception) { /* Persisted IDs are retried on the next launch. */ }
        }
      }
    } catch (_: RejectedExecutionException) { /* The existing shutdown already owns cleanup. */ }
    work.shutdown()
    super.invalidate()
  }
}
