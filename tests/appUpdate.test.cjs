const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  parseAppRelease,
  newerRelease,
} = require("../src/features/update/updateManifest.ts");
const {
  AppUpdateController,
} = require("../src/features/update/appUpdateController.ts");

const installed = {
  packageName: "com.jingkan.personal",
  versionName: "1.0.5",
  versionCode: 7,
  sdkInt: 24,
  supportedAbis: ["arm64-v8a", "armeabi-v7a"],
  canInstall: false,
};
const manifest = () => ({
  schemaVersion: 1,
  publishedAt: "2026-11-22T00:00:00Z",
  releaseNotes: "改进播放体验。",
  targets: {
    phone: {
      package: "com.jingkan.personal",
      version: "1.0.6",
      versionCode: 8,
      minSdkVersion: 24,
      abis: ["arm64-v8a"],
      apkUrl:
        "https://github.com/suijiafeng/jingkan-releases/releases/download/test/phone.apk",
      sha256: "a".repeat(64),
      sizeBytes: 4096,
    },
    tv: {
      package: "com.jingkan.television",
      version: "1.1.8",
      versionCode: 16,
      minSdkVersion: 24,
      abis: ["arm64-v8a", "armeabi-v7a"],
      apkUrl:
        "https://github.com/suijiafeng/jingkan-releases/releases/download/test/tv.apk",
      sha256: "b".repeat(64),
      sizeBytes: 8192,
    },
  },
});

function fixture(overrides = {}, manifestSource = manifest, target = "phone") {
  const calls = [];
  let info = { ...installed, packageName: manifest().targets[target].package };
  const native = {
    async getInstalledInfo() {
      return info;
    },
    async startDownload(options) {
      calls.push(["download", options]);
      return "owned-download";
    },
    async getDownload() {
      return { status: "complete", downloadedBytes: 4096, totalBytes: 4096 };
    },
    async verifyDownload(id) {
      calls.push(["verify", id]);
    },
    async cancelDownload(id) {
      calls.push(["cancel", id]);
    },
    async openInstallSettings() {
      calls.push(["settings"]);
    },
    async installDownload(id, askInstaller) {
      calls.push(["install", id, askInstaller]);
    },
    ...overrides,
  };
  const controller = new AppUpdateController({
    target,
    native,
    fetchManifest: async () => manifestSource(),
  });
  return {
    controller,
    native,
    calls,
    allowInstall: () => {
      info = { ...info, canInstall: true };
    },
  };
}

test("更新清单严格区分phone/TV，以实际versionCode判断更新并检查ABI/Android兼容", () => {
  const value = manifest();
  const phone = parseAppRelease(value, "phone");
  const tv = parseAppRelease(value, "tv");
  assert.equal(phone.package, "com.jingkan.personal");
  assert.equal(tv.package, "com.jingkan.television");
  assert.equal(newerRelease(phone, installed), true);
  assert.equal(
    newerRelease({ ...phone, version: "99.0.0", versionCode: 7 }, installed),
    false,
  );
  assert.equal(newerRelease({ ...phone, versionCode: 6 }, installed), false);
  assert.throws(() => newerRelease(tv, installed), /package/);
  assert.throws(
    () => newerRelease(phone, { ...installed, sdkInt: 23 }),
    /android_version/,
  );
  assert.throws(
    () => newerRelease(phone, { ...installed, supportedAbis: ["x86_64"] }),
    /abi/,
  );
});

test("发布说明可用于当前版本，旧版本说明不会显示为当前说明", async () => {
  let versionCode = 8;
  const { controller } = fixture({
    getInstalledInfo: async () => ({ ...installed, versionCode }),
  });
  await controller.check();
  assert.equal(controller.getSnapshot().phase, "current");
  assert.equal(controller.getSnapshot().release, undefined);
  assert.deepEqual(controller.getSnapshot().publishedNotes, {
    version: "1.0.6",
    releaseNotes: "改进播放体验。",
  });

  versionCode = 9;
  await controller.check();
  assert.equal(controller.getSnapshot().phase, "current");
  assert.equal(controller.getSnapshot().publishedNotes, undefined);
});

test("损坏清单、错误平台、HTTP/凭据URL、无hash或异常体积不提供升级", () => {
  for (const patch of [
    { package: "com.jingkan.television" },
    { sha256: "bad" },
    { sizeBytes: 0 },
    { sizeBytes: 1024 * 1024 * 1024 },
    { versionCode: 8.5 },
    { abis: [] },
    { apkUrl: "http://example.com/update.apk" },
    { apkUrl: "https://user:secret@example.com/update.apk" },
  ]) {
    const value = manifest();
    Object.assign(value.targets.phone, patch);
    assert.throws(() => parseAppRelease(value, "phone"), /manifest/);
  }
  const missing = manifest();
  delete missing.targets.phone;
  assert.throws(() => parseAppRelease(missing, "phone"), /not_published/);
  assert.throws(
    () => parseAppRelease({ ...manifest(), schemaVersion: 2 }, "phone"),
    /manifest/,
  );
});

test("查到更新不自动下载，下载校验后仍需显式安装；未知来源授权回来不自动安装", async () => {
  const { controller, calls, allowInstall } = fixture();
  await controller.check();
  assert.equal(controller.getSnapshot().phase, "available");
  assert.deepEqual(calls, []);
  await controller.download();
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.deepEqual(
    calls.map((call) => call[0]),
    ["download", "verify"],
  );
  assert.ok(calls[0][1].title);
  assert.ok(calls[0][1].description);
  await controller.install();
  assert.equal(controller.getSnapshot().phase, "permission");
  assert.equal(calls.at(-1)[0], "settings");
  await controller.install("system");
  assert.equal(calls.at(-1)[0], "settings", "手机不能使用电视的系统安装入口");
  allowInstall();
  await controller.refreshPermission();
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.ok(!calls.some((call) => call[0] === "install"));
  await controller.install();
  assert.equal(controller.getSnapshot().phase, "installer");
  controller.dispose();
  assert.equal(calls.at(-1)[0], "install", "installer读取APK期间不能删除文件");
});

test("电视没有授权设置页时，用户可以明确选择系统安装，返回后不会自动重试", async () => {
  const { controller, calls, allowInstall } = fixture(
    {
      async openInstallSettings() {
        throw { code: "E_UPDATE_SETTINGS" };
      },
    },
    manifest,
    "tv",
  );
  await controller.check();
  await controller.download();
  await controller.install("system");
  assert.equal(controller.getSnapshot().phase, "ready");
  await controller.install();
  assert.equal(controller.getSnapshot().phase, "permission");
  assert.deepEqual(calls.map(([kind]) => kind), ["download", "verify"]);
  await controller.openSettings();
  assert.equal(controller.getSnapshot().error, "E_UPDATE_SETTINGS");
  await controller.install("system");
  assert.equal(controller.getSnapshot().phase, "installer");
  assert.deepEqual(calls.at(-1), ["install", "owned-download", true]);
  await controller.refreshPermission();
  assert.equal(controller.getSnapshot().phase, "permission");
  await controller.openSettings();
  allowInstall();
  await controller.refreshPermission();
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.equal(controller.getSnapshot().error, undefined);
  assert.equal(calls.length, 3);
  await controller.install();
  assert.deepEqual(calls.at(-1), ["install", "owned-download", false]);
});

test("电视系统拒绝安装后仍可打开设置，安装前校验失败则需重新下载", async () => {
  let code = "E_UPDATE_PERMISSION";
  const { controller, calls } = fixture(
    {
      async installDownload() {
        throw { code };
      },
    },
    manifest,
    "tv",
  );
  await controller.check();
  await controller.download();
  await controller.install();
  await controller.install("system");
  assert.equal(controller.getSnapshot().phase, "permission");
  assert.equal(controller.getSnapshot().error, code);
  await controller.openSettings();
  assert.equal(calls.at(-1)[0], "settings");
  code = "E_UPDATE_SIGNATURE";
  await controller.install("system");
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().retry, "download");
  assert.equal(calls.at(-1)[0], "cancel");
});

test("电视安装前查询超时后可以手动重试，迟到的授权结果不会启动安装", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { controller, calls, native, allowInstall } = fixture({}, manifest, "tv");
  await controller.check();
  await controller.download();
  allowInstall();
  const getInfo = native.getInstalledInfo;
  let finish;
  native.getInstalledInfo = () => new Promise((resolve) => (finish = resolve));
  const request = controller.install();
  context.mock.timers.tick(15_000);
  await request;
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().retry, "install");
  assert.equal(controller.getSnapshot().error, "E_UPDATE_UNAVAILABLE");
  native.getInstalledInfo = getInfo;
  finish(await getInfo());
  await new Promise(setImmediate);
  assert.deepEqual(calls.map(([kind]) => kind), ["download", "verify"]);
  await controller.install();
  assert.equal(controller.getSnapshot().phase, "installer");
  assert.equal(calls.at(-1)[0], "install");
});

test("电视系统安装启动较慢时放开返回，离开后不重复启动、不删除安装包", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { controller, calls, native } = fixture({}, manifest, "tv");
  await controller.check();
  await controller.download();
  await controller.install();
  let finish;
  native.installDownload = (...args) => {
    calls.push(["install", ...args]);
    return new Promise((resolve) => (finish = resolve));
  };
  const request = controller.install("system");
  await new Promise(setImmediate);
  assert.deepEqual(calls.at(-1), ["install", "owned-download", true]);
  context.mock.timers.tick(14_999);
  assert.ok(!controller.getSnapshot().installDelayed);
  context.mock.timers.tick(1);
  assert.equal(controller.getSnapshot().installDelayed, true);
  controller.cancel();
  controller.activate();
  await controller.check();
  await controller.install();
  await controller.install("system");
  assert.equal(controller.getSnapshot().phase, "installing");
  controller.dispose();
  controller.activate();
  await controller.check();
  finish();
  await request;
  assert.equal(controller.getSnapshot().phase, "available");
  assert.ok(!controller.getSnapshot().installDelayed);
  assert.deepEqual(calls.map(([kind]) => kind), ["download", "verify", "install"]);
});

test("电视普通安装迟到的成功回调仍会更新页面，手机不启用等待提示", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  for (const target of ["tv", "phone"]) {
    const { controller, native, allowInstall } = fixture({}, manifest, target);
    await controller.check();
    await controller.download();
    allowInstall();
    let finish;
    native.installDownload = () => new Promise((resolve) => (finish = resolve));
    const request = controller.install();
    await new Promise(setImmediate);
    context.mock.timers.tick(15_000);
    assert.equal(controller.getSnapshot().phase, "installing");
    assert.equal(!!controller.getSnapshot().installDelayed, target === "tv");
    finish();
    await request;
    assert.equal(controller.getSnapshot().phase, "installer");
    assert.ok(!controller.getSnapshot().installDelayed);
  }
});

test("取消检查后迟到的API结果不得重新弹出可升级状态", async () => {
  const { native } = fixture();
  let complete;
  const controller = new AppUpdateController({
    target: "phone",
    native,
    fetchManifest: () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  });
  const pending = controller.check();
  await new Promise(setImmediate);
  controller.cancel();
  complete(manifest());
  await pending;
  assert.equal(controller.getSnapshot().phase, "idle");
  assert.equal(controller.getSnapshot().release, undefined);
});

test("下载入队前退出页面，迟到的downloadId会被清理且不会进入校验或安装", async () => {
  let complete;
  const { controller, calls } = fixture({
    startDownload: () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  });
  await controller.check();
  const pending = controller.download();
  await new Promise(setImmediate);
  controller.dispose();
  complete("late-download");
  await pending;
  assert.deepEqual(calls, [["cancel", "late-download"]]);
});

test("hash/签名验证失败删除当前下载并保留可重试版本，不启动安装", async () => {
  let fail = true;
  const { controller, calls } = fixture({
    async verifyDownload() {
      if (fail) throw { code: "E_UPDATE_SIGNATURE" };
    },
  });
  await controller.check();
  await controller.download();
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().error, "E_UPDATE_SIGNATURE");
  assert.equal(controller.getSnapshot().retry, "download");
  assert.equal(controller.getSnapshot().release.versionCode, 8);
  assert.equal(calls.at(-1)[0], "cancel");
  assert.ok(!calls.some((call) => call[0] === "install"));
  fail = false;
  await controller.download();
  assert.equal(controller.getSnapshot().phase, "ready");
});

test("校验过程中返回取消，迟到的校验成功不恢复安装按钮", async () => {
  let complete;
  const { controller, calls } = fixture({
    verifyDownload: () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  });
  await controller.check();
  const pending = controller.download();
  await new Promise(setImmediate);
  assert.equal(controller.getSnapshot().phase, "verifying");
  controller.cancel();
  complete();
  await pending;
  assert.equal(controller.getSnapshot().phase, "available");
  assert.equal(calls.at(-1)[0], "cancel");
  assert.ok(!calls.some((call) => call[0] === "install"));
});

test("无进度下载有界结束并清理，API失败可重新检查", async () => {
  let now = 0;
  const { native, calls } = fixture({
    async getDownload() {
      return { status: "paused", downloadedBytes: 0, totalBytes: 4096 };
    },
  });
  let fail = true;
  const controller = new AppUpdateController({
    target: "phone",
    native,
    now: () => now,
    delay: async () => {
      now += 60_000;
    },
    fetchManifest: async () => {
      if (fail) throw Error("offline");
      return manifest();
    },
  });
  await controller.check();
  assert.equal(controller.getSnapshot().phase, "error");
  fail = false;
  await controller.check();
  await controller.download();
  assert.equal(controller.getSnapshot().error, "download_timeout");
  assert.equal(calls.at(-1)[0], "cancel");
});

test("取消下载失败后重试仍清理旧任务；安装前校验失败回到重新下载", async () => {
  let cancelAttempts = 0;
  const { controller, allowInstall } = fixture({
    async cancelDownload() {
      if (++cancelAttempts === 1) throw Error("download service busy");
    },
    async installDownload() {
      throw { code: "E_UPDATE_HASH" };
    },
  });
  await controller.check();
  await controller.download();
  controller.cancel();
  await new Promise(setImmediate);
  assert.equal(controller.getSnapshot().error, "cancel");
  await controller.check();
  assert.equal(cancelAttempts, 2);
  assert.equal(controller.getSnapshot().phase, "available");
  await controller.download();
  allowInstall();
  await controller.install();
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().retry, "download");
  assert.equal(cancelAttempts, 3);
});

function deltaManifest(target = "phone") {
  const value = manifest();
  value.targets[target].delta = {
    baseVersionCode: 7,
    baseSha256: "b".repeat(64),
    sha256: "c".repeat(64),
    sizeBytes: 512,
    url: value.targets[target].apkUrl.replace(/\.apk$/, ".jkd"),
  };
  return value;
}

test("invalid optional patches leave the full APK available", () => {
  for (const invalid of [
    { baseVersionCode: 8 },
    { baseSha256: "invalid" },
    { sizeBytes: 4090 },
    { url: "https://example.com/phone.jkd" },
  ]) {
    const value = deltaManifest();
    Object.assign(value.targets.phone.delta, invalid);
    assert.equal(parseAppRelease(value, "phone").delta, undefined);
    assert.equal(parseAppRelease(value, "phone").sizeBytes, 4096);
  }
});

test("matching version downloads a patch and a failed patch waits for explicit full APK retry", async () => {
  let options;
  const { controller, calls } = fixture(
    {
      getInstalledInfo: async () => ({ ...installed, supportsDelta: true }),
      async startDownload(next) {
        options = next;
        return options.patchUrl ? "patch" : "full";
      },
      async getDownload() {
        const size = options.patchSizeBytes ?? options.sizeBytes;
        return { status: "complete", downloadedBytes: size, totalBytes: size };
      },
      async verifyDownload(id) {
        if (id === "patch") throw new Error("invalid patch");
      },
    },
    deltaManifest,
  );
  await controller.check();
  assert.equal(controller.getSnapshot().totalBytes, 512);
  await controller.download();
  assert.ok(options.patchUrl.endsWith(".jkd"));
  assert.equal(controller.getSnapshot().totalBytes, 4096);
  assert.equal(controller.getSnapshot().error, "delta");
  assert.deepEqual(calls, [["cancel", "patch"]]);

  await controller.download();
  assert.equal(options.patchUrl, undefined);
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.equal(controller.getSnapshot().totalBytes, 4096);
});

test("transient patch download failure keeps patch retryable without flashing full APK size", async () => {
  let failTransfer = true;
  const observedTotals = [];
  let lastOptions;
  const { controller } = fixture(
    {
      getInstalledInfo: async () => ({ ...installed, supportsDelta: true }),
      async startDownload(next) {
        lastOptions = next;
        return "patch";
      },
      async getDownload() {
        if (failTransfer)
          return { status: "failed", downloadedBytes: 0, totalBytes: 512 };
        return { status: "complete", downloadedBytes: 512, totalBytes: 512 };
      },
    },
    deltaManifest,
  );
  controller.subscribe(() => {
    const snap = controller.getSnapshot();
    if (snap.phase === "downloading") observedTotals.push(snap.totalBytes);
  });
  await controller.check();
  await controller.download();
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().error, "download");
  assert.equal(controller.getSnapshot().totalBytes, 512);
  assert.ok(observedTotals.every((size) => size === 512));

  failTransfer = false;
  await controller.download();
  assert.ok(lastOptions.patchUrl.endsWith(".jkd"));
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.equal(controller.getSnapshot().totalBytes, 512);
});

test("手机和电视的补丁已下架时，取消和重新检查后仍等待手动下载完整包", async () => {
  for (const [target, reason] of [
    ["phone", "404"],
    ["tv", "410"],
  ]) {
    const value = deltaManifest(target);
    const release = value.targets[target];
    let cancelFull = false;
    const { controller, calls } = fixture(
      {
        getInstalledInfo: async () => ({
          ...installed,
          packageName: release.package,
          supportsDelta: true,
        }),
        async getDownload() {
          if (cancelFull) controller.cancel();
          return { status: "failed", reason, downloadedBytes: 0, totalBytes: 0 };
        },
      },
      () => value,
      target,
    );
    await controller.check();
    await controller.download();
    assert.equal(calls[0][1].patchUrl, release.delta.url);
    assert.equal(controller.getSnapshot().error, "delta");
    assert.equal(controller.getSnapshot().retry, "download");
    assert.equal(controller.getSnapshot().totalBytes, release.sizeBytes);
    assert.equal(controller.getSnapshot().fullDownload, true);
    assert.deepEqual(calls.map(([kind]) => kind), ["download", "cancel"]);

    cancelFull = true;
    await controller.download();
    assert.equal(calls[2][1].patchUrl, undefined);
    assert.equal(controller.getSnapshot().phase, "available");
    assert.equal(controller.getSnapshot().error, undefined);
    assert.equal(controller.getSnapshot().fullDownload, true);
    assert.equal(controller.getSnapshot().totalBytes, release.sizeBytes);
    await controller.check();
    assert.equal(controller.getSnapshot().totalBytes, release.sizeBytes);
    assert.equal(controller.getSnapshot().fullDownload, true);
    assert.equal(calls.length, 4);

    cancelFull = false;
    await controller.download();
    assert.equal(calls[4][1].patchUrl, undefined);
    assert.equal(controller.getSnapshot().error, "download");
    assert.equal(controller.getSnapshot().fullDownload, true);

    release.sha256 = "d".repeat(64);
    release.versionCode++;
    await controller.check();
    assert.equal(controller.getSnapshot().totalBytes, 512);
    assert.equal(controller.getSnapshot().fullDownload, false);
  }
});

test("补丁首次超时可重试，重新检查后再次传输失败才改为手动下载完整包", async () => {
  let now = 0;
  let status = "paused";
  const { native, calls } = fixture({
    getInstalledInfo: async () => ({ ...installed, supportsDelta: true }),
    getDownload: async () => ({ status, downloadedBytes: 128, totalBytes: 512 }),
  });
  const controller = new AppUpdateController({
    target: "phone",
    native,
    fetchManifest: async () => deltaManifest(),
    now: () => now,
    delay: async () => {
      now += 121_000;
    },
  });
  await controller.check();
  await controller.download();
  assert.equal(controller.getSnapshot().error, "download_timeout");
  assert.equal(controller.getSnapshot().totalBytes, 512);
  assert.equal(controller.getSnapshot().fullDownload, false);
  await controller.check();
  status = "failed";
  await controller.download();
  assert.equal(controller.getSnapshot().error, "delta");
  assert.equal(controller.getSnapshot().downloadedBytes, 0);
  assert.equal(controller.getSnapshot().totalBytes, 4096);
  assert.equal(controller.getSnapshot().fullDownload, true);
  const downloads = calls.filter(([kind]) => kind === "download");
  assert.equal(downloads.length, 2);
  assert.ok(downloads.every(([, options]) => options.patchUrl));
});

test("skipped versions and older clients download only the full APK", async () => {
  for (const info of [
    installed,
    { ...installed, supportsDelta: true, versionCode: 6 },
  ]) {
    const { controller, calls } = fixture(
      { getInstalledInfo: async () => info },
      deltaManifest,
    );
    await controller.check();
    await controller.download();
    assert.equal(
      calls.find(([kind]) => kind === "download")[1].patchUrl,
      undefined,
    );
    assert.equal(controller.getSnapshot().phase, "ready");
  }
});
