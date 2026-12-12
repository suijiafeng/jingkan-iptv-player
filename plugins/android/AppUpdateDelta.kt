import java.io.DataInputStream
import java.io.File
import java.io.RandomAccessFile
import java.util.zip.GZIPInputStream

internal object AppUpdateDelta {
  fun apply(base: File, patch: File, output: File, expectedSize: Long, checkActive: () -> Unit) {
    RandomAccessFile(base, "r").use { source ->
      DataInputStream(GZIPInputStream(patch.inputStream().buffered())).use { input ->
        output.outputStream().buffered().use { result ->
          require(input.readInt() == 0x4a4b4431) { "Invalid APK patch format" }
          val buffer = ByteArray(128 * 1024)
          var written = 0L
          while (true) {
            checkActive()
            val operation = input.readUnsignedByte()
            if (operation == 0) break
            require(operation == 1 || operation == 2) { "Invalid APK patch instruction" }
            var remaining = input.readInt()
            require(remaining > 0 && remaining <= expectedSize - written) { "Invalid APK patch length" }
            if (operation == 2) {
              val offset = input.readInt().toLong()
              require(offset >= 0 && remaining <= source.length() - offset) { "Invalid base APK range" }
              source.seek(offset)
            }
            written += remaining
            while (remaining > 0) {
              checkActive()
              val count = minOf(remaining, buffer.size)
              if (operation == 1) input.readFully(buffer, 0, count)
              else source.readFully(buffer, 0, count)
              result.write(buffer, 0, count)
              remaining -= count
            }
          }
          require(written == expectedSize && input.read() == -1) { "Incomplete APK patch" }
        }
      }
    }
  }
}
