import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.util.Locale

class TvTransferModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  private class Session(val token: String, val server: ServerSocket) {
    val clients = mutableSetOf<Socket>()
  }

  @Volatile private var active: Session? = null

  override fun getName() = "TvTransfer"

  @ReactMethod
  fun addListener(eventName: String) {
    // Required by React Native NativeEventEmitter.
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required by React Native NativeEventEmitter.
  }

  @ReactMethod
  @Synchronized
  fun start(promise: Promise) {
    try {
      stopInternal()
      val ip = findLanIpv4()
      if (ip == null) {
        promise.reject("no_lan_ip", "未检测到局域网 IPv4 地址")
        return
      }
      val token = generateToken()
      val session = Session(token, ServerSocket(0))
      active = session
      val port = session.server.localPort

      val url = "http://$ip:$port/?t=$token"
      Thread({
        acceptLoop(session)
      }, "TvTransferServer").apply {
        isDaemon = true
        start()
      }

      val result = Arguments.createMap().apply {
        putString("url", url)
        putString("host", ip)
        putInt("port", port)
        putString("token", token)
      }
      promise.resolve(result)
    } catch (e: Exception) {
      stopInternal()
      promise.reject("start_failed", e.message ?: "无法启动临时服务")
    }
  }

  @ReactMethod
  @Synchronized
  fun stop(token: String, promise: Promise) {
    if (active?.token == token) stopInternal()
    promise.resolve(null)
  }

  override fun invalidate() {
    stopInternal()
    super.invalidate()
  }

  @Synchronized
  private fun stopInternal() {
    val session = active ?: return
    active = null
    runCatching { session.server.close() }
    session.clients.forEach { client -> runCatching { client.close() } }
    session.clients.clear()
  }

  private fun acceptLoop(session: Session) {
    try {
      while (active === session) {
        val socket = session.server.accept()
        synchronized(this) {
          if (active !== session) {
            socket.close()
            return
          }
          session.clients.add(socket)
        }
        Thread({
          try {
            handleClient(socket, session)
          } catch (_: IOException) {
            // 退出页面、手机取消发送或读写超时只结束当前连接。
          } finally {
            synchronized(this) { session.clients.remove(socket) }
          }
        }, "TvTransferClient").apply {
          isDaemon = true
          start()
        }
      }
    } catch (_: IOException) {
      // 关闭监听套接字会唤醒 accept。
    } finally {
      synchronized(this) {
        if (active === session) stopInternal()
      }
    }
  }

  private fun handleClient(socket: Socket, session: Session) {
    socket.use { client ->
      client.soTimeout = 15_000
      val input = BufferedInputStream(client.getInputStream())
      val output = client.getOutputStream()

      val requestLine = readLineAscii(input) ?: return
      val parts = requestLine.split(" ")
      if (parts.size < 2) {
        sendResponse(output, 400, "text/plain; charset=utf-8", "Bad Request")
        return
      }
      val method = parts[0].uppercase(Locale.US)
      val rawTarget = parts[1]
      val queryIndex = rawTarget.indexOf('?')
      val path = if (queryIndex >= 0) rawTarget.substring(0, queryIndex) else rawTarget
      val query = if (queryIndex >= 0) rawTarget.substring(queryIndex + 1) else ""
      val token = extractQueryParam(query, "t")

      val headers = mutableMapOf<String, String>()
      while (true) {
        val line = readLineAscii(input) ?: break
        if (line.isEmpty()) break
        val colon = line.indexOf(':')
        if (colon > 0) {
          headers[line.substring(0, colon).trim().lowercase(Locale.US)] =
            line.substring(colon + 1).trim()
        }
      }

      if (token != session.token || active !== session) {
        sendResponse(output, 403, "text/plain; charset=utf-8", "Invalid or expired token")
        return
      }

      if (method == "GET" && (path == "/" || path == "/index.html")) {
        sendResponse(output, 200, "text/html; charset=utf-8", buildPageHtml(session.token))
        return
      }

      if (method == "POST" && path == "/submit") {
        val contentLength = headers["content-length"]?.toIntOrNull() ?: -1
        if (contentLength <= 0 || contentLength > MAX_REQUEST_BYTES) {
          sendJson(output, 400, false, "提交内容过大或为空（上限 8 MiB）")
          return
        }
        val bodyBytes = ByteArray(contentLength)
        var readTotal = 0
        while (readTotal < contentLength) {
          val n = input.read(bodyBytes, readTotal, contentLength - readTotal)
          if (n < 0) break
          readTotal += n
        }
        if (readTotal != contentLength) {
          sendJson(output, 400, false, "读取请求体不完整")
          return
        }
        val json = try {
          JSONObject(String(bodyBytes, StandardCharsets.UTF_8))
        } catch (_: Exception) {
          sendJson(output, 400, false, "数据格式不正确")
          return
        }

        val name = json.optString("name", "").trim()
        val url = json.optString("url", "").trim()
        val fileName = json.optString("fileName", "").trim()
        val content = json.optString("content", "")

        if (url.isEmpty() && content.isEmpty()) {
          sendJson(output, 400, false, "请填写订阅地址或选择文件")
          return
        }
        if (content.toByteArray(StandardCharsets.UTF_8).size > MAX_CONTENT_BYTES) {
          sendJson(output, 400, false, "文件超过 8 MiB 上限")
          return
        }

        val payload: WritableMap = Arguments.createMap().apply {
          putString("token", session.token)
          putString("name", name)
          if (url.isNotEmpty()) {
            putString("kind", "url")
            putString("url", url)
          } else {
            putString("kind", "file")
            putString("fileName", fileName.ifEmpty { "playlist.m3u" })
            putString("content", content)
          }
        }
        when (deliver(session, client, payload)) {
          200 -> sendJson(output, 200, true, "已发送到电视，请在电视上查看导入结果。")
          403 -> sendJson(output, 403, false, "二维码已失效，请重新扫码")
          else -> sendJson(output, 503, false, "电视暂时无法接收，请稍后重试")
        }
        return
      }

      sendResponse(output, 404, "text/plain; charset=utf-8", "Not Found")
    }
  }

  // 读完文件后再次核对会话，与退出、重开和其他提交互斥。仅保留应答连接。
  @Synchronized
  private fun deliver(session: Session, client: Socket, payload: WritableMap): Int {
    if (active !== session) return 403
    if (!context.hasActiveReactInstance()) return 503
    try {
      context
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("TvTransferReceived", payload)
    } catch (_: RuntimeException) {
      return 503
    }
    session.clients.remove(client)
    stopInternal()
    return 200
  }

  private fun readLineAscii(input: BufferedInputStream): String? {
    val buffer = ByteArrayOutputStream()
    var b = input.read()
    if (b < 0) return null
    while (b >= 0) {
      if (b == '\n'.code) break
      if (b != '\r'.code) buffer.write(b)
      if (buffer.size() > 8192) return null
      b = input.read()
    }
    return String(buffer.toByteArray(), StandardCharsets.US_ASCII)
  }

  private fun extractQueryParam(query: String, key: String): String? {
    if (query.isEmpty()) return null
    for (pair in query.split("&")) {
      val idx = pair.indexOf('=')
      if (idx <= 0) continue
      if (pair.substring(0, idx) == key) {
        return pair.substring(idx + 1)
      }
    }
    return null
  }

  private fun sendJson(output: OutputStream, status: Int, ok: Boolean, message: String) {
    val json = JSONObject().apply {
      put("ok", ok)
      put("message", message)
    }.toString()
    sendResponse(output, status, "application/json; charset=utf-8", json)
  }

  private fun sendResponse(
    output: OutputStream,
    status: Int,
    contentType: String,
    body: String,
  ) {
    val reason = when (status) {
      200 -> "OK"
      400 -> "Bad Request"
      403 -> "Forbidden"
      404 -> "Not Found"
      503 -> "Service Unavailable"
      else -> "Error"
    }
    val bytes = body.toByteArray(StandardCharsets.UTF_8)
    val header = buildString {
      append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
      append("Content-Type: ").append(contentType).append("\r\n")
      append("Content-Length: ").append(bytes.size).append("\r\n")
      append("Cache-Control: no-store\r\n")
      append("Connection: close\r\n\r\n")
    }
    output.write(header.toByteArray(StandardCharsets.US_ASCII))
    output.write(bytes)
    output.flush()
  }

  private fun findLanIpv4(): String? {
    val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
    var fallback: String? = null
    while (interfaces.hasMoreElements()) {
      val nif = interfaces.nextElement()
      if (!nif.isUp || nif.isLoopback || nif.isVirtual) continue
      val addrs = nif.inetAddresses
      while (addrs.hasMoreElements()) {
        val addr = addrs.nextElement()
        if (addr !is Inet4Address || addr.isLoopbackAddress) continue
        if (addr.isSiteLocalAddress) {
          return addr.hostAddress
        }
        if (fallback == null) fallback = addr.hostAddress
      }
    }
    return fallback
  }

  private fun generateToken(): String {
    val bytes = ByteArray(4)
    SecureRandom().nextBytes(bytes)
    return bytes.joinToString("") { "%02x".format(it) }
  }

  private fun buildPageHtml(token: String): String = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>发送到静看 TV</title>
<style>
  :root {
    color-scheme: dark;
    --bg:#0b1115; --field:#131d23; --line:#2b4052; --text:#f1f6fc;
    --muted:#b9ccd7; --accent:#8ce7d4; --ink:#092b26; --error:#ffbcb1;
  }
  @media (prefers-color-scheme:light) {
    :root {
      color-scheme:light;
      --bg:#f8fbfc; --field:#fff; --line:#c6d7df; --text:#102835;
      --muted:#405e6c; --accent:#00695c; --ink:#fff; --error:#9e2e2d;
    }
  }
  *{box-sizing:border-box}
  body{margin:0;padding:32px 20px;background:var(--bg);color:var(--text);font:16px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC","Segoe UI",sans-serif}
  main{max-width:440px;margin:auto}
  h1{font-size:24px;line-height:32px;font-weight:600;margin:0 0 8px}
  p{margin:0;color:var(--muted);font-size:14px}
  button,input{font:inherit;color:inherit}
  button{cursor:pointer;border:0;min-height:48px;font-weight:500}
  button:disabled{cursor:default}
  button:focus-visible,input:focus{outline:2px solid var(--accent);outline-offset:2px}
  .tabs{display:flex;margin:24px 0;border-bottom:1px solid var(--line)}
  .tab{flex:1;background:none;color:var(--muted);border-bottom:2px solid transparent}
  .tab[aria-pressed=true]{color:var(--accent);border-bottom-color:currentColor}
  label{display:block;margin-bottom:8px;font-size:14px}
  label span{color:var(--muted);margin-left:8px}
  input{display:block;width:100%;min-height:48px;padding:12px;margin-bottom:20px;background:var(--field);border:1px solid var(--line);border-radius:10px}
  input::placeholder{color:var(--muted)}
  input[type=file]{padding:8px;font-size:14px}
  input::file-selector-button{font:inherit;font-weight:500;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:8px 12px;margin-right:12px}
  .submit{width:100%;border-radius:10px;background:var(--accent);color:var(--ink);font-weight:600;margin-top:4px}
  .submit:disabled{opacity:.7}
  #cancel{width:100%;margin-top:8px;background:none;color:var(--accent)}
  #msg{margin-top:16px;font-size:14px;color:var(--error)}
  #msg.ok{color:var(--accent)}
  #msg.expired{padding:16px;border-radius:10px;background:var(--field);border:1px solid var(--line);color:var(--text)}
  #url[readonly]{-webkit-user-select:text;user-select:text}
</style>
</head>
<body>
<main>
  <h1>发送到静看 TV</h1>
  <p>发送后，请在电视上查看导入结果</p>
  <div class="tabs" role="group" aria-label="发送方式">
    <button type="button" class="tab" id="tab-url" aria-controls="pane-url" aria-pressed="true">订阅链接</button>
    <button type="button" class="tab" id="tab-file" aria-controls="pane-file" aria-pressed="false">本地文件</button>
  </div>
  <form id="form">
    <div id="pane-url">
      <label for="url">订阅地址<span>M3U / TXT</span></label>
      <input id="url" type="url" placeholder="https://example.com/live.m3u" autocomplete="off" autocapitalize="off" spellcheck="false" />
    </div>
    <div id="pane-file" hidden>
      <label for="file">节目单文件<span>M3U / TXT，最大 8 MiB</span></label>
      <input id="file" type="file" accept=".m3u,.m3u8,.txt,text/plain,audio/x-mpegurl" disabled />
    </div>
    <label for="name">来源名称<span>选填</span></label>
    <input id="name" type="text" placeholder="如「家庭节目单」" maxlength="80" />
    <button type="submit" class="submit" id="btn">发送到电视</button>
    <button type="button" id="cancel" hidden>停止等待</button>
    <div id="msg" role="status" aria-live="polite"></div>
  </form>
</main>
<script>
  var tabUrl = document.getElementById("tab-url");
  var tabFile = document.getElementById("tab-file");
  var paneUrl = document.getElementById("pane-url");
  var paneFile = document.getElementById("pane-file");
  var urlInput = document.getElementById("url");
  var fileInput = document.getElementById("file");
  var nameInput = document.getElementById("name");
  var btn = document.getElementById("btn");
  var cancel = document.getElementById("cancel");
  var msg = document.getElementById("msg");
  var pending = null;
  function setMode(file) {
    tabUrl.setAttribute("aria-pressed", String(!file));
    tabFile.setAttribute("aria-pressed", String(file));
    paneUrl.hidden = urlInput.disabled = file;
    paneFile.hidden = fileInput.disabled = !file;
    msg.textContent = "";
  }
  function show(state, message) {
    var locked = state !== "ready";
    var expired = state === "expired";
    tabUrl.disabled = tabFile.disabled = nameInput.disabled = btn.disabled = locked;
    fileInput.disabled = locked || paneFile.hidden;
    urlInput.disabled = (locked && !expired) || paneUrl.hidden;
    urlInput.readOnly = expired;
    btn.hidden = expired;
    cancel.hidden = state !== "reading" && state !== "sending";
    cancel.textContent = state === "reading" ? "取消读取" : "停止等待";
    btn.textContent = {
      ready: "发送到电视", reading: "正在读取文件…", sending: "正在发送…",
      sent: "已发送", expired: ""
    }[state];
    msg.className = state === "sent" ? "ok" : expired ? "expired" : "";
    if (expired && !paneUrl.hidden && urlInput.value.trim())
      message += "长按上方地址可复制链接。";
    msg.textContent = message || "";
  }
  function finish(job, state, message) {
    if (job !== pending) return;
    pending = null;
    clearTimeout(job.timer);
    show(state, message);
  }
  function stop(job, timeout) {
    if (!job || job !== pending) return;
    var message = job.sending
      ? (timeout ? "发送超时" : "已停止等待") + "，请先确认电视是否已收到。"
      : (timeout ? "读取超时，请重试。" : "已取消读取。");
    finish(job, "ready", message);
    if (job.reader && job.reader.readyState === 1) job.reader.abort();
    if (job.controller) job.controller.abort();
  }
  function begin() {
    var job = pending = {};
    job.timer = setTimeout(function() { stop(job, true); }, 30000);
    return job;
  }
  cancel.onclick = function() { stop(pending, false); };
  window.addEventListener("pagehide", function() { stop(pending, false); });
  tabUrl.onclick = function() { setMode(false); };
  tabFile.onclick = function() { setMode(true); };
  document.getElementById("form").onsubmit = function(e) {
    e.preventDefault();
    if (btn.disabled) return;
    msg.textContent = "";
    var name = nameInput.value.trim();
    if (!paneUrl.hidden) {
      var url = urlInput.value.trim();
      if (!url) return show("ready", "请输入订阅地址");
      send(begin(), { name: name, url: url });
      return;
    }
    var file = fileInput.files && fileInput.files[0];
    if (!file) return show("ready", "请选择节目单文件");
    if (file.size > 8 * 1024 * 1024) return show("ready", "文件超过 8 MiB 上限");
    if (!file.size) return show("ready", "文件为空，请重新选择");
    var job = begin();
    show("reading");
    try {
      var reader = job.reader = new FileReader();
      reader.onload = function() {
        if (job !== pending) return;
        send(job, { name: name, fileName: file.name, content: String(reader.result || "") });
      };
      reader.onerror = reader.onabort = function() {
        finish(job, "ready", "读取文件失败，请重新选择");
      };
      reader.readAsText(file);
    } catch (error) {
      finish(job, "ready", "无法读取文件，请重新选择");
    }
  };
  function send(job, payload) {
    show("sending");
    job.sending = true;
    try {
      if (typeof AbortController !== "undefined") job.controller = new AbortController();
      fetch("/submit?t=$token", {
        method: "POST",
        signal: job.controller && job.controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).then(function(response) {
        if (job !== pending) return;
        if (response.status === 403 || response.status === 410)
          return finish(job, "expired", "二维码已失效。请在电视上打开「添加来源」，重新扫码。");
        return response.json().then(function(data) {
          if (!response.ok || !data.ok)
            return finish(job, "ready", data.message || "发送失败，请重试");
          finish(job, "sent", data.message || "请在电视上查看导入结果");
        });
      }).catch(function() {
        finish(job, "expired", "连接已断开，请查看电视上的导入结果。如未收到，请重新扫码。");
      });
    } catch (error) {
      finish(job, "ready", "无法发送，请使用系统浏览器打开。");
    }
  }
</script>
</body>
</html>"""

  companion object {
    private const val MAX_CONTENT_BYTES = 8 * 1024 * 1024
    private const val MAX_REQUEST_BYTES = 9 * 1024 * 1024
  }
}

class TvTransferPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(TvTransferModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
