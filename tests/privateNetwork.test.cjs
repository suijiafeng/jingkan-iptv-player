const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { parseM3U } = require("../src/domain/m3u.ts");

const {
  isPrivateNetworkAllowed,
  isPrivateNetworkUrl,
  normalizeRemoteUrl,
  setAllowPrivateNetworks,
  UrlValidationError,
} = require("../src/domain/url.ts");
const {
  defaultTvPreferences,
  readTvPreferences,
} = require("../src/features/tv/tvPreferences.ts");

test("default policy blocks LAN and private addresses", () => {
  setAllowPrivateNetworks(false);
  assert.equal(isPrivateNetworkAllowed(), false);
  for (const url of [
    "http://192.168.1.1:4022/udp/239.0.0.1:1234",
    "http://10.0.0.8/list.m3u",
    "http://172.16.5.2/live.m3u8",
    "http://127.0.0.1:8080/live.m3u8",
    "http://localhost:8080/list.m3u",
    "http://router.local/iptv.m3u",
    "http://nas.lan/live.m3u",
    "http://openwrt/iptv.m3u",
    "http://[::1]:8080/live.m3u8",
    "http://[fd00::1]/live.m3u8",
    "http://[fe80::1]/live.m3u8",
  ]) {
    assert.equal(isPrivateNetworkUrl(url), true, `expected private: ${url}`);
    assert.throws(
      () => normalizeRemoteUrl(url),
      (err) => err instanceof UrlValidationError && err.code === "unsafe_url",
      `expected blocked by default: ${url}`,
    );
  }
});

test("explicit option and module policy allow LAN addresses while keeping baseline blocks", () => {
  try {
    assert.equal(
      normalizeRemoteUrl("http://192.168.1.1:4022/udp/239.0.0.1:1234", undefined, {
        allowPrivateNetwork: true,
      }),
      "http://192.168.1.1:4022/udp/239.0.0.1:1234",
    );
    setAllowPrivateNetworks(true);
    assert.equal(isPrivateNetworkAllowed(), true);
    for (const url of [
      "http://192.168.1.1:4022/udp/239.0.0.1:1234",
      "http://10.0.0.8/list.m3u",
      "http://172.16.5.2/live.m3u8",
      "http://127.0.0.1:8080/live.m3u8",
      "http://localhost:8080/list.m3u",
      "http://router.local/iptv.m3u",
      "http://nas.lan/live.m3u",
      "http://openwrt/iptv.m3u",
      "http://[::1]:8080/live.m3u8",
      "http://[fd00::1]/live.m3u8",
      "http://[fe80::1]/live.m3u8",
    ]) {
      assert.doesNotThrow(() => normalizeRemoteUrl(url), `expected allowed: ${url}`);
    }

    // Baseline security restrictions remain enforced.
    for (const blocked of [
      "http://0.0.0.0/list.m3u",
      "http://239.1.1.1/list.m3u",
      "http://user:pass@192.168.1.1/list.m3u",
      "http://192.168.1.1:22/list.m3u",
      "http://192.168.1.1:445/list.m3u",
      "http://192.168.1.1:3306/list.m3u",
      "http://demo.test/list.m3u",
    ]) {
      assert.throws(
        () => normalizeRemoteUrl(blocked),
        (err) => err instanceof UrlValidationError && err.code === "unsafe_url",
        `expected still blocked: ${blocked}`,
      );
    }
    assert.throws(
      () => normalizeRemoteUrl("ftp://192.168.1.1/list.m3u"),
      (err) =>
        err instanceof UrlValidationError && err.code === "unsupported_protocol",
    );
  } finally {
    setAllowPrivateNetworks(false);
  }
});

test("只为授权后能使用的内网来源或频道提示开启局域网", async () => {
  setAllowPrivateNetworks(false);
  for (const [url, privateNetworkBlocked] of [
    ["http://192.168.1.2/live", true],
    ["http://nas.lan/live", true],
    ["http://[fd00::1]/live", true],
    ["http://192.168.1.2:22/live", false],
    ["http://name:pass@nas.lan/live", false],
    ["http://239.1.1.1/live", false],
  ]) {
    assert.throws(() => normalizeRemoteUrl(url), {
      code: "unsafe_url",
      privateNetworkBlocked,
    });
    await assert.rejects(parseM3U(`#EXTM3U\n#EXTINF:-1,频道\n${url}`), {
      code: "no_channels",
      privateNetworkBlocked,
    });
  }
  assert.equal(isPrivateNetworkAllowed(), false);
});

test("TV preferences default allowPrivateNetwork to false and preserve true", async () => {
  assert.equal(defaultTvPreferences.allowPrivateNetwork, false);
  const loadedDefault = await readTvPreferences({
    getSetting: async () => ({}),
  });
  assert.equal(loadedDefault.allowPrivateNetwork, false);
  const loadedEnabled = await readTvPreferences({
    getSetting: async () => ({ allowPrivateNetwork: true }),
  });
  assert.equal(loadedEnabled.allowPrivateNetwork, true);
});
