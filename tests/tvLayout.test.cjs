require("./register.cjs");
const assert = require("node:assert/strict");
const test = require("node:test");
const {
  getTvLayout,
  getTvPanelFrame,
} = require("../src/features/tv/tvLayout.ts");

test("TV controls remain inside the safe frame at compact and wide sizes", () => {
  for (const [width, height] of [
    [640, 360],
    [854, 480],
    [960, 540],
    [1280, 720],
    [1920, 1080],
  ]) {
    const layout = getTvLayout(width, height);
    for (const playing of [false, true]) {
      for (const settings of [false, true]) {
        const panel = getTvPanelFrame(layout, playing, settings);
        const left = width - panel.right - panel.width;
        assert.ok(left >= layout.x);
        assert.ok(panel.right >= layout.x);
        assert.equal(panel.top, panel.bottom);
        assert.ok(panel.top + panel.bottom < height);
        if (!playing) assert.equal(panel.right, left);
        else assert.equal(panel.right, layout.x);
      }
    }
  }
  assert.equal(getTvLayout(854, 480).compact, true);
  assert.equal(getTvLayout(960, 540).compact, false);
});

test("TV frame is finite before the first layout and panels never stretch past 1040 when idle", () => {
  assert.deepEqual(getTvPanelFrame(getTvLayout(0, 0), false, false), {
    width: 0,
    right: 0,
    top: 0,
    bottom: 0,
  });
  assert.equal(
    getTvPanelFrame(getTvLayout(1920, 1080), false, true).width,
    1040,
  );
});
