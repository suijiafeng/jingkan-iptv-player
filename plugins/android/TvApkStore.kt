import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.CancellationSignal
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
    private const val IMPORT_PREFIX = "jingkan-tv-import-"
    private var cleanedImports = false
  }

  private val saved = File(context.noBackupFilesDir, "jingkan-tv.apk")
  private val pending = File(context.noBackupFilesDir, "jingkan-tv.pending.apk")

  private fun checkActive(job: Import? = null) {
    if (Thread.currentThread().isInterrupted || job?.cancelled == true)
      throw AppUpdateFailure("E_UPDATE_CANCELLED", "The TV installer session ended")
  }

  private fun digest(input: InputStream, output: OutputStream? = null, job: Import? = null): String {
    val hash = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(128 * 1024)
    var size = 0L
    while (true) {
      checkActive(job)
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
    if (!cleanedImports) {
      // Only on the first load in this process. Other React hosts may still be importing.
      for (file in context.noBackupFilesDir.listFiles().orEmpty()) {
        if (file.name.startsWith(IMPORT_PREFIX) && file.name.endsWith(".apk")) file.delete()
      }
      cleanedImports = true
    }
    remove(pending) // Discard an interrupted import. Never promote an unchecked file.
    if (!saved.exists()) null else info(saved, saved.inputStream().use { digest(it) })
  }

  fun clear() = synchronized(lock) {
    remove(pending)
    remove(saved)
  }

  class Import(val id: String) {
    val signal = CancellationSignal()
    @Volatile var cancelled = false
    @Volatile var input: InputStream? = null
    @Volatile var file: File? = null
    @Volatile var metadata: WritableMap? = null
  }

  // A provider may ignore cancellation or block in open/read/close. Keep all its IO
  // outside the shared store lock, with no way to publish from this worker.
  fun prepareImport(job: Import, value: String) {
    val uri = Uri.parse(value)
    if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority.isNullOrBlank())
      throw AppUpdateFailure("E_TV_IMPORT", "Select an APK with the system file picker")
    checkActive(job)
    val descriptor = context.contentResolver.openAssetFileDescriptor(uri, "r", job.signal)
      ?: throw AppUpdateFailure("E_TV_IMPORT", "Cannot read the selected document")
    val sha256 = descriptor.use {
      it.createInputStream().use { input ->
        job.input = input
        try {
          checkActive(job)
          val file = File.createTempFile(IMPORT_PREFIX, ".apk", context.noBackupFilesDir)
          job.file = file
          copy(input, file, job)
        } finally {
          job.input = null
        }
      }
    }
    checkActive(job)
    job.metadata = info(checkNotNull(job.file), sha256)
  }

  fun commitImport(job: Import, claim: () -> Boolean): WritableMap = synchronized(lock) {
    val metadata = checkNotNull(job.metadata)
    val file = checkNotNull(job.file)
    checkActive()
    if (!claim()) throw AppUpdateFailure("E_UPDATE_CANCELLED", "Import cancelled")
    Os.rename(file.absolutePath, saved.absolutePath)
    metadata
  }

  private fun copy(input: InputStream, file: File, job: Import? = null): String {
    return file.outputStream().use { output ->
      val hash = digest(input, output, job)
      output.fd.sync()
      hash
    }
  }

  fun saveDownload(id: String): WritableMap = synchronized(lock) {
    remove(pending)
    try {
      val sha256 = updater.verifiedTvApk(id).inputStream().use { copy(it, pending) }
      val metadata = info(pending, sha256)
      updater.commitSavedTvApk(id, sha256) {
        checkActive()
        // Both paths are in the same private directory. Never unlink the old APK first.
        Os.rename(pending.absolutePath, saved.absolutePath)
      }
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
