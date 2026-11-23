const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./register.cjs");
const { t } = require("../src/i18n/core.ts");

function loadControls() {
  const nativeStubs = [
    [require.resolve("../src/components/Toast.tsx"), { showToast() {} }],
    [
      require.resolve("../src/features/common/confirm.ts"),
      { confirm: async () => true },
    ],
  ];
  const previous = new Map(nativeStubs.map(([id]) => [id, require.cache[id]]));
  try {
    for (const [id, exports] of nativeStubs)
      require.cache[id] = { id, filename: id, loaded: true, exports };
    return require("../src/features/home/useDataControls.ts").useDataControls;
  } finally {
    for (const [id, cached] of previous) {
      if (cached) require.cache[id] = cached;
      else delete require.cache[id];
    }
  }
}

test("failed restore and clear operations roll back temporary network suspension", async () => {
  const useDataControls = loadControls();
  let allowed = true;
  let pending = false;
  let resets = 0;
  let message;
  const noop = () => {};
  const fail = async () => {
    throw new Error("database write rejected");
  };
  const controls = useDataControls({
    repo: { restoreBackup: fail, clearAll: fail },
    setError: (error) => {
      message = error;
    },
    settings: {
      withdrawRemote() {
        const before = [allowed, pending];
        allowed = false;
        pending = true;
        return () => {
          [allowed, pending] = before;
        };
      },
      resetToDefaults() {
        resets++;
      },
    },
    playback: { stopPlayback: noop },
    importer: { cancelTask: noop, closeForm: async () => {} },
    sourceTasks: { stopLanguageLookup: noop },
    cancelAutoCheck: noop,
    region: { cancel: noop },
  });
  await assert.rejects(controls.restoreBackup("{}"), /database write rejected/);
  assert.deepEqual([allowed, pending, resets], [true, false, 0]);
  await controls.clearAll();
  assert.deepEqual([allowed, pending, resets], [true, false, 0]);
  assert.equal(message, t("清空未完成，请重试"));
});
