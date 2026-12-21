const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { parseM3U } = require("../src/domain/m3u.ts");
const { channelArtworkUrl } = require("../src/domain/channelArtwork.ts");
const {
  withPrivateNetworkAccess,
} = require("../src/features/source/sourceNetworkAccess.ts");

const {
  isPrivateNetworkAllowed,
  isPrivateNetworkUrl,
  normalizeRemoteUrl,
  setAllowPrivateNetworks,
  subscribePrivateNetwork,
  UrlValidationError,
} = require("../src/domain/url.ts");
const {
  defaultTvPreferences,
  readTvPreferences,
} = require("../src/features/tv/tvPreferences.ts");
const { canPlayRoute, permittedRoutes } = require("../src/features/player/playbackAccess.ts");

test("收紧权限后优先线路和自动换线都不能选择已保存的内网地址", () => {
  const local = { streamUrl: "http://10.0.2.2/live", lastPlayableAt: Date.now() };
  const publicRoute = { streamUrl: "https://example.com/live" };
  const routes = [local, publicRoute];
  try {
    setAllowPrivateNetworks(true);
    assert.deepEqual(permittedRoutes(routes), routes);
    setAllowPrivateNetworks(false);
    assert.deepEqual(permittedRoutes(routes), [publicRoute]);
    assert.deepEqual(permittedRoutes([local]), []);
    assert.equal(canPlayRoute(local), false);
    assert.equal(canPlayRoute(publicRoute), true);
    assert.equal(canPlayRoute({ streamUrl: "http://[fd00::2]/stream" }), false);
    assert.equal(canPlayRoute({ streamUrl: "http://tv.lan/test" }), false);
  } finally {
    setAllowPrivateNetworks(false);
  }
});

test("内网台标随授权和撤销更新，重复设置或取消订阅后不再通知", (context) => {
  setAllowPrivateNetworks(false);
  const local = "https://nas.lan/logo.png";
  const remote = "https://example.org/logo.png";
  const changes = [];
  const unsubscribe = subscribePrivateNetwork(() => {
    changes.push([channelArtworkUrl(local), channelArtworkUrl(remote)]);
  });
  context.after(() => {
    unsubscribe();
    setAllowPrivateNetworks(false);
  });
  assert.equal(channelArtworkUrl(local), null);
  setAllowPrivateNetworks(true);
  setAllowPrivateNetworks(true);
  setAllowPrivateNetworks(false);
  unsubscribe();
  setAllowPrivateNetworks(true);
  assert.deepEqual(changes, [
    [local, remote],
    [null, remote],
  ]);
});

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

test("手机允许局域网后继续原地址校验或解析原来的节目单", async (context) => {
  context.after(() => setAllowPrivateNetworks(false));
  const url = "http://192.168.1.2/list.m3u";
  const { signal } = new AbortController();
  for (const read of [
    () => normalizeRemoteUrl(url),
    async () =>
      (await parseM3U(`#EXTM3U\n#EXTINF:-1,家庭\n${url}`)).channels[0]
        .streamUrl,
  ]) {
    setAllowPrivateNetworks(false);
    let requests = 0;
    const result = await withPrivateNetworkAccess(read, signal, async () => {
      requests++;
      setAllowPrivateNetworks(true);
      return true;
    });
    assert.equal(result, url);
    assert.equal(requests, 1);
  }
});

test("拒绝、保存失败或取消授权后不再读取，重复拦截也不循环询问", async () => {
  setAllowPrivateNetworks(false);
  for (const action of ["deny", "abort", "stillBlocked"]) {
    const controller = new AbortController();
    let reads = 0;
    let requests = 0;
    const result = withPrivateNetworkAccess(
      () => {
        reads++;
        return normalizeRemoteUrl("http://nas.lan/live");
      },
      controller.signal,
      async () => {
        requests++;
        if (action === "abort") controller.abort();
        return action !== "deny";
      },
    );
    if (action === "stillBlocked")
      await assert.rejects(result, { privateNetworkBlocked: true });
    else assert.equal(await result, undefined);
    assert.equal(requests, 1);
    assert.equal(reads, action === "stillBlocked" ? 2 : 1);
  }
});

test("公网地址、受限端口和带密码的链接均不会请求局域网权限", async () => {
  setAllowPrivateNetworks(false);
  const validate = (url) =>
    withPrivateNetworkAccess(
      () => normalizeRemoteUrl(url),
      new AbortController().signal,
      async () => assert.fail("不应询问局域网许可"),
    );
  assert.equal(
    await validate("https://example.org/live"),
    "https://example.org/live",
  );
  for (const url of ["http://nas.lan:22/live", "http://user:pass@nas.lan/live"])
    await assert.rejects(validate(url), { privateNetworkBlocked: false });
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
