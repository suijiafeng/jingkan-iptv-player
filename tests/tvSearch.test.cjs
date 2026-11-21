const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { searchTvChannels } = require("../src/features/tv/tvSearch.ts");

test("search normalizes fullwidth, case and separators while preserving meaningful symbols", () => {
  const sports = { id: "sports", name: "ＣＣＴＶ－５" };
  const sportsPlus = { id: "sports-plus", name: "CCTV 5+" };
  const chinese = { id: "chinese", name: "中央·新闻／高清" };
  const literal = { id: "literal", name: "台[1]+" };
  const channels = [sportsPlus, sports, chinese, literal];

  assert.deepEqual(searchTvChannels(channels, " cCtV_5 "), [
    sports,
    sportsPlus,
  ]);
  assert.deepEqual(searchTvChannels(channels, "中央 新闻 高清"), [chinese]);
  assert.deepEqual(searchTvChannels(channels, "cctv5+"), [sportsPlus]);
  assert.deepEqual(searchTvChannels(channels, "[1]+"), [literal]);
});

test("search ranks exact before prefix before containing and keeps first matching logical representative", () => {
  const containsFirst = { id: "contains-first", name: "高清新闻" };
  const prefixFirst = { id: "prefix-first", name: "新闻综合" };
  const firstRoute = { id: "route-one", groupKey: "same", name: "地方新闻" };
  const laterRoute = { id: "route-two", groupKey: "same", name: "新闻" };
  const exact = { id: "exact", name: "新闻" };
  const prefixSecond = { id: "prefix-second", name: "新闻纪实" };
  const unmatchedRoute = {
    id: "route-three",
    groupKey: "later-match",
    name: "体育",
  };
  const matchedRoute = {
    id: "route-four",
    groupKey: "later-match",
    name: "国际新闻",
  };
  const channels = Object.freeze([
    containsFirst,
    prefixFirst,
    firstRoute,
    laterRoute,
    exact,
    prefixSecond,
    unmatchedRoute,
    matchedRoute,
  ]);

  assert.deepEqual(searchTvChannels(channels, "新闻"), [
    exact,
    prefixFirst,
    prefixSecond,
    containsFirst,
    firstRoute,
    matchedRoute,
  ]);
  assert.equal(channels[3], laterRoute);
});

test("empty queries and metadata-only matches return no channels", () => {
  const channels = [
    { id: "sports", name: "体育", groupName: "新闻", sourceName: "新闻源" },
  ];

  for (const query of ["", " \t\n", "－ _ / ·", "新闻"]) {
    assert.deepEqual(searchTvChannels(channels, query), []);
  }
});
