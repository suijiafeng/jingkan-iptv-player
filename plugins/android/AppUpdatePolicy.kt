import java.net.URI

internal class AppUpdateFailure(val code: String, message: String) : Exception(message)

internal data class AppUpdateSpec(
  val apkUrl: String,
  val sha256: String,
  val sizeBytes: Long,
  val versionCode: Long,
  val packageName: String,
  val remoteTv: Boolean,
)

/** Independent of Android so input and upgrade boundaries can be checked on the JVM. */
internal object AppUpdatePolicy {
  const val MAX_BYTES = 512L * 1024 * 1024
  private const val PHONE_PACKAGE = "com.jingkan.personal"
  const val TV_PACKAGE = "com.jingkan.television"
  private val hash = Regex("[a-fA-F0-9]{64}")
  private val releasePath = Regex(
    "/suijiafeng/jingkan-releases/releases/download/[A-Za-z0-9._-]{1,180}/[A-Za-z0-9._-]{1,180}\\.apk",
  )

  fun requireUpdate(condition: Boolean, code: String, message: String) {
    if (!condition) throw AppUpdateFailure(code, message)
  }

  private fun validTarget(target: String, host: String, remoteTv: Boolean): Boolean =
    if (remoteTv) host == PHONE_PACKAGE && target == TV_PACKAGE
    else target == host && (target == PHONE_PACKAGE || target == TV_PACKAGE)

  fun spec(
    apkUrl: String,
    sha256: String,
    sizeBytes: Double,
    versionCode: Double,
    packageName: String,
    installedPackage: String,
    installedVersion: Long,
    remoteTv: Boolean = false,
  ): AppUpdateSpec {
    val uri = try { URI(apkUrl) } catch (_: Exception) { null }
    requireUpdate(
      apkUrl.length <= 4096 && uri != null && uri.scheme == "https" &&
        uri.host == "github.com" && uri.port in listOf(-1, 443) &&
        uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null &&
        releasePath.matches(uri.rawPath.orEmpty()),
      "E_UPDATE_URL", "Only APK assets from the official public release repository are allowed",
    )
    requireUpdate(hash.matches(sha256), "E_UPDATE_HASH", "Invalid expected APK checksum")
    requireUpdate(
      sizeBytes.isFinite() && sizeBytes >= 1 && sizeBytes <= MAX_BYTES && sizeBytes % 1.0 == 0.0,
      "E_UPDATE_SIZE", "Invalid expected APK size",
    )
    requireUpdate(
      validTarget(packageName, installedPackage, remoteTv),
      "E_UPDATE_PACKAGE", "The APK does not match the requested destination",
    )
    requireUpdate(
      versionCode.isFinite() && versionCode >= 1 && versionCode <= 2_100_000_000 &&
        versionCode % 1.0 == 0.0 && (remoteTv || versionCode.toLong() > installedVersion),
      "E_UPDATE_VERSION", "Invalid or outdated Android version code",
    )
    return AppUpdateSpec(apkUrl, sha256.lowercase(), sizeBytes.toLong(), versionCode.toLong(), packageName, remoteTv)
  }

  fun patchUrl(apkUrl: String, url: String): String {
    requireUpdate(
      url == apkUrl.removeSuffix(".apk") + ".jkd",
      "E_UPDATE_URL", "Only the matching official release patch is allowed",
    )
    return url
  }

  fun validHash(value: String) = hash.matches(value)

  fun validatePackage(
    spec: AppUpdateSpec,
    actualPackage: String,
    actualVersion: Long,
    installedPackage: String,
    installedVersion: Long,
    apkSigners: Set<String>,
    installedSigners: Set<String>,
  ) {
    requireUpdate(
      actualPackage == spec.packageName && validTarget(actualPackage, installedPackage, spec.remoteTv),
      "E_UPDATE_PACKAGE", "Downloaded APK does not match the requested destination",
    )
    requireUpdate(
      actualVersion == spec.versionCode && (spec.remoteTv || actualVersion > installedVersion),
      "E_UPDATE_VERSION", "Downloaded APK version is incorrect or is no longer newer",
    )
    // Deliberately require the same current signer set. No new signing key is trusted
    // merely because it occurs somewhere in an APK's claimed rotation history.
    requireUpdate(
      apkSigners.isNotEmpty() && apkSigners == installedSigners,
      "E_UPDATE_SIGNATURE", "Downloaded APK was not signed with the installed application key",
    )
  }
}
