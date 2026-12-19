import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.system.Os
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

/** One private TV APK. Its bytes are the sole source of truth, including after a restart. */
internal class TvApkStore(
  private val context: Context,
  private val updater: JingkanAppUpdateModule,
) {
  companion object {
    // A new React host can start while the previous worker is shutting down.
    private val lock = Any()
    private const val PREFIX = "saved:"
  }

  private val saved = File(context.noBackupFilesDir, "jingkan-tv.apk")
  private val pending = File(context.noBackupFilesDir, "jingkan-tv.pending.apk")

  private fun checkActive() {
    if (Thread.currentThread().isInterrupted)
      throw AppUpdateFailure("E_UPDATE_CANCELLED", "The TV installer session ended")
  }

  private fun digest(input: InputStream, output: OutputStream? = null): String {
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(128 * 1024)
    var size = 0L
    while (true) {
      checkActive()
      val count = input.read(buffer)
      if (count == -1) break
      size += count
      if (count <= 0 || size > AppUpdatePolicy.MAX_BYTES)
        throw AppUpdateFailure("E_UPDATE_SIZE", "Invalid TV APK size")
      hash.update(buffer, 0, count)
      output?.write(buffer, 0, count)
    }
    if (size == 0L) throw AppUpdateFailure("E_UPDATE_SIZE", "Empty TV APK")
    return hash.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
  }

  private fun info(file: File, sha256: String): WritableMap {
    val (version, code) = updater.validatedTvVersion(file)
    return Arguments.createMap().apply {
      putString("token", PREFIX + sha256)
      putString("version", version)
      putDouble("versionCode", code.toDouble())
      putDouble("sizeBytes", file.length().toDouble())
      putString("sha256", sha256)
    }
  }

  private fun remove(file: File) {
    if (file.exists() && !file.delete())
      throw AppUpdateFailure("E_TV_STORAGE", "Unable to remove the TV APK")
  }

  fun get(): WritableMap? = synchronized(lock) {
    remove(pending) // Discard an interrupted import. Never promote an unchecked file.
    if (!saved.exists()) null else info(saved, saved.inputStream().use { digest(it) })
  }

  fun clear() = synchronized(lock) {
    remove(pending)
    remove(saved)
  }

  fun saveDownload(id: String) = replace(id) { updater.verifiedTvApk(id).inputStream() }

  fun importApk(value: String): WritableMap = replace(null) {
    val uri = Uri.parse(value)
    if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority.isNullOrBlank())
      throw AppUpdateFailure("E_TV_IMPORT", "Select an APK with the system file picker")
    context.contentResolver.openInputStream(uri)
      ?: throw AppUpdateFailure("E_TV_IMPORT", "Cannot read the selected document")
  }

  private fun replace(id: String?, source: () -> InputStream): WritableMap = synchronized(lock) {
    remove(pending)
    try {
      val sha256 = source().use { input ->
        pending.outputStream().use { output ->
          val hash = digest(input, output)
          output.fd.sync()
          hash
        }
      }
      val metadata = info(pending, sha256)
      val publish = {
        checkActive()
        // Both paths are in the same private directory. Never unlink the old APK first.
        Os.rename(pending.absolutePath, saved.absolutePath)
      }
      if (id == null) publish() else updater.commitSavedTvApk(id, sha256, publish)
      metadata
    } finally {
      pending.delete()
    }
  }

  /** Pin the validated file descriptor before releasing the store lock. */
  fun openForInstall(token: String): FileInputStream {
    if (!token.startsWith(PREFIX)) return updater.verifiedTvApk(token).inputStream()
    return synchronized(lock) {
      if (!saved.isFile || PREFIX + saved.inputStream().use { digest(it) } != token)
        throw AppUpdateFailure("E_UPDATE_HASH", "The selected TV APK was replaced or removed")
      updater.validatedTvVersion(saved)
      saved.inputStream()
    }
  }
}
