const assert = require("node:assert/strict");
const { Buffer } = require("node:buffer");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { TextDecoder, TextEncoder } = require("node:util");
const { runInNewContext } = require("node:vm");

const page = readFileSync(
  require.resolve("../plugins/tv/TvTransferModule.kt"),
  "utf8",
);
const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];

// 直接运行电视提供的内嵌网页脚本，控制应答顺序，不需要启动局域网服务。
function openPage(browser = {}) {
  const elements = {};
  const requests = [];
  const payloads = [];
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
    fetch: (_url, { body }) => {
      payloads.push(JSON.parse(body));
      return new Promise((resolve) => requests.push(resolve));
    },
    ...browser,
  });
  const submit = () => elements.form.onsubmit({ preventDefault() {} });
  const reply = async (data) => {
    requests[0]({ status: 200, ok: true, json: async () => data });
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { elements, submit, requests, reply, payloads };
}

function openFilePage(decoder = TextDecoder) {
  const reads = [];
  class FileReader {
    readAsArrayBuffer(file) {
      this.readyState = 1;
      reads.push({ reader: this, file });
    }
    readAsText(file, encoding) {
      this.readyState = 1;
      reads.push({ reader: this, file, encoding });
    }
    complete(result) {
      this.result = result;
      this.readyState = 2;
      this.onload();
    }
    abort() {
      this.readyState = 2;
      this.onabort();
    }
  }
  const page = openPage({ FileReader, TextDecoder: decoder });
  page.elements["tab-file"].onclick();
  page.elements.file.files = [{ name: "频道.txt", size: 100 }];
  return { ...page, reads };
}

test("扫码文件优先使用 UTF-8，支持 BOM 和 GBK 中文节目单", () => {
  const url = ",https://example.org/live";
  const text = "综合" + url;
  for (const bytes of [
    Buffer.from(text),
    Buffer.from("\uFEFF" + text),
    Buffer.concat([Buffer.from([0xd7, 0xdb, 0xba, 0xcf]), Buffer.from(url)]),
  ]) {
    const { submit, reads, payloads } = openFilePage();
    submit();
    assert.equal(reads[0].encoding, undefined);
    reads[0].reader.complete(Uint8Array.from(bytes).buffer);
    assert.deepEqual(payloads, [
      { name: "", fileName: "频道.txt", content: text },
    ]);
  }
});

test("扫码文件编码无效时仍可重选，取消后迟到的读取结果不会提交", () => {
  const { elements, submit, reads, payloads } = openFilePage();
  submit();
  reads[0].reader.complete(Uint8Array.of(0x81).buffer);
  assert.match(elements.msg.textContent, /UTF-8.*GBK/);
  assert.equal(elements.btn.disabled, false);
  submit();
  elements.cancel.onclick();
  assert.match(elements.msg.textContent, /已取消读取/);
  submit();
  reads[1].reader.complete(new TextEncoder().encode("旧文件").buffer);
  assert.equal(payloads.length, 0);
  reads[2].reader.complete(new TextEncoder().encode("新文件").buffer);
  assert.equal(payloads[0].content, "新文件");
});

test("旧浏览器遇到替换字符才用 GBK 重读一次，仍有乱码不发送", () => {
  for (const result of ["综合", "\uFFFD"]) {
    const { submit, reads, payloads, elements } = openFilePage(null);
    submit();
    assert.equal(reads[0].encoding, "utf-8");
    reads[0].reader.complete("\uFFFD");
    assert.equal(reads[1].encoding, "gbk");
    assert.equal(reads[1].file, reads[0].file);
    reads[1].reader.complete(result);
    assert.equal(reads.length, 2);
    if (result === "综合") assert.equal(payloads[0].content, result);
    else {
      assert.equal(payloads.length, 0);
      assert.match(elements.msg.textContent, /UTF-8.*GBK/);
    }
  }
});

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
