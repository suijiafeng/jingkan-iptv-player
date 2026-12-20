const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  normalizeRemoteUrl,
  setAllowPrivateNetworks,
} = require("../src/domain/url.ts");
const {
  createTvConfirmation,
} = require("../src/features/tv/tvConfirmation.ts");
const {
  withPrivateNetworkAccess,
} = require("../src/features/source/sourceNetworkAccess.ts");

// 节目单下载依赖 Expo 原生模块，这里只需要它的错误类型。
function loadGuard() {
  const io = require.resolve("../src/data/importIO.ts");
  const previous = require.cache[io];
  try {
    require.cache[io] = {
      loaded: true,
      exports: { ImportIOError: class extends Error {} },
    };
    return require("../src/features/tv/tvSourceNetwork.ts")
      .requestTvPrivateNetwork;
  } finally {
    if (previous) require.cache[io] = previous;
    else delete require.cache[io];
  }
}

const requestTvPrivateNetwork = loadGuard();

test("电视内网来源按返回不写入，授权写入失败后可用原地址重试", async (context) => {
  setAllowPrivateNetworks(false);
  context.after(() => setAllowPrivateNetworks(false));
  let prompt;
  let writes = 0;
  const dialog = createTvConfirmation((next) => {
    prompt = next;
  });
  const url = "http://192.168.1.2/live.m3u";
  const enable = async () => {
    if (++writes === 1) return false;
    setAllowPrivateNetworks(true);
    return true;
  };
  const submit = () =>
    withPrivateNetworkAccess(
      () => normalizeRemoteUrl(url),
      new AbortController().signal,
      (signal) => requestTvPrivateNetwork(signal, dialog.ask, enable),
    );

  const cancelled = submit();
  assert.equal(prompt.backAction, "cancel");
  dialog.back(prompt);
  assert.equal(await cancelled, undefined);
  assert.equal(prompt, null);
  assert.equal(writes, 0);

  const failed = submit();
  dialog.finish(prompt, true);
  await assert.rejects(failed, /未能开启局域网地址/);
  const retry = submit();
  dialog.finish(prompt, true);
  assert.equal(await retry, url);
  assert.equal(await submit(), url);
  assert.equal(writes, 2);
  assert.equal(prompt, null);
});

test("电视退出页面后，迟到的授权确认或写入结果不能继续原操作", async () => {
  for (const stage of ["confirm", "write"]) {
    const controller = new AbortController();
    const allowed = await requestTvPrivateNetwork(
      controller.signal,
      async () => {
        if (stage === "confirm") controller.abort();
        return true;
      },
      async () => {
        assert.equal(stage, "write");
        controller.abort();
        return true;
      },
    );
    assert.equal(allowed, false);
  }
});
