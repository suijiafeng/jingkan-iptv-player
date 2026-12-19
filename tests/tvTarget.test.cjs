const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const {
  effectiveTvPort,
  TvTarget,
} = require("../src/features/update/tvTarget.ts");

const first = { ip: "192.168.1.106", name: "A32" };
const second = { ip: "192.168.1.112", name: "Bedroom" };
const devices = [first, second];

function fixture() {
  const requests = [];
  let stops = 0;
  const target = new TvTarget({
    discover() {
      const task = Promise.withResolvers();
      requests.push(task);
      return task.promise;
    },
    stop() {
      stops++;
    },
  });
  return { target, requests, stops: () => stops };
}

test("首次查找选中第一台有效电视，重搜清空旧列表并保留改选的电视和端口", async () => {
  const { target, requests } = fixture();
  assert.equal(target.getSnapshot().port, "5555");
  target.editPort("6000");
  const initial = target.search();
  requests[0].resolve([{ ip: "0.0.0.0" }, ...devices]);
  await initial;
  assert.equal(target.getSnapshot().host, first.ip);
  assert.equal(target.getSnapshot().expanded, true);
  target.editHost(second.ip);
  const refresh = target.search();
  await target.search();
  target.toggle();
  assert.equal(requests.length, 2);
  assert.equal(target.getSnapshot().expanded, false);
  assert.deepEqual(target.getSnapshot().devices, []);
  requests[1].resolve([first]);
  await refresh;
  assert.equal(target.getSnapshot().host, second.ip);
  assert.equal(target.getSnapshot().port, "6000");
});

test("编辑、离开页面和后续请求均不会被早先的搜索结果覆盖", async () => {
  const { target, requests, stops } = fixture();
  const early = target.search();
  target.editHost(" 10.0.0.8:65535 ");
  const pending = target.search();
  target.dismiss();
  const latest = target.search();
  requests[2].resolve([second]);
  requests[1].reject(new Error("cancelled"));
  requests[0].resolve(devices);
  await Promise.all([early, pending, latest]);
  assert.equal(stops(), 2);
  assert.deepEqual(target.getSnapshot(), {
    host: "10.0.0.8",
    port: "65535",
    status: "idle",
    devices: [second],
    expanded: true,
  });
  const next = target.search();
  target.editPort("5556");
  requests[3].resolve(devices);
  await next;
  assert.equal(target.getSnapshot().port, "5556");
  assert.equal(target.getSnapshot().expanded, false);
});

test("端口失焦补回默认值不会取消刚开始的搜索或关闭设备列表", async () => {
  const { target, requests, stops } = fixture();
  target.editPort("");
  const search = target.search();
  target.restoreDefaultPort();
  assert.equal(target.getSnapshot().status, "searching");
  requests[0].resolve(devices);
  await search;
  assert.equal(stops(), 0);
  assert.equal(target.getSnapshot().host, first.ip);
  assert.equal(target.getSnapshot().port, "5555");
  assert.equal(target.getSnapshot().expanded, true);
});

test("安装确认期间补回默认端口不改变目标，手填的其他端口仍然有效", () => {
  const { target } = fixture();
  target.editPort("");
  const confirmed = effectiveTvPort(target.getSnapshot().port);
  assert.equal(confirmed, "5555");
  target.restoreDefaultPort();
  assert.equal(effectiveTvPort(target.getSnapshot().port), confirmed);
  target.editPort("6000");
  target.restoreDefaultPort();
  assert.equal(effectiveTvPort(target.getSnapshot().port), "6000");
  assert.notEqual(effectiveTvPort(target.getSnapshot().port), confirmed);
});

test("未发现设备或搜索失败仍能手填地址并重新搜索", async () => {
  const { target, requests } = fixture();
  const failed = target.search();
  requests[0].reject(new Error("no network"));
  await failed;
  assert.equal(target.getSnapshot().status, "failed");
  target.editHost("192.168.1.55");
  const empty = target.search();
  requests[1].resolve([]);
  await empty;
  assert.equal(target.getSnapshot().status, "empty");
  assert.equal(target.getSnapshot().host, "192.168.1.55");
  const success = target.search();
  requests[2].resolve(devices);
  await success;
  assert.equal(target.getSnapshot().host, "192.168.1.55");
  target.toggle();
  assert.equal(target.getSnapshot().expanded, false);
});

test("逐字输入冒号后切换到端口，整串粘贴则一次填好两个值", () => {
  const { target } = fixture();
  let field = "host";
  for (const digit of "192.168.1.1:23") {
    if (field === "host") {
      field = target.editHost(target.getSnapshot().host + digit);
      if (field === "port") target.editPort("");
    } else {
      target.editPort(target.getSnapshot().port + digit);
    }
  }
  assert.equal(target.getSnapshot().host, "192.168.1.1");
  assert.equal(target.getSnapshot().port, "23");
  assert.equal(target.editHost("192.168.1.12:5556"), "host");
  assert.equal(target.getSnapshot().host, "192.168.1.12");
  assert.equal(target.getSnapshot().port, "5556");
});

test("中文输入法的句号、全角标点和数字可以填写同一地址", () => {
  const { target } = fixture();
  assert.equal(target.editHost("10。0。2。2："), "port");
  target.editPort("５５６３");
  assert.equal(target.getSnapshot().host, "10.0.2.2");
  assert.equal(target.getSnapshot().port, "5563");
  target.editHost("１９２．１６８。１。１２：６０００");
  assert.equal(target.getSnapshot().host, "192.168.1.12");
  assert.equal(target.getSnapshot().port, "6000");
});
