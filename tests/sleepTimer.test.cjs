const assert = require("node:assert/strict");
const { test, afterEach } = require("node:test");
require("./register.cjs");
const core = require("../src/i18n/core.ts");
const {
  validSleepMinutes,
  sleepTimerPhase,
  MAX_SLEEP_MINUTES,
} = require("../src/features/player/sleepTimer.ts");

afterEach(() => {
  core.setLanguagePreference("system");
});

test("custom sleep durations only accept whole minutes from 1 to 480", () => {
  for (const value of [1, 17, 90, MAX_SLEEP_MINUTES])
    assert.equal(validSleepMinutes(value), true);
  for (const value of [0, -2, 1.5, Infinity, NaN, 481, "30"])
    assert.equal(validSleepMinutes(value), false);
});

test("the last minute warns and waking past the deadline expires immediately", () => {
  const deadline = 1_000_000;
  assert.equal(sleepTimerPhase(deadline, deadline - 60_001), "running");
  assert.equal(sleepTimerPhase(deadline, deadline - 60_000), "warning");
  assert.equal(sleepTimerPhase(deadline, deadline - 1), "warning");
  assert.equal(sleepTimerPhase(deadline, deadline), "expired");
  assert.equal(sleepTimerPhase(deadline, deadline + 120_000), "expired");
});

test("sleep timer singular forms in Spanish and French match count=1", () => {
  core.setLanguagePreference("es");
  assert.equal(
    core.t("sleep.activeUntil", { count: 1, time: "22:30" }),
    "Queda 1 min · Se detendrá a las 22:30",
  );
  assert.equal(
    core.t("sleep.activeUntil", { count: 2, time: "22:30" }),
    "Quedan 2 min · Se detendrá a las 22:30",
  );
  core.setLanguagePreference("fr");
  assert.equal(
    core.t("sleep.activeUntil", { count: 1, time: "22:30" }),
    "1 min restante · Arrêt à 22:30",
  );
  assert.equal(
    core.t("sleep.activeUntil", { count: 2, time: "22:30" }),
    "2 min restantes · Arrêt à 22:30",
  );
});
