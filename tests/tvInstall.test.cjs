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

function fixture({ targets = { phone, tv }, verify, install } = {}) {
  const calls = [];
  const controller = new TvInstallController({
    fetchManifest: async () => ({
      schemaVersion: 1,
      publishedAt: "2026-12-01T00:00:00Z",
      releaseNotes: "",
      targets,
    }),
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
