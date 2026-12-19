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
  private val watchdog = Executors.newSingleThreadScheduledExecutor()
  private val busy = AtomicBoolean(false)
  private val active = AtomicReference<Dadb?>()

  override fun getName() = "JingkanTvInstaller"

  private fun localTarget(ip: String, port: Int) {
    val parts = ip.split('.').mapNotNull { part ->
      part.toIntOrNull()?.takeIf { it in 0..255 && it.toString() == part }
    }
    if (parts.size != 4 || parts.joinToString(".") != ip || port !in 1..65535)
      throw AppUpdateFailure("E_TV_ADDRESS", "Enter a local TV address")
    val address = InetAddress.getByAddress(parts.map { it.toByte() }.toByteArray())
    if (!address.isSiteLocalAddress) throw AppUpdateFailure("E_TV_ADDRESS", "Use a private IPv4 address")

    val manager = context.getSystemService(ConnectivityManager::class.java)
    val network = manager?.activeNetwork
    val caps = network?.let { manager.getNetworkCapabilities(it) }
    val links = network?.let { manager.getLinkProperties(it) }
    if (caps == null || links == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ||
        !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
          caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) ||
        links.linkAddresses.any { it.address == address } ||
        links.routes.none {
          // RouteInfo.hasGateway() is only public from Android 10 onwards.
          !it.isDefaultRoute && it.gateway?.isAnyLocalAddress != false && it.matches(address)
        })
      throw AppUpdateFailure("E_TV_NETWORK", "Connect to the same local network as the TV")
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
          val updater = context.getNativeModule("JingkanAppUpdate") as? JingkanAppUpdateModule
            ?: throw AppUpdateFailure("E_UPDATE_UNAVAILABLE", "Update service is unavailable")
          val apk = updater.verifiedTvApk(token)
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
              // Check support before sending the APK. Require streaming so no remote
              // temporary file, filesystem access or shell command is needed.
              if (!device.supportsFeature("cmd"))
                throw AppUpdateFailure("E_TV_INCOMPATIBLE", "TV does not support streaming installs")
              if (worker.isShutdown || settled.get()) return@execute
              localTarget(ip, port)
              failure.set("E_TV_INSTALL")
              context.emitDeviceEvent("JingkanTvInstallStarted", token)
              val result = apk.source().use { device.install(it, apk.length(), "-r") }
              if (result is InstallResult.Failure)
                throw AppUpdateFailure(installationError(result.reason), "TV declined installation")
            }
            if (settled.compareAndSet(false, true)) promise.resolve(null)
          } finally {
            timer.cancel(false)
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
    worker.shutdownNow()
    watchdog.shutdownNow()
    active.getAndSet(null)?.close()
    super.invalidate()
  }
}
