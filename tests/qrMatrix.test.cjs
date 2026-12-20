const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");

const { encodeQrMatrix } = require("../src/features/tv/qrMatrix.ts");

function assertFinderPattern(matrix, tr, tc) {
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 7; col++) {
      const expected =
        row === 0 ||
        row === 6 ||
        col === 0 ||
        col === 6 ||
        (row >= 2 && row <= 4 && col >= 2 && col <= 4);
      assert.equal(
        matrix[tr + row][tc + col],
        expected,
        `finder mismatch at (${tr + row}, ${tc + col})`,
      );
    }
  }
}

test("encodeQrMatrix selects version, places finder/timing/dark modules, and is deterministic", () => {
  const url = "http://192.168.1.106:48321/?t=a7f3c9d1";
  const m1 = encodeQrMatrix(url);
  const m2 = encodeQrMatrix(url);
  assert.deepEqual(m1, m2);

  // 36 bytes fits in Version 3 (29x29) at EC level L (capacity 53 bytes)
  assert.equal(m1.length, 29);
  for (const row of m1) assert.equal(row.length, 29);

  // Three finder patterns
  assertFinderPattern(m1, 0, 0);
  assertFinderPattern(m1, 0, 29 - 7);
  assertFinderPattern(m1, 29 - 7, 0);

  // Timing patterns
  for (let pos = 8; pos < 29 - 8; pos++) {
    assert.equal(m1[6][pos], pos % 2 === 0);
    assert.equal(m1[pos][6], pos % 2 === 0);
  }

  // Dark module at (4*version + 9, 8) = (21, 8)
  assert.equal(m1[29 - 8][8], true);

  // Short payload selects Version 1 (21x21)
  assert.equal(encodeQrMatrix("http://10.0.0.1").length, 21);

  // Over-capacity throws cleanly
  assert.throws(() => encodeQrMatrix("a".repeat(80)));
});
