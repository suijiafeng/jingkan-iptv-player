export type UpdateTarget = "phone" | "tv";

export interface InstalledApp {
  packageName: string;
  versionName: string;
  versionCode: number;
  sdkInt: number;
  supportedAbis: string[];
  canInstall: boolean;
  supportsDelta?: boolean;
}

export interface ApkDelta {
  baseVersionCode: number;
  baseSha256: string;
  url: string;
  sha256: string;
  sizeBytes: number;
}

export interface AppRelease {
  package: string;
  version: string;
  versionCode: number;
  minSdkVersion: number;
  abis: string[];
  apkUrl: string;
  sha256: string;
  sizeBytes: number;
  releaseNotes: string;
  publishedAt: string;
  delta?: ApkDelta;
}

export class AppUpdateError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "AppUpdateError";
  }
}

const PACKAGES = {
  phone: "com.jingkan.personal",
  tv: "com.jingkan.television",
};
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const integer = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= min &&
  value <= max;

export function updateHttpsUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 4096)
    throw new AppUpdateError("manifest");
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.hash
    )
      throw new Error();
    return url.href;
  } catch {
    throw new AppUpdateError("manifest");
  }
}

/** Read only the matching platform; another platform's APK is never a fallback. */
export function parseAppRelease(
  value: unknown,
  target: UpdateTarget,
): AppRelease {
  if (!record(value) || value.schemaVersion !== 1 || !record(value.targets))
    throw new AppUpdateError("manifest");
  const row = value.targets[target];
  if (!record(row)) throw new AppUpdateError("not_published");
  if (
    row.package !== PACKAGES[target] ||
    typeof row.version !== "string" ||
    !/^[0-9][A-Za-z0-9.+-]{0,63}$/.test(row.version) ||
    !integer(row.versionCode, 1, 2_100_000_000) ||
    !integer(row.minSdkVersion, 1, 1000) ||
    !Array.isArray(row.abis) ||
    !row.abis.length ||
    !row.abis.every(
      (abi) =>
        typeof abi === "string" &&
        /^(arm64-v8a|armeabi-v7a|x86|x86_64)$/.test(abi),
    ) ||
    typeof row.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(row.sha256) ||
    !integer(row.sizeBytes, 1, 512 * 1024 * 1024) ||
    typeof value.releaseNotes !== "string" ||
    value.releaseNotes.length > 12_000 ||
    typeof value.publishedAt !== "string" ||
    value.publishedAt.length > 64 ||
    !Number.isFinite(Date.parse(value.publishedAt))
  )
    throw new AppUpdateError("manifest");
  const apkUrl = updateHttpsUrl(row.apkUrl);
  const delta = parseDelta(row.delta, apkUrl, row.versionCode, row.sizeBytes);
  return {
    ...(delta ? { delta } : {}),
    package: row.package,
    version: row.version,
    versionCode: row.versionCode,
    minSdkVersion: row.minSdkVersion,
    abis: row.abis,
    apkUrl,
    sha256: row.sha256.toLowerCase(),
    sizeBytes: row.sizeBytes,
    releaseNotes: value.releaseNotes.trim(),
    publishedAt: value.publishedAt,
  };
}

function parseDelta(
  value: unknown,
  apkUrl: string,
  versionCode: number,
  size: number,
): ApkDelta | undefined {
  if (
    !record(value) ||
    !integer(value.baseVersionCode, 1, versionCode - 1) ||
    !integer(value.sizeBytes, 1, Math.floor(size * 0.8)) ||
    typeof value.baseSha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(value.baseSha256) ||
    typeof value.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(value.sha256) ||
    !apkUrl.endsWith(".apk") ||
    value.url !== apkUrl.slice(0, -4) + ".jkd"
  )
    return;
  return {
    baseVersionCode: value.baseVersionCode,
    baseSha256: value.baseSha256.toLowerCase(),
    url: value.url,
    sha256: value.sha256.toLowerCase(),
    sizeBytes: value.sizeBytes,
  };
}

export function newerRelease(
  release: AppRelease,
  installed: InstalledApp,
): boolean {
  if (release.package !== installed.packageName)
    throw new AppUpdateError("package");
  if (release.versionCode <= installed.versionCode) return false;
  if (release.minSdkVersion > installed.sdkInt)
    throw new AppUpdateError("android_version");
  if (!release.abis.some((abi) => installed.supportedAbis.includes(abi)))
    throw new AppUpdateError("abi");
  return true;
}
