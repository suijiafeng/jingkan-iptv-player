const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  TvInstallController,
  validTvAddress,
} = require("../src/features/update/tvInstallController.ts");

const address = "192.168.1.20";
const base = "https://github.com/suijiafeng/jingkan-releases/releases/download/test";
const phone = {
  package: "com.jingkan.personal",
  version: "2.1.0",
  versionCode: 76,
  minSdkVersion: 24,
  abis: ["arm64-v8a"],
  apkUrl: `${base}/phone.apk`,
  sha256: "a".repeat(64),
  sizeBytes: 4096,
};
const tv = {
  ...phone,
  package: "com.jingkan.television",
  versionCode: 84,
  apkUrl: `${base}/tv.apk`,
  sha256: "b".repeat(64),
  sizeBytes: 8192,
  delta: {
    baseVersionCode: 83,
    baseSha256: "c".repeat(64),
    url: `${base}/tv.jkd`,
    sha256: "d".repeat(64),
    sizeBytes: 512,
  },
};

const savedApk = {
  token: `saved:${tv.sha256}`,
  version: tv.version,
  versionCode: tv.versionCode,
  sizeBytes: tv.sizeBytes,
  sha256: tv.sha256,
};
const importUri = "content://documents/tv.apk";
const newerApk = { ...savedApk, version: "2.2.0", token: "newer" };

function fixture({
  targets = { phone, tv },
  verify,
  install,
  prepareImport,
  commitImport,
  ...overrides
} = {}) {
  const calls = [];
  const controller = new TvInstallController({
    fetchManifest: async () => ({
      schemaVersion: 1,
      publishedAt: "2026-12-01T00:00:00Z",
      releaseNotes: "",
      targets,
    }),
    getSavedApk: async () => null,
    async saveDownload(id) {
      calls.push(["save", id]);
      return savedApk;
    },
    pickApk: async () => null,
    async prepareImport(id, uri) {
      calls.push(["prepare", id, uri]);
      await prepareImport?.(id, uri);
    },
    cancelImport(id) {
      calls.push(["cancelImport", id]);
    },
    async commitImport(id) {
      calls.push(["commit", id]);
      return commitImport ? commitImport(id) : savedApk;
    },
    async clearSavedApk() {
      calls.push(["clear"]);
    },
    async download({ package: name, apkUrl, versionCode, sizeBytes, sha256 }) {
      calls.push(["download", name, apkUrl, versionCode, sizeBytes, sha256]);
      return "tv-token";
    },
    getDownload: async () => ({
      status: "complete",
      downloadedBytes: tv.sizeBytes,
      totalBytes: tv.sizeBytes,
    }),
    async verifyDownload(id) {
      calls.push(["verify", id]);
      await verify?.();
    },
    async install(id, ip, port, onTransfer) {
      calls.push(["install", id, ip, port]);
      if (install) return install();
      onTransfer();
    },
    async cancelDownload(id) {
      calls.push(["cleanup", id]);
    },
    ...overrides,
  });
  return { controller, calls };
}

test("电视地址只接受私网 IPv4 和有效端口，非法地址不触发下载", async () => {
  for (const ip of ["10.0.0.1", "172.16.0.1", "172.31.255.254", address]) {
    assert.ok(validTvAddress(ip, "1"));
    assert.ok(validTvAddress(ip, "65535"));
  }
  for (const ip of [
    "172.15.255.254", "172.32.0.1", "192.169.0.1", "127.0.0.1",
    "8.8.8.8", "10.0.0.256", "10.0.0.01", "tv.local", "::1",
  ]) assert.equal(validTvAddress(ip, "5555"), false, ip);
  for (const port of ["0", "65536", "1.5", "5555x", ""])
    assert.equal(validTvAddress(address, port), false, port);
  const { controller, calls } = fixture();
  await controller.load();
  await controller.start("8.8.8.8", "5555");
  assert.equal(controller.getSnapshot().error, "address");
  assert.deepEqual(calls, []);
});

test("用户确认后使用电视完整包元数据，先校验再向指定电视安装", async () => {
  const { controller, calls } = fixture();
  await controller.load();
  assert.deepEqual(calls, []);
  await controller.start(address, "5560");
  assert.equal(controller.getSnapshot().phase, "success");
  assert.deepEqual(calls, [
    ["download", tv.package, tv.apkUrl, tv.versionCode, tv.sizeBytes, tv.sha256],
    ["verify", "tv-token"],
    ["install", "tv-token", address, 5560],
    ["cleanup", "tv-token"],
  ]);
});

test("电视包缺失或错配时不能改用手机包", async () => {
  for (const targets of [{ phone }, { phone, tv: phone }]) {
    const { controller, calls } = fixture({ targets });
    await controller.load();
    await controller.start(address, "5555");
    assert.equal(controller.getSnapshot().error, "manifest");
    assert.deepEqual(calls, []);
  }
});

test("校验中取消立即清理，迟到的校验成功不会启动安装", async () => {
  const pending = Promise.withResolvers();
  const { controller, calls } = fixture({ verify: () => pending.promise });
  await controller.load();
  const running = controller.start(address, "5555");
  await new Promise(setImmediate);
  assert.equal(controller.getSnapshot().phase, "verifying");
  controller.cancel();
  assert.deepEqual(calls.at(-1), ["cleanup", "tv-token"]);
  pending.resolve();
  await running;
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.deepEqual(calls.map(([kind]) => kind), ["download", "verify", "cleanup"]);
});

test("验签失败不连接电视，电视拒绝授权时提示拒绝并清理下载", async () => {
  for (const [step, code, error] of [
    ["verify", "E_UPDATE_SIGNATURE", "verify"],
    ["install", "E_TV_DENIED", "denied"],
  ]) {
    const { controller, calls } = fixture({ [step]: () => Promise.reject({ code }) });
    await controller.load();
    await controller.start(address, "5555");
    assert.equal(controller.getSnapshot().phase, "error");
    assert.equal(controller.getSnapshot().error, error);
    assert.equal(calls.some(([kind]) => kind === "install"), step === "install");
    assert.deepEqual(calls.at(-1), ["cleanup", "tv-token"]);
  }
});

test("提前下载无需电视地址，校验保存后清理临时包，确认安装时直接使用副本", async () => {
  const { controller, calls } = fixture();
  await controller.load();
  await controller.preload();
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.deepEqual(controller.getSnapshot().saved, savedApk);
  assert.equal(controller.getSnapshot().useSaved, true);
  assert.deepEqual(calls, [
    ["download", tv.package, tv.apkUrl, tv.versionCode, tv.sizeBytes, tv.sha256],
    ["verify", "tv-token"],
    ["save", "tv-token"],
    ["cleanup", "tv-token"],
  ]);
  await controller.start(address, "5555");
  assert.equal(controller.getSnapshot().phase, "success");
  assert.deepEqual(calls.slice(4), [["install", savedApk.token, address, 5555]]);
});

test("离线打开时已保存的电视包仍可安装", async () => {
  const { controller, calls } = fixture({
    getSavedApk: async () => savedApk,
    fetchManifest: async () => { throw new Error("offline"); },
  });
  await controller.load();
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.equal(controller.getSnapshot().error, undefined);
  assert.equal(controller.getSnapshot().checking, false);
  await controller.start(address, "5555");
  assert.deepEqual(calls, [["install", savedApk.token, address, 5555]]);
  assert.equal(controller.getSnapshot().phase, "success");
});

test("在线查询尚未超时时可选择本地包并安装，迟到的超时不会覆盖安装结果", async () => {
  const manifest = Promise.withResolvers();
  const { controller, calls } = fixture({
    fetchManifest: () => manifest.promise,
    pickApk: async () => importUri,
  });
  const loading = controller.load();
  await new Promise(setImmediate);
  assert.equal(controller.getSnapshot().checking, true);
  await controller.manageSaved("pick");
  assert.deepEqual(controller.getSnapshot().saved, savedApk);
  assert.equal(controller.getSnapshot().useSaved, true);
  await controller.start(address, "5555");
  const id = calls[0][1];
  assert.ok(typeof id === "string" && id.length > 0);
  assert.deepEqual(calls, [
    ["prepare", id, importUri],
    ["commit", id],
    ["install", savedApk.token, address, 5555],
  ]);
  manifest.reject(new Error("timeout"));
  await loading;
  assert.equal(controller.getSnapshot().checking, false);
  assert.equal(controller.getSnapshot().phase, "success");
  assert.equal(controller.getSnapshot().error, undefined);
});

test("取消选文件、读取失败、验签失败或写入失败均保留上一个可用安装包", async () => {
  for (const [step, code, error] of [
    ["pickApk", null, undefined],
    ["pickApk", "E_TV_IMPORT", "local"],
    ["prepareImport", "E_UPDATE_SIGNATURE", "verify"],
    ["commitImport", "E_TV_STORAGE", "local"],
  ]) {
    const { controller, calls } = fixture({
      getSavedApk: async () => savedApk,
      pickApk: async () => importUri,
      async [step]() {
        if (code) throw { code };
        return null;
      },
    });
    await controller.load();
    await controller.manageSaved("pick");
    const state = controller.getSnapshot();
    assert.equal(state.phase, error ? "error" : "ready");
    assert.equal(state.error, error);
    assert.deepEqual(state.saved, savedApk);
    assert.equal(state.useSaved, true);
    assert.equal(controller.locked, false);
    assert.equal(
      calls.some(([kind]) => kind === "commit"),
      step === "commitImport",
    );
    await controller.start(address, "5555");
    assert.deepEqual(calls.at(-1), ["install", savedApk.token, address, 5555]);
  }
});

test("选文件时可立即取消，迟到的文件地址不会开始读取", async () => {
  const picker = Promise.withResolvers();
  const { controller, calls } = fixture({
    getSavedApk: async () => savedApk,
    pickApk: () => picker.promise,
  });
  await controller.load();
  const pending = controller.manageSaved("pick");
  assert.equal(controller.getSnapshot().phase, "reading");
  assert.equal(controller.locked, false);
  assert.equal(controller.cancellable, true);
  controller.cancel();
  assert.equal(controller.getSnapshot().phase, "ready");
  picker.resolve(importUri);
  await pending;
  assert.deepEqual(calls, []);
  assert.equal(controller.getSnapshot().saved, savedApk);
});

test("取消读取立即清理任务，迟到的读取结果不能提交或覆盖新包", async () => {
  const first = Promise.withResolvers();
  let attempts = 0;
  const { controller, calls } = fixture({
    getSavedApk: async () => savedApk,
    pickApk: async () => importUri,
    prepareImport: () => (++attempts === 1 ? first.promise : undefined),
    commitImport: async () => newerApk,
  });
  await controller.load();
  const pending = controller.manageSaved("pick");
  await new Promise(setImmediate);
  const firstId = calls[0][1];
  assert.equal(controller.getSnapshot().phase, "reading");
  assert.equal(controller.locked, false);
  assert.equal(controller.cancellable, true);
  controller.cancel();
  assert.deepEqual(calls.at(-1), ["cancelImport", firstId]);
  assert.equal(controller.getSnapshot().phase, "ready");
  assert.equal(controller.getSnapshot().saved, savedApk);
  assert.equal(controller.getSnapshot().useSaved, true);

  await controller.manageSaved("pick");
  const secondId = calls[2][1];
  assert.notEqual(firstId, secondId);
  first.resolve();
  await pending;
  await new Promise(setImmediate);
  assert.deepEqual(calls, [
    ["prepare", firstId, importUri],
    ["cancelImport", firstId],
    ["prepare", secondId, importUri],
    ["commit", secondId],
  ]);
  assert.equal(controller.getSnapshot().saved, newerApk);
  assert.equal(controller.getSnapshot().error, undefined);
});

test("选文件不计入读取时限，读取满两分钟后超时并保留旧包", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const picker = Promise.withResolvers();
  const reading = Promise.withResolvers();
  const { controller, calls } = fixture({
    getSavedApk: async () => savedApk,
    pickApk: () => picker.promise,
    prepareImport: () => reading.promise,
  });
  await controller.load();
  const pending = controller.manageSaved("pick");
  context.mock.timers.tick(180_000);
  await new Promise(setImmediate);
  assert.equal(controller.getSnapshot().phase, "reading");
  assert.deepEqual(calls, []);
  picker.resolve(importUri);
  await new Promise(setImmediate);
  const id = calls[0][1];
  context.mock.timers.tick(119_999);
  await new Promise(setImmediate);
  assert.equal(controller.getSnapshot().phase, "reading");
  context.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().error, "importTimeout");
  assert.equal(controller.locked, false);
  assert.equal(controller.cancellable, false);
  assert.equal(controller.getSnapshot().saved, savedApk);
  assert.equal(controller.getSnapshot().useSaved, true);
  assert.deepEqual(calls.at(-1), ["cancelImport", id]);
  reading.resolve();
  await pending;
  await new Promise(setImmediate);
  assert.equal(calls.some(([kind]) => kind === "commit"), false);
  assert.equal(controller.getSnapshot().error, "importTimeout");
  await controller.start(address, "5555");
  assert.deepEqual(calls.at(-1), ["install", savedApk.token, address, 5555]);
});

test("移除本地副本后无法再选择旧包，离线时不会安装", async () => {
  const { controller, calls } = fixture({
    getSavedApk: async () => savedApk,
    fetchManifest: async () => { throw new Error("offline"); },
  });
  await controller.load();
  await controller.manageSaved("clear");
  controller.selectSaved(true);
  assert.equal(controller.getSnapshot().saved, undefined);
  assert.equal(controller.getSnapshot().useSaved, false);
  await controller.start(address, "5555");
  assert.deepEqual(calls, [["clear"]]);
});

test("损坏的本地副本不能安装，取消导入后仍能移除", async () => {
  const { controller, calls } = fixture({
    getSavedApk: async () => { throw { code: "E_UPDATE_SIGNATURE" }; },
    fetchManifest: async () => { throw new Error("offline"); },
  });
  await controller.load();
  assert.equal(controller.getSnapshot().error, "verify");
  await controller.manageSaved("pick");
  assert.equal(controller.getSnapshot().savedReadFailed, true);
  controller.selectSaved(true);
  await controller.start(address, "5555");
  assert.deepEqual(calls, []);
  await controller.manageSaved("clear");
  assert.deepEqual(calls, [["clear"]]);
  assert.equal(controller.getSnapshot().savedReadFailed, false);
});

test("写入和清理本地副本时锁定返回，结束后恢复，失败时允许重试", async () => {
  const writing = Promise.withResolvers();
  const clearing = Promise.withResolvers();
  const { controller, calls } = fixture({
    getSavedApk: async () => { throw { code: "E_TV_STORAGE" }; },
    pickApk: async () => importUri,
    commitImport: () => writing.promise,
    clearSavedApk: () => clearing.promise,
  });
  await controller.load();
  for (const action of ["pick", "clear"]) {
    const pending = controller.manageSaved(action);
    await new Promise(setImmediate);
    assert.equal(controller.getSnapshot().phase, "saving");
    assert.equal(controller.locked, true);
    assert.equal(controller.cancellable, false);
    controller.cancel();
    assert.equal(controller.getSnapshot().phase, "saving");
    if (action === "pick") writing.resolve(savedApk);
    else clearing.reject({ code: "E_TV_STORAGE" });
    await pending;
    assert.equal(controller.locked, false);
    assert.equal(controller.getSnapshot().savedReadFailed, false);
    assert.deepEqual(controller.getSnapshot().saved, savedApk);
  }
  assert.equal(calls.some(([kind]) => kind === "cancelImport"), false);
  assert.equal(controller.getSnapshot().error, "local");
});

test("电视拒绝降级时保留当前包并允许立即更换为新包", async () => {
  const { controller } = fixture({
    getSavedApk: async () => savedApk,
    install: async () => { throw { code: "E_TV_NEWER" }; },
    pickApk: async () => importUri,
    commitImport: async () => newerApk,
  });
  await controller.load();
  await controller.start(address, "5555");
  assert.equal(controller.getSnapshot().phase, "error");
  assert.equal(controller.getSnapshot().error, "newer");
  assert.equal(controller.getSnapshot().saved, savedApk);
  await controller.manageSaved("pick");
  assert.equal(controller.getSnapshot().saved.token, "newer");
  assert.equal(controller.getSnapshot().error, undefined);
});

test("离线后重新检查清单不会切回加载页，并保留已保存安装包", async () => {
  for (const hasSaved of [false, true]) {
    let online = false;
    let pending;
    const { controller } = fixture({
      getSavedApk: async () => (hasSaved ? savedApk : null),
      fetchManifest: async () => {
        if (!online) throw new Error("offline");
        if (pending) return pending.promise;
        return {
          schemaVersion: 1,
          publishedAt: "2026-12-01T00:00:00Z",
          releaseNotes: "",
          targets: { phone, tv },
        };
      },
    });
    const phases = [];
    controller.subscribe(() => phases.push(controller.getSnapshot().phase));
    await controller.load();
    phases.length = 0;
    assert.equal(
      controller.getSnapshot().phase,
      hasSaved ? "ready" : "error",
    );

    const retryOffline = controller.recheckManifest();
    assert.equal(controller.getSnapshot().checking, true);
    assert.equal(controller.getSnapshot().phase, "ready");
    await retryOffline;
    assert.equal(controller.getSnapshot().checking, false);
    assert.equal(
      controller.getSnapshot().phase,
      hasSaved ? "ready" : "error",
    );
    assert.equal(
      controller.getSnapshot().error,
      hasSaved ? undefined : "manifest",
    );

    online = true;
    pending = Promise.withResolvers();
    const retryOnline = controller.recheckManifest();
    assert.equal(controller.getSnapshot().checking, true);
    assert.equal(controller.getSnapshot().phase, "ready");
    pending.resolve({
      schemaVersion: 1,
      publishedAt: "2026-12-01T00:00:00Z",
      releaseNotes: "",
      targets: { phone, tv },
    });
    await retryOnline;
    assert.equal(controller.getSnapshot().checking, false);
    assert.equal(controller.getSnapshot().phase, "ready");
    assert.equal(controller.getSnapshot().error, undefined);
    assert.equal(controller.getSnapshot().release.sha256, tv.sha256);
    assert.deepEqual(
      controller.getSnapshot().saved,
      hasSaved ? savedApk : undefined,
    );
    assert.ok(!phases.includes("loading"));
  }
});
