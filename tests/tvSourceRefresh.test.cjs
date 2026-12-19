const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const {
  draftWithPreview,
} = require("../src/features/source/sourceSelectionDraft.ts");
const {
  sourceDraftChannels,
} = require("../src/features/source/sourceChannelSelection.ts");
const { buildTvGroupKeys } = require("../src/features/tv/tvChannelNames.ts");
const { tvSourceChoices } = require("../src/features/tv/tvSourceChoices.ts");
const {
  confirmTvRefresh,
  tvRefreshChanges,
} = require("../src/features/tv/tvSourceRefresh.ts");

const source = { id: "tv" };
function route(id, name = id) {
  return {
    sourceId: source.id,
    tvgId: id,
    groupKey: id,
    identityKey: id,
    streamUrl: `https://example.com/${id}`,
    name,
    groupName: "",
  };
}

function refresh(kept, hidden = ["B"]) {
  const channels = sourceDraftChannels(source.id, [route("A"), route("B")]);
  const originalHidden = new Set(hidden);
  return draftWithPreview(
    source,
    {
      channels,
      originalChannels: channels,
      hidden: originalHidden,
      originalHidden,
    },
    { playlist: { channels: kept.map((id) => route(id)) } },
  );
}

test("TV refresh asks before the last selected channel disappears and honors cancellation", async () => {
  const draft = refresh(["B"]);
  const { signal } = new AbortController();
  for (const accepted of [false, true]) {
    let asked = 0;
    const result = await confirmTvRefresh(draft, signal, async (...args) => {
      asked++;
      assert.equal(args.at(-1), signal);
      return accepted;
    });
    assert.equal(asked, 1);
    assert.equal(result, accepted);
  }
  assert.deepEqual([...draft.originalHidden], ["B"]);
});

test("TV refresh does not prompt when already hidden or a channel stays visible", async () => {
  const { signal } = new AbortController();
  for (const draft of [
    refresh(["B"], ["A", "B"]),
    refresh(["A", "B"]),
    refresh(["B", "new"]),
  ]) {
    assert.equal(await confirmTvRefresh(draft, signal, assert.fail), true);
  }
});

test("a late TV approval after leaving or stopping the refresh cannot authorize a write", async () => {
  const controller = new AbortController();
  const approval = Promise.withResolvers();
  const draft = refresh(["B"]);
  const result = confirmTvRefresh(
    draft,
    controller.signal,
    () => approval.promise,
  );
  controller.abort();
  approval.resolve(true);
  assert.equal(await result, false);
  assert.equal(
    await confirmTvRefresh(draft, controller.signal, assert.fail),
    false,
  );
});

function choices(...rows) {
  const keys = buildTvGroupKeys(
    new Map(rows.map((row) => [row.groupKey, [row]])),
  );
  return tvSourceChoices(
    source.id,
    sourceDraftChannels(source.id, rows),
    rows.map((row) => ({
      ...row,
      rawGroupKey: row.groupKey,
      groupKey: keys.get(row.groupKey) ?? row.groupKey,
    })),
  );
}

test("TV refresh counts CCTV aliases once even if every raw route changes", () => {
  const original = route("CCTV1.cn", "CCTV-1 综合");
  const alias = route("CCTV1", "CCTV-1");
  const before = choices(original);
  for (const after of [choices(original, alias), choices(alias)]) {
    assert.equal(after.length, 1);
    assert.deepEqual(tvRefreshChanges(before, after), { added: 0, removed: 0 });
  }
  assert.deepEqual(
    tvRefreshChanges(
      choices(original, alias, route("X")),
      choices(alias, route("Y")),
    ),
    {
      added: 1,
      removed: 1,
    },
  );
});

test("joining or leaving a same-name group keeps the surviving channel", () => {
  const first = route("A", "城市新闻");
  const second = route("B", "城市新闻");
  const single = choices(first);
  const merged = choices(first, second);
  assert.equal(merged.length, 1);
  assert.notEqual(single[0].groupKey, merged[0].groupKey);
  assert.deepEqual(tvRefreshChanges(single, merged), { added: 0, removed: 0 });
  assert.deepEqual(tvRefreshChanges(merged, single), { added: 0, removed: 0 });
  const split = choices(first, route("B", "体育"));
  assert.deepEqual(tvRefreshChanges(merged, split), { added: 1, removed: 0 });
  assert.deepEqual(tvRefreshChanges(split, merged), { added: 0, removed: 1 });
});
