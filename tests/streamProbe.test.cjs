const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  CHECK_MAX_REQUESTS,
  probeStream,
} = require("../src/features/source/streamProbe.ts");

const base = "https://example.com";
const playlist = "#EXTM3U\n";
const variant = (name) => `#EXT-X-STREAM-INF:BANDWIDTH=200000\n${name}\n`;
const segment = (name) => `#EXTINF:4,\n${name}\n`;
const ts = new Uint8Array(376);
ts[0] = ts[188] = 0x47;

function probe(files) {
  const calls = [];
  const fetch = async (address) => {
    const path = new URL(address).pathname;
    calls.push(path);
    const [body, status = 200, mime = "application/octet-stream"] = files[
      path
    ] ?? [null, 404];
    return new Response(body, { status, headers: { "content-type": mime } });
  };
  return {
    calls,
    run: (path, signal = new AbortController().signal) =>
      probeStream(base + path, signal, { fetch, retryTemporary: false }),
  };
}

test("HTTP 200 login pages and empty bodies are not media", async () => {
  const server = probe({
    "/login": ["<!DOCTYPE html><html>Log in</html>", 200, "video/mp2t"],
    "/empty": [null],
    "/segment": [ts],
    "/manifest": ['<MPD mediaPresentationDuration="PT10S"/>'],
  });
  for (const address of ["/login", "/empty"])
    assert.deepEqual(await server.run(address), {
      ok: false,
      failureKind: "definite",
    });
  assert.equal((await server.run("/segment")).ok, true);
  assert.deepEqual(await server.run("/manifest"), {
    ok: false,
    failureKind: "unknown",
  });
});

test("HLS keeps trying other variants and media segments after a missing URL", async () => {
  const server = probe({
    "/master.m3u8": [playlist + variant("missing.m3u8") + variant("good.m3u8")],
    "/good.m3u8": [playlist + segment("gone.ts") + segment("live.ts")],
    "/live.ts": [ts],
  });
  assert.equal((await server.run("/master.m3u8")).ok, true);
  assert.deepEqual(server.calls, [
    "/master.m3u8",
    "/missing.m3u8",
    "/good.m3u8",
    "/gone.ts",
    "/live.ts",
  ]);
});

test("unvisited variants, transient responses and exhausted budgets stay unknown", async () => {
  const candidates = Array.from({ length: 8 }, (_unused, index) =>
    variant(`lost-${index}.m3u8`),
  ).join("");
  const server = probe({
    "/many.m3u8": [playlist + candidates],
    "/complete.m3u8": [playlist + variant("gone.m3u8")],
    "/temporary.m3u8": [
      playlist + variant("network.m3u8") + variant("gone.m3u8"),
    ],
    "/network.m3u8": [null, 503],
    "/budget.m3u8": [
      playlist +
        variant("one.m3u8") +
        variant("two.m3u8") +
        variant("three.m3u8"),
    ],
    "/one.m3u8": [
      playlist + segment("1.ts") + segment("2.ts") + segment("3.ts"),
    ],
    "/two.m3u8": [
      playlist + segment("4.ts") + segment("5.ts") + segment("6.ts"),
    ],
  });
  for (const address of ["/many.m3u8", "/temporary.m3u8", "/budget.m3u8"]) {
    const before = server.calls.length;
    assert.deepEqual(await server.run(address), {
      ok: false,
      failureKind: "unknown",
    });
    assert.ok(server.calls.length - before <= CHECK_MAX_REQUESTS);
  }
  assert.deepEqual(await server.run("/complete.m3u8"), {
    ok: false,
    failureKind: "definite",
  });
});

test("cancellation returns unknown even when a fetch ignores the signal", async () => {
  const controller = new AbortController();
  let finish;
  const pending = probeStream(base + "/live.ts", controller.signal, {
    fetch: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  controller.abort();
  assert.deepEqual(await pending, { ok: false, failureKind: "unknown" });
  finish(new Response(ts));
});
