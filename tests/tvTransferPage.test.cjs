const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const page = readFileSync(
  require.resolve("../plugins/tv/TvTransferModule.kt"),
  "utf8",
);
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];

// 直接运行电视提供的内嵌网页脚本，控制应答顺序，不需要启动局域网服务。
function openPage() {
  const elements = {};
  const requests = [];
  const document = {
    getElementById(id) {
      return (elements[id] ??= {
        value: "",
        hidden: id === "pane-file",
        setAttribute() {},
      });
    },
  };
  runInNewContext(script, {
    document,
    window: { addEventListener() {} },
    setTimeout() {},
    clearTimeout() {},
    fetch: () => new Promise((resolve) => requests.push(resolve)),
  });
  const submit = () => elements.form.onsubmit({ preventDefault() {} });
  const reply = async (data) => {
    requests[0]({ status: 200, ok: true, json: async () => data });
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { elements, submit, requests, reply };
}

test("扫码提交只发送一次，等电视返回最终状态后才显示结果", async () => {
  for (const result of [
    "added",
    "duplicate",
    "cancelled",
    "invalid",
    "failed",
    "timeout",
  ]) {
    const { elements, submit, requests, reply } = openPage();
    elements.url.value = "https://example.org/list.m3u";
    submit();
    submit();
    assert.equal(requests.length, 1);
    assert.match(elements.btn.textContent, /等待电视/);
    const ok = result === "added" || result === "duplicate";
    await reply({ result, ok, message: result });
    assert.ok(elements.msg.textContent.startsWith(result));
    assert.equal(elements.msg.className === "ok", ok);
    assert.equal(elements.btn.hidden, true);
    assert.equal(elements.cancel.hidden, true);
    submit();
    assert.equal(requests.length, 1);
  }
});

test("停止等待后迟到的应答不会覆盖提示或再次发送", async () => {
  const { elements, submit, requests, reply } = openPage();
  elements.url.value = "https://example.org/list.m3u";
  submit();
  elements.cancel.onclick();
  await reply({ result: "added", ok: true, message: "电视已添加节目来源" });
  assert.match(elements.msg.textContent, /已停止等待/);
  assert.equal(elements.url.readOnly, true);
  submit();
  assert.equal(requests.length, 1);
});

test("缺少协议和不支持的文件在手机上提示，可保留输入继续修改", () => {
  const { elements, submit, requests } = openPage();
  elements.url.value = "example.org/list.m3u";
  submit();
  assert.match(elements.msg.textContent, /完整地址/);
  elements["tab-file"].onclick();
  elements.file.files = [{ name: "test.pdf", size: 100 }];
  submit();
  assert.match(elements.msg.textContent, /M3U/);
  elements["tab-url"].onclick();
  assert.equal(elements.url.value, "example.org/list.m3u");
  assert.equal(requests.length, 0);
});
