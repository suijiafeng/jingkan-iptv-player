const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DatabaseSync } = require("node:sqlite");
require("./register.cjs");
const { Repository } = require("../src/data/channelRepository.ts");
const { parseM3U } = require("../src/domain/m3u.ts");
const {
  prepareSourceCheck,
  SourceCheckPreparationError,
} = require("../src/features/source/prepareSourceCheck.ts");

const oldText =
  '#EXTM3U\n#EXTINF:-1 tvg-id="Demo.cn",Demo\nhttps://example.com/old.m3u8';
const newText =
  '#EXTM3U\n#EXTINF:-1 tvg-id="Demo.cn",Demo\nnew.m3u8\n#EXTINF:-1 tvg-id="Other.cn",Other\nother.m3u8';

async function snapshot(repository) {
  const saved = JSON.parse(await repository.exportBackup());
  delete saved.createdAt;
  return saved;
}

async function fixture(context, kind = "url") {
  const database = new DatabaseSync(":memory:");
  context.after(() => database.close());
  const sql = {
    async execAsync(text) {
      database.exec(text);
    },
    async runAsync(text, params = []) {
      return database.prepare(text).run(...params);
    },
    async getFirstAsync(text, params = []) {
      return database.prepare(text).get(...params) ?? null;
    },
    async getAllAsync(text, params = []) {
      return database.prepare(text).all(...params);
    },
    async withExclusiveTransactionAsync(task) {
      database.exec("BEGIN IMMEDIATE");
      try {
        await task(sql);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  let sequence = 0;
  const repository = new Repository(sql, {
    makeId: () => String(++sequence),
    now: () => ++sequence,
  });
  await repository.initialize();
  const source = await repository.importSource({
    name: "Demo",
    kind,
    location: kind === "url" ? "https://example.com/list.m3u" : "list.m3u",
    preview: await parseM3U(oldText),
    ...(kind === "file" ? { content: oldText } : {}),
  });
  const channel = (await repository.listChannels({ sourceId: source.id }))[0];
  await repository.toggleFavorite(channel.id);
  await repository.recordRecent(channel.id);
  const abort = new AbortController();
  const phases = [];
  const committed = [];
  let targetReads = 0;
  const list = repository.listChannels.bind(repository);
  repository.listChannels = async (query) => {
    if (query.sourceId === source.id) {
      targetReads++;
      assert.equal(query.includeVariants, true);
      assert.equal(query.includeHidden, true);
    }
    return list(query);
  };
  const options = {
    signal: abort.signal,
    isAllowed: () => true,
    download: async () => ({
      text: newText,
      url: "https://cdn.example.com/path/list.m3u",
    }),
    onPhase: (phase) => phases.push(phase),
    onRefreshed: (saved) => committed.push(saved),
  };
  return {
    database,
    repository,
    source,
    channel,
    abort,
    phases,
    committed,
    options,
    list,
    reads: () => targetReads,
  };
}

test("检测前事务更新链接节目单，按重定向URL解析，提交后读取全部新线路", async (context) => {
  const item = await fixture(context);
  const { repository, source, options, channel } = item;
  options.download = async (url) => {
    assert.equal(url, source.location);
    return { text: newText, url: "https://cdn.example.com/path/list.m3u" };
  };
  const result = await prepareSourceCheck(repository, source.id, options);
  assert.equal(result.refreshed, true);
  assert.equal(result.source.revision, source.revision + 1);
  assert.ok(result.source.lastSuccessAt > source.lastSuccessAt);
  assert.deepEqual(
    result.targets.map((row) => row.streamUrl),
    [
      "https://cdn.example.com/path/new.m3u8",
      "https://cdn.example.com/path/other.m3u8",
    ],
  );
  assert.deepEqual(item.phases, ["refreshing", "saving", "checking"]);
  assert.equal(item.reads(), 1);
  assert.equal(item.committed.length, 1);
  assert.equal((await repository.listFavorites())[0].id, channel.id);
  assert.equal((await repository.listRecent())[0].id, channel.id);
});

test("下载失败或空节目单都保留旧列表，绝不读取旧地址继续检测", async (context) => {
  const item = await fixture(context);
  const before = await snapshot(item.repository);
  for (const download of [
    async () => {
      throw new Error("network failed");
    },
    async () => ({ text: "#EXTM3U", url: "https://example.com/list.m3u" }),
  ]) {
    await assert.rejects(
      prepareSourceCheck(item.repository, item.source.id, {
        ...item.options,
        download,
      }),
      (error) => {
        assert.ok(error instanceof SourceCheckPreparationError);
        assert.equal(error.refreshed, false);
        assert.equal(error.revision, item.source.revision);
        return true;
      },
    );
    assert.deepEqual(await snapshot(item.repository), before);
  }
  assert.equal(item.reads(), 0);
  assert.equal(item.committed.length, 0);
});

test("读取取消后迟到下载不提交，也不失效后来开始的新刷新令牌", async (context) => {
  const item = await fixture(context);
  let resolveDownload;
  let reportStarted;
  const started = new Promise((resolve) => {
    reportStarted = resolve;
  });
  item.options.download = () => {
    reportStarted();
    return new Promise((resolve) => {
      resolveDownload = resolve;
    });
  };
  const checking = prepareSourceCheck(
    item.repository,
    item.source.id,
    item.options,
  );
  await started;
  item.abort.abort();
  const later = await item.repository.beginRefresh(item.source.id);
  resolveDownload({ text: newText, url: "https://example.com/list.m3u" });
  assert.equal(await checking, null);
  assert.equal(
    (await item.repository.getSource(item.source.id)).revision,
    item.source.revision,
  );
  assert.equal(item.reads(), 0);
  assert.equal(item.committed.length, 0);
  await item.repository.refreshSource(
    item.source.id,
    later.revision,
    await parseM3U(oldText),
    { generation: later.generation },
  );
});

test("保存开始后取消会等待事务结束，已提交列表可回传但不会再读取检测目标", async (context) => {
  const item = await fixture(context);
  let releaseCommit;
  let reportStarted;
  const started = new Promise((resolve) => {
    reportStarted = resolve;
  });
  const refresh = item.repository.refreshSource.bind(item.repository);
  item.repository.refreshSource = async (...args) => {
    reportStarted();
    await new Promise((resolve) => {
      releaseCommit = resolve;
    });
    return refresh(...args);
  };
  const checking = prepareSourceCheck(
    item.repository,
    item.source.id,
    item.options,
  );
  await started;
  item.abort.abort();
  releaseCommit();
  assert.equal(await checking, null);
  assert.equal(
    (await item.repository.getSource(item.source.id)).revision,
    item.source.revision + 1,
  );
  assert.equal(item.committed.length, 1);
  assert.equal(item.reads(), 0);
});

test("本地文件只检测已导入快照，不下载或伪造文件更新时间", async (context) => {
  const item = await fixture(context, "file");
  item.options.download = async () => {
    assert.fail("local file must not download");
  };
  item.repository.beginRefresh = async () => {
    assert.fail("local file must not refresh");
  };
  const result = await prepareSourceCheck(
    item.repository,
    item.source.id,
    item.options,
  );
  assert.equal(result.refreshed, false);
  assert.equal(result.source.revision, item.source.revision);
  assert.equal(result.source.lastSuccessAt, item.source.lastSuccessAt);
  assert.equal(result.targets[0].streamUrl, "https://example.com/old.m3u8");
  assert.deepEqual(item.phases, ["checking"]);
  assert.equal(item.committed.length, 0);
});

test("更新被另一操作取代时拒绝过期提交，不检测旧数据且不撤销新令牌", async (context) => {
  const item = await fixture(context);
  let later;
  item.options.download = async () => {
    later = await item.repository.beginRefresh(item.source.id);
    return { text: newText, url: "https://example.com/list.m3u" };
  };
  await assert.rejects(
    prepareSourceCheck(item.repository, item.source.id, item.options),
    (error) => error.cause?.code === "stale_refresh",
  );
  assert.equal(item.reads(), 0);
  assert.equal(item.committed.length, 0);
  await item.repository.refreshSource(
    item.source.id,
    later.revision,
    await parseM3U(oldText),
    { generation: later.generation },
  );
});

test("SQLite提交失败回滚原列表，提交后读取失败则明确已更新", async (context) => {
  const item = await fixture(context);
  const before = await snapshot(item.repository);
  item.database.exec(
    "CREATE TRIGGER fail_refresh BEFORE UPDATE OF revision ON sources BEGIN SELECT RAISE(ABORT, 'write failed'); END;",
  );
  await assert.rejects(
    prepareSourceCheck(item.repository, item.source.id, item.options),
    (error) => error.refreshed === false,
  );
  assert.deepEqual(await snapshot(item.repository), before);
  assert.equal(item.reads(), 0);
  item.database.exec("DROP TRIGGER fail_refresh;");
  item.repository.listChannels = async () => {
    throw new Error("read failed after commit");
  };
  await assert.rejects(
    prepareSourceCheck(item.repository, item.source.id, item.options),
    (error) => error.refreshed === true,
  );
  assert.equal(
    (await item.repository.getSource(item.source.id)).revision,
    item.source.revision + 1,
  );
  assert.equal(item.committed.length, 1);
});

test("来源检测覆盖更新后的隐藏地址，旧显示选择保留且新增频道默认显示", async (context) => {
  const item = await fixture(context);
  await item.repository.saveSourceEdit(item.source.id, {
    name: item.source.name,
    expectedRevision: item.source.revision,
    hiddenGroupKeys: [item.channel.groupKey],
    originalGroupKeys: [item.channel.groupKey],
  });
  assert.equal((await item.list({ sourceId: item.source.id })).length, 0);
  const result = await prepareSourceCheck(
    item.repository,
    item.source.id,
    item.options,
  );
  assert.equal(result.targets.length, 2);
  assert.ok(result.targets.some((row) => row.id === item.channel.id));
  assert.deepEqual(
    (await item.list({ sourceId: item.source.id })).map((row) => row.name),
    ["Other"],
  );
  assert.deepEqual(
    await item.repository.getSourceHiddenGroupKeys(item.source.id),
    [item.channel.groupKey],
  );
});
