import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.common.LifecycleState
import java.net.DatagramPacket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.MulticastSocket
import java.util.concurrent.Executors

/** Browse advertised TV services only. Service URLs and ports are never used. */
internal class TvDiscovery(
  private val context: ReactApplicationContext,
  private val isLocal: (InetAddress) -> Boolean,
) : LifecycleEventListener {
  private val main = Handler(Looper.getMainLooper())
  private val worker = Executors.newSingleThreadExecutor()
  @Volatile private var active: Search? = null

  init { context.addLifecycleEventListener(this) }

  fun start(promise: Promise) {
    main.post {
      active?.finish(cancelled = true)
      if (worker.isShutdown || context.lifecycleState != LifecycleState.RESUMED) {
        promise.reject("E_TV_CANCELLED", "TV discovery is not active")
        return@post
      }
      val search = Search(promise)
      active = search
      try {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        val network = manager?.activeNetwork
        val caps = network?.let { manager.getNetworkCapabilities(it) }
        if (network == null || caps == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ||
          !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) {
          search.finish()
          return@post
        }
        search.begin(network)
      } catch (_: Exception) { search.finish() }
    }
  }

  fun stop() { main.post { active?.finish(cancelled = true) } }
  fun close() {
    context.removeLifecycleEventListener(this)
    main.post {
      active?.finish(cancelled = true)
      worker.shutdownNow()
    }
  }
  override fun onHostPause() = stop()
  override fun onHostDestroy() = stop()
  override fun onHostResume() = Unit

  // Session state is confined to the main handler except for the blocking UDP receive loop.
  @Suppress("DEPRECATION")
  private inner class Search(private val promise: Promise) {
    private val devices = linkedMapOf<String, String>()
    private val deadline = Runnable { finish() }
    private val listeners = mutableListOf<NsdManager.DiscoveryListener>()
    private val queue = ArrayDeque<NsdServiceInfo>()
    private val seen = mutableSetOf<String>()
    private var resolving = false
    private var started = false
    private var nsd: NsdManager? = null
    @Volatile private var socket: MulticastSocket? = null

    fun begin(network: Network) {
      main.postDelayed(deadline, 4_000)
      worker.execute { ssdp(network) }
      nsd = try { context.getSystemService(NsdManager::class.java) } catch (_: Exception) { null }
      val manager = nsd ?: return
      for (type in listOf("_leboremote._tcp", "_androidtvremote2._tcp")) {
        val listener = object : NsdManager.DiscoveryListener {
          override fun onDiscoveryStarted(serviceType: String) { main.post { started = true } }
          override fun onServiceFound(info: NsdServiceInfo) {
            main.post {
              if (active !== this@Search || seen.size >= 32 || !seen.add("$type/${info.serviceName}")) return@post
              queue.addLast(info)
              resolveNext()
            }
          }
          override fun onServiceLost(info: NsdServiceInfo) = Unit
          override fun onDiscoveryStopped(serviceType: String) = Unit
          override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
          override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
        }
        try {
          if (Build.VERSION.SDK_INT >= 33)
            manager.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, network, { it.run() }, listener)
          else manager.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
          listeners.add(listener)
        } catch (_: Exception) { /* SSDP and the other service type can still work. */ }
      }
    }

    // Older Android versions can resolve only one DNS-SD service at a time.
    private val resolver = object : NsdManager.ResolveListener {
      override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) = complete(null)
      override fun onServiceResolved(info: NsdServiceInfo) = complete(info)
      private fun complete(info: NsdServiceInfo?) {
        main.post {
          if (active !== this@Search) return@post
          resolving = false
          if (info != null) {
            val hosts = if (Build.VERSION.SDK_INT >= 34) info.hostAddresses else listOfNotNull(info.host)
            for (host in hosts) remember(host, info.serviceName.orEmpty())
          }
          resolveNext()
        }
      }
    }

    private fun resolveNext() {
      val manager = nsd ?: return
      while (!resolving && queue.isNotEmpty()) {
        try {
          manager.resolveService(queue.removeFirst(), resolver)
          resolving = true
        } catch (_: Exception) { /* Skip unavailable services. */ }
      }
    }

    private fun remember(address: InetAddress, label: String, fallback: Boolean = false) {
      if (active !== this || address !is Inet4Address || !address.isSiteLocalAddress) return
      val ip = address.hostAddress ?: return
      if ((devices.size >= 32 && ip !in devices) || (fallback && ip in devices)) return
      if (!try { isLocal(address) } catch (_: Exception) { false }) return
      val name = label.replace(Regex("[\\p{C}\\p{Z}]+"), " ").trim().take(64)
      if (name.isNotBlank() || ip !in devices) devices[ip] = name.ifBlank { "TV" }
    }

    private fun ssdp(network: Network) {
      val targets = mapOf(
        "urn:schemas-upnp-org:device:MediaRenderer:1" to "DLNA",
        "urn:dial-multiscreen-org:service:dial:1" to "DIAL",
      )
      try {
        // Replies are unicast to the ephemeral sender port. No multicast group join is needed.
        MulticastSocket().use { udp ->
          socket = udp
          if (active !== this) return
          network.bindSocket(udp)
          udp.timeToLive = 1
          udp.soTimeout = 4_000
          val group = InetAddress.getByName("239.255.255.250")
          for (type in targets.keys) {
            if (active !== this) return
            val request = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n" +
              "MAN: \"ssdp:discover\"\r\nMX: 2\r\nST: $type\r\n\r\n").toByteArray(Charsets.US_ASCII)
            udp.send(DatagramPacket(request, request.size, group, 1900))
          }
          main.post { started = true }
          val data = ByteArray(4096)
          repeat(96) {
            val packet = DatagramPacket(data, data.size)
            udp.receive(packet)
            val lines = String(data, 0, packet.length, Charsets.US_ASCII).lineSequence()
            if (!lines.first().startsWith("HTTP/1.1 200 ", true)) return@repeat
            val st = lines.takeWhile { it.isNotBlank() }
              .firstOrNull { it.startsWith("ST:", true) }?.substringAfter(':')?.trim() ?: return@repeat
            val label = targets.entries.firstOrNull { it.key.equals(st, true) }?.value ?: return@repeat
            main.post { remember(packet.address, label, fallback = true) }
          }
        }
      } catch (_: Exception) { /* Socket closed, deadline elapsed or multicast unavailable. */ }
    }

    fun finish(cancelled: Boolean = false) {
      if (active !== this) return
      active = null
      main.removeCallbacks(deadline)
      socket?.close()
      for (listener in listeners) {
        try { nsd?.stopServiceDiscovery(listener) } catch (_: Exception) { /* Already stopped. */ }
      }
      if (resolving && Build.VERSION.SDK_INT >= 34) {
        try { nsd?.stopServiceResolution(resolver) } catch (_: Exception) { /* Already resolved. */ }
      }
      if (cancelled) return promise.reject("E_TV_CANCELLED", "TV discovery cancelled")
      if (!started && devices.isEmpty()) return promise.reject("E_TV_NETWORK", "TV discovery unavailable")
      val result = Arguments.createArray()
      for ((ip, name) in devices) result.pushMap(Arguments.createMap().apply {
        putString("ip", ip)
        putString("name", name)
      })
      promise.resolve(result)
    }
  }
}
