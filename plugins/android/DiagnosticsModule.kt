import android.app.ActivityManager
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

internal object DiagnosticLog {
  private const val LIMIT = 1024L * 1024
  private val token = Regex("[a-zA-Z0-9_-]{1,80}")
  private val session = UUID.randomUUID().toString()
  private var installed = false

  private fun active(context: Context) = File(context.filesDir, "diagnostic-current.jsonl")
  private fun previous(context: Context) = File(context.filesDir, "diagnostic-previous.jsonl")
  private fun preferences(context: Context) =
    context.getSharedPreferences("jingkan_diagnostics", Context.MODE_PRIVATE)

  @Synchronized
  fun install(context: Context) {
    if (installed) return
    installed = true
    val priorHandler = Thread.getDefaultUncaughtExceptionHandler()
    // Let Android's existing handler record and terminate the crashed process.
    if (priorHandler != null) Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        val causes = JSONArray()
        var failure: Throwable? = error
        repeat(4) {
          val cause = failure ?: return@repeat
          val frames = JSONArray()
          cause.stackTrace.take(24).forEach { frame ->
            frames.put(JSONObject().put("class", frame.className).put("method", frame.methodName)
              .put("line", frame.lineNumber))
          }
          causes.put(JSONObject().put("exception", cause.javaClass.name).put("frames", frames))
          failure = cause.cause
        }
        append(context, JSONObject().put("event", "uncaught_exception").put("causes", causes))
      } catch (_: Throwable) {
        // Diagnostics must never intercept the original failure.
      } finally {
        priorHandler.uncaughtException(thread, error)
      }
    }
    record(context, "process_started", "", "")
  }

  fun record(context: Context, event: String, attempt: String, detail: String) {
    if (!token.matches(event)) return
    val entry = JSONObject().put("event", event)
    if (token.matches(attempt)) entry.put("attempt", attempt)
    if (token.matches(detail)) entry.put("detail", detail)
    append(context, entry)
  }

  @Synchronized
  private fun append(context: Context, entry: JSONObject) {
    val file = active(context)
    if (file.length() >= LIMIT && !file.renameTo(previous(context)))
      throw IllegalStateException("Unable to rotate diagnostics")
    entry.put("session", session).put("timeMs", System.currentTimeMillis())
    file.appendText("\n" + entry.toString() + "\n")
  }

  @Synchronized
  fun clear(context: Context) {
    if (!preferences(context).edit().putLong("clearedAt", System.currentTimeMillis()).commit())
      throw IllegalStateException("Unable to clear exit history")
    for (file in listOf(active(context), previous(context))) {
      if (file.exists() && !file.delete()) throw IllegalStateException("Unable to clear diagnostics")
    }
  }

  private fun exits(context: Context): JSONObject {
    if (Build.VERSION.SDK_INT < 30) return JSONObject().put("status", "unsupported")
    return try {
      val manager = checkNotNull(context.getSystemService(ActivityManager::class.java))
      val clearedAt = preferences(context).getLong("clearedAt", 0)
      val records = JSONArray()
      manager.getHistoricalProcessExitReasons(context.packageName, 0, 12)
        .filter { it.timestamp > clearedAt }
        .forEach {
          records.put(JSONObject().put("timeMs", it.timestamp).put("reasonCode", it.reason)
            .put("status", it.status).put("importance", it.importance)
            .put("rssKb", it.rss).put("pssKb", it.pss))
        }
      JSONObject().put("status", "available").put("records", records)
    } catch (_: Exception) {
      JSONObject().put("status", "unavailable")
    }
  }

  @Synchronized
  fun report(context: Context): String {
    val pkg = context.packageManager.getPackageInfo(context.packageName, 0)
    @Suppress("DEPRECATION")
    val versionCode = if (Build.VERSION.SDK_INT >= 28) pkg.longVersionCode else pkg.versionCode.toLong()
    val header = JSONObject().put("format", "jingkan-diagnostics-v1")
      .put("package", context.packageName).put("version", pkg.versionName)
      .put("versionCode", versionCode).put("manufacturer", Build.MANUFACTURER)
      .put("model", Build.MODEL).put("android", Build.VERSION.RELEASE)
      .put("sdk", Build.VERSION.SDK_INT).put("exportedAtMs", System.currentTimeMillis())
      .put("processExits", exits(context))
    return buildString {
      appendLine(header.toString())
      for (file in listOf(previous(context), active(context))) {
        if (file.exists()) file.forEachLine { line ->
          // A process killed during a write can leave a partial last line.
          val entry = try { JSONObject(line) } catch (_: Exception) { null }
          if (entry != null) appendLine(entry.toString())
        }
      }
    }
  }
}

class JingkanDiagnosticsModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  override fun getName() = "JingkanDiagnostics"

  override fun initialize() {
    super.initialize()
    val application = context.applicationContext
    runCatching { DiagnosticLog.install(application) }
  }

  @ReactMethod
  fun record(event: String, attempt: String, detail: String) {
    runCatching { DiagnosticLog.record(context, event, attempt, detail) }
  }

  @ReactMethod
  fun clear(promise: Promise) = perform(promise) {
    DiagnosticLog.clear(context)
    true
  }

  @ReactMethod
  fun readReport(promise: Promise) = perform(promise) { DiagnosticLog.report(context) }

  @ReactMethod
  fun exportReport(tv: Boolean, promise: Promise) = perform(promise) {
    val name = "jingkan-diagnostics-${System.currentTimeMillis()}.txt"
    if (tv && Build.VERSION.SDK_INT < 29) return@perform "chooseDirectory"
    val report = DiagnosticLog.report(context)
    if (tv && Build.VERSION.SDK_INT >= 29) {
      saveToDownloads(name, report)
      "saved"
    } else {
      val dir = File(context.cacheDir, "diagnostic-reports")
      dir.mkdirs()
      val file = File(dir, name)
      // Keep recent shares available to their recipients without growing the cache indefinitely.
      dir.listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 86_400_000 }
        ?.forEach { it.delete() }
      file.writeText(report)
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.jingkan.update.files", file)
      val share = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, uri)
      share.clipData = ClipData.newRawUri(name, uri)
      share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      context.startActivity(Intent.createChooser(share, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      "shared"
    }
  }

  @android.annotation.TargetApi(29)
  private fun saveToDownloads(name: String, report: String) {
    val resolver = context.contentResolver
    val uri = checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, name)
      put(MediaStore.Downloads.MIME_TYPE, "text/plain")
      put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
      put(MediaStore.Downloads.IS_PENDING, 1)
    }))
    try {
      checkNotNull(resolver.openOutputStream(uri)).bufferedWriter().use { it.write(report) }
      check(resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null) > 0)
    } catch (error: Exception) {
      runCatching { resolver.delete(uri, null, null) }
      throw error
    }
  }

  private fun perform(promise: Promise, action: () -> Any) {
    try {
      promise.resolve(action())
    } catch (_: Exception) {
      promise.reject("E_DIAGNOSTICS", "The diagnostics operation could not be completed")
    }
  }
}
