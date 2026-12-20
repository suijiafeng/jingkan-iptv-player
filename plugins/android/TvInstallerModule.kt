import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import dadb.AdbAuthException
import dadb.AdbKeyPair
import dadb.Dadb
import dadb.InstallResult
import okio.source
import java.io.File
import java.net.InetAddress
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

class JingkanTvInstallerPackage : ReactPackage {
  @Suppress("OVERRIDE_DEPRECATION")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    if (Build.VERSION.SDK_INT >= 26) listOf(JingkanTvInstallerModule(reactContext)) else emptyList()

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<in Nothing, in Nothing>> = emptyList()
}

/** One foreground request, one explicitly selected LAN address, one signed Jingkan TV APK. */
class JingkanTvInstallerModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  private val worker = Executors.newSingleThreadExecutor()
  // Leave a slot for a retry if a document provider ignores cancellation.
  // Reject excess work instead of queueing it behind a blocked stream.
  private fun providerPool() = ThreadPoolExecutor(0, 2, 30, TimeUnit.SECONDS, SynchronousQueue())
  private val readers = providerPool()
  private val closers = providerPool()
  private class Preparation(id: String, promise: Promise) {
    val job = TvApkStore.Import(id)
    val pending = AtomicReference<Promise?>(promise)
  }
  private val preparation = AtomicReference<Preparation?>()
  private val watchdog = Executors.newSingleThreadScheduledExecutor()
  private val busy = AtomicBoolean(false)
  private val active = AtomicReference<Dadb?>()
  private val apkStore by lazy {
    val updater = context.getNativeModule("JingkanAppUpdate") as? JingkanAppUpdateModule
      ?: throw AppUpdateFailure("E_UPDATE_UNAVAILABLE", "Update service is unavailable")
    TvApkStore(context, updater)
  }

  override fun getName() = "JingkanTvInstaller"

  private fun storage(promise: Promise, action: () -> Any?) {
    try {
      worker.execute {
        try {
          promise.resolve(action())
        } catch (error: Exception) {
          promise.reject((error as? AppUpdateFailure)?.code ?: "E_TV_STORAGE", "TV APK operation failed")
        }
      }
    } catch (_: RejectedExecutionException) {
      promise.reject("E_UPDATE_UNAVAILABLE", "TV installation is unavailable")
    }
  }

  @ReactMethod
  fun getSavedApk(promise: Promise) = storage(promise) { apkStore.get() }

  @ReactMethod
  fun saveDownload(id: String, promise: Promise) = storage(promise) { apkStore.saveDownload(id) }

  @ReactMethod
  fun prepareImport(id: String, uri: String, promise: Promise) {
    val request = Preparation(id, promise)
    if (!preparation.compareAndSet(null, request)) {
      promise.reject("E_TV_IMPORT", "Another import is in progress")
      return
    }
    try {
      readers.execute {
        try {
          apkStore.prepareImport(request.job, uri)
          // Once JS receives success the commit worker owns the file.
          if (preparation.get() !== request) request.job.file?.delete()
          else request.pending.getAndSet(null)?.resolve(null)
        } catch (error: Exception) {
          preparation.compareAndSet(request, null)
          request.job.file?.delete()
          request.pending.getAndSet(null)?.reject(
            (error as? AppUpdateFailure)?.code ?: "E_TV_IMPORT", "Unable to import the TV APK",
          )
        }
      }
    } catch (_: RejectedExecutionException) {
      preparation.compareAndSet(request, null)
      request.pending.getAndSet(null)?.reject("E_TV_IMPORT", "TV import is unavailable")
    }
  }

  @ReactMethod
  fun commitImport(id: String, promise: Promise) = storage(promise) {
    val request = preparation.get()?.takeIf { it.job.id == id }
      ?: throw AppUpdateFailure("E_UPDATE_CANCELLED", "Import cancelled")
    try {
      apkStore.commitImport(request.job) { preparation.compareAndSet(request, null) }
    } finally {
      preparation.compareAndSet(request, null)
      request.job.file?.delete()
    }
  }

  @ReactMethod
  fun cancelImport(id: String) {
    val request = preparation.get() ?: return
    val job = request.job
    if (job.id != id || !preparation.compareAndSet(request, null)) return
    job.cancelled = true
    request.pending.getAndSet(null)?.reject("E_UPDATE_CANCELLED", "Import cancelled")
    job.file?.delete()
    // Provider callbacks can block. Never run them on the bridge or storage worker.
    try {
      closers.execute {
        try { job.signal.cancel() } catch (_: Exception) { /* Already revoked. */ }
        try { job.input?.close() } catch (_: Exception) { /* Best effort. */ }
      }
    } catch (_: RejectedExecutionException) { /* Already revoked, including if all closers are busy. */ }
  }

  @ReactMethod
  fun clearSavedApk(promise: Promise) = storage(promise) {
    apkStore.clear()
    null
  }

  private val discovery = TvDiscovery(context, ::isLocal)

  @ReactMethod
  fun discover(promise: Promise) = discovery.start(promise)

  @ReactMethod
  fun stopDiscovery() = discovery.stop()

  private fun localTarget(ip: String, port: Int) {
    val parts = ip.split('.').mapNotNull { part ->
      part.toIntOrNull()?.takeIf { it in 0..255 && it.toString() == part }
    }
    if (parts.size != 4 || parts.joinToString(".") != ip || port !in 1..65535)
      throw AppUpdateFailure("E_TV_ADDRESS", "Enter a local TV address")
    val address = InetAddress.getByAddress(parts.map { it.toByte() }.toByteArray())
    if (!address.isSiteLocalAddress) throw AppUpdateFailure("E_TV_ADDRESS", "Use a private IPv4 address")
    if (!isLocal(address))
      throw AppUpdateFailure("E_TV_NETWORK", "Connect to the same local network as the TV")
  }

  private fun isLocal(address: InetAddress): Boolean {
    if (address !is java.net.Inet4Address || !address.isSiteLocalAddress) return false
    val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
    val network = manager.activeNetwork ?: return false
    val caps = manager.getNetworkCapabilities(network) ?: return false
    val links = manager.getLinkProperties(network) ?: return false
    return !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
      (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
        caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) &&
      links.linkAddresses.none { it.address == address } &&
      links.routes.any {
        // RouteInfo.hasGateway() is only public from Android 10 onwards.
        !it.isDefaultRoute && it.gateway?.isAnyLocalAddress != false && it.matches(address)
      }
  }

  // Never use the workstation's default ADB key or retain a reusable authorization.
  private fun sessionKey(): AdbKeyPair {
    val directory = context.noBackupFilesDir
    val privateFile = File(directory, "tv-install.key")
    val publicFile = File(directory, "tv-install.pub")
    try {
      AdbKeyPair.generate(privateFile, publicFile)
      return AdbKeyPair.read(privateFile, publicFile)
    } finally {
      privateFile.delete()
      publicFile.delete()
    }
  }

  private fun installationError(reason: String) = when {
    "VERSION_DOWNGRADE" in reason -> "E_TV_NEWER"
    "USER_RESTRICTED" in reason || "ABORTED" in reason ||
      "SecurityException" in reason || "PERMISSION_DENIED" in reason -> "E_TV_DENIED"
    "NO_MATCHING_ABIS" in reason || "OLDER_SDK" in reason ||
      "UPDATE_INCOMPATIBLE" in reason -> "E_TV_INCOMPATIBLE"
    else -> "E_TV_INSTALL"
  }

  @ReactMethod
  fun install(token: String, ip: String, port: Int, promise: Promise) {
    if (!busy.compareAndSet(false, true)) {
      promise.reject("E_TV_INSTALL", "An installation is in progress")
      return
    }
    try {
      worker.execute {
        val failure = AtomicReference("E_TV_CONNECT")
        val settled = AtomicBoolean(false)
        try {
          localTarget(ip, port)
          failure.set("E_TV_STORAGE")
          apkStore.openForInstall(token).use { apk ->
            failure.set("E_TV_CONNECT")
            val key = sessionKey()
            val timer = watchdog.schedule({
              if (settled.compareAndSet(false, true)) {
                promise.reject(failure.get(), "TV request timed out")
                active.getAndSet(null)?.close()
              }
            }, 4, TimeUnit.MINUTES)
            try {
              Dadb.create(ip, port, key, connectTimeout = 8000, socketTimeout = 60_000).use { device ->
                active.set(device)
                if (worker.isShutdown || settled.get()) return@execute
                // Require streaming so no remote temporary file or shell command is needed.
                if (!device.supportsFeature("cmd"))
                  throw AppUpdateFailure("E_TV_INCOMPATIBLE", "TV does not support streaming installs")
                if (worker.isShutdown || settled.get()) return@execute
                localTarget(ip, port)
                failure.set("E_TV_INSTALL")
                context.emitDeviceEvent("JingkanTvInstallStarted", token)
                val result = apk.source().use { device.install(it, apk.channel.size(), "-r") }
                if (result is InstallResult.Failure)
                  throw AppUpdateFailure(installationError(result.reason), "TV declined installation")
              }
              if (settled.compareAndSet(false, true)) promise.resolve(null)
            } finally {
              timer.cancel(false)
            }
          }
        } catch (error: Exception) {
          val code = when (error) {
            is AppUpdateFailure -> error.code
            is AdbAuthException -> "E_TV_DENIED"
            else -> failure.get()
          }
          if (settled.compareAndSet(false, true)) promise.reject(code, "TV installation failed")
        } finally {
          active.set(null)
          busy.set(false)
        }
      }
    } catch (_: RejectedExecutionException) {
      busy.set(false)
      promise.reject("E_TV_INSTALL", "TV installation is unavailable")
    }
  }

  override fun invalidate() {
    discovery.close()
    readers.shutdownNow()
    preparation.get()?.let { cancelImport(it.job.id) }
    closers.shutdown()
    worker.shutdownNow()
    watchdog.shutdownNow()
    active.getAndSet(null)?.close()
    super.invalidate()
  }
}
