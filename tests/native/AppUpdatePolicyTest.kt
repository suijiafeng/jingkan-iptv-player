/** Run with the Android build's existing Kotlin compiler; no Android device needed. */
fun main() {
  val url = "https://github.com/suijiafeng/jingkan-releases/releases/download/builds-abc/jingkan.apk"
  val hash = "ab".repeat(32)
  fun spec(
    link: String = url,
    bytes: Double = 1024.0,
    code: Double = 8.0,
    name: String = "com.jingkan.personal",
  ) = AppUpdatePolicy.spec(link, hash, bytes, code, name, "com.jingkan.personal", 7)
  fun rejects(code: String, action: () -> Unit) {
    val error = runCatching(action).exceptionOrNull()
    check(error is AppUpdateFailure && error.code == code) { "Expected $code, got $error" }
  }

  val expected = spec()
  check(expected.versionCode == 8L && expected.sizeBytes == 1024L)
  for (link in listOf(
    url.replace("https:", "http:"),
    url.replace("github.com", "github.com.attacker.invalid"),
    url.replace("jingkan-releases/", "different-repo/"),
    url.replace("github.com/", "token@github.com/"),
    "$url?token=anything", "$url#fragment",
    url.replace("/jingkan.apk", "/..%2Fjingkan.apk"),
  )) rejects("E_UPDATE_URL") { spec(link = link) }
  for (bytes in listOf(0.0, 1.5, Double.NaN, Double.POSITIVE_INFINITY, AppUpdatePolicy.MAX_BYTES + 1.0))
    rejects("E_UPDATE_SIZE") { spec(bytes = bytes) }
  for (code in listOf(7.0, 6.0, 8.5, Double.NaN, 2_100_000_001.0))
    rejects("E_UPDATE_VERSION") { spec(code = code) }
  rejects("E_UPDATE_PACKAGE") { spec(name = "com.jingkan.television") }

  AppUpdatePolicy.validatePackage(expected, expected.packageName, 8, expected.packageName, 7,
    setOf("current"), setOf("current"))
  rejects("E_UPDATE_PACKAGE") {
    AppUpdatePolicy.validatePackage(expected, "other.package", 8, expected.packageName, 7,
      setOf("current"), setOf("current"))
  }
  rejects("E_UPDATE_VERSION") {
    AppUpdatePolicy.validatePackage(expected, expected.packageName, 9, expected.packageName, 7,
      setOf("current"), setOf("current"))
  }
  rejects("E_UPDATE_VERSION") {
    AppUpdatePolicy.validatePackage(expected, expected.packageName, 8, expected.packageName, 8,
      setOf("current"), setOf("current"))
  }
  for (signers in listOf(emptySet(), setOf("new"), setOf("current", "untrusted")))
    rejects("E_UPDATE_SIGNATURE") {
      AppUpdatePolicy.validatePackage(expected, expected.packageName, 8, expected.packageName, 7,
        signers, setOf("current"))
    }

  val phone = "com.jingkan.personal"
  val tv = "com.jingkan.television"
  fun remote(host: String = phone, target: String = tv, code: Double = 8.0) =
    AppUpdatePolicy.spec(url, hash, 1024.0, code, target, host, 100, remoteTv = true)
  val tvApk = remote()
  check(tvApk.remoteTv && !expected.remoteTv)
  rejects("E_UPDATE_PACKAGE") { remote(host = tv) }
  rejects("E_UPDATE_PACKAGE") { remote(host = "other.package") }
  rejects("E_UPDATE_PACKAGE") { remote(target = phone) }
  rejects("E_UPDATE_VERSION") { remote(code = 0.0) }
  fun verifyTv(name: String = tv, version: Long = 8, signers: Set<String> = setOf("current")) =
    AppUpdatePolicy.validatePackage(tvApk, name, version, phone, 100, signers, setOf("current"))
  verifyTv() // The TV and phone version codes are independent.
  rejects("E_UPDATE_PACKAGE") { verifyTv(name = phone) }
  rejects("E_UPDATE_VERSION") { verifyTv(version = 9) }
  rejects("E_UPDATE_SIGNATURE") { verifyTv(signers = emptySet()) }
  rejects("E_UPDATE_SIGNATURE") { verifyTv(signers = setOf("current", "other")) }
  println("AppUpdatePolicy: official URL, bounds, package, real version and current-signature checks passed")
}
