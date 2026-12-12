import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Repository } from "../../data/repository";
import {
  sleepTimerPhase,
  SLEEP_WARNING_MS,
  validSleepMinutes,
} from "./sleepTimer";

const MINUTE = 60_000;
const SLEEP_DURATION_SETTING = "lastSleepTimerMinutes";
export type SleepTimerEvent =
  "saveFailed" | "started" | "extended" | "cancelled";

export function useSleepTimer(
  active: boolean,
  onExpire: () => void,
  onEvent: (event: SleepTimerEvent) => void,
  repo: Pick<Repository, "getSetting" | "setSetting"> | null,
) {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [warning, setWarning] = useState(false);
  const [lastMinutes, setLastMinutes] = useState(30);
  const current = useRef<number | null>(null);
  const edits = useRef(0);
  useEffect(() => {
    if (!repo) return;
    let mounted = true;
    const revision = edits.current;
    void repo
      .getSetting(SLEEP_DURATION_SETTING, 30)
      .then((value) => {
        if (mounted && revision === edits.current && validSleepMinutes(value))
          setLastMinutes(value);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [repo]);
  const expire = useEffectEvent(onExpire);

  const applyDeadline = (value: number | null) => {
    current.current = value;
    setDeadline(value);
    setWarning(false);
  };

  useEffect(() => {
    if (!active) {
      current.current = null;
      const reset = setTimeout(() => {
        if (current.current === null) {
          setDeadline(null);
          setWarning(false);
        }
      }, 0);
      return () => clearTimeout(reset);
    }
    if (deadline === null) return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timeout);
      if (current.current !== deadline) return;
      const now = Date.now();
      const phase = sleepTimerPhase(deadline, now);
      if (phase === "expired") {
        current.current = null;
        setDeadline(null);
        setWarning(false);
        expire();
        return;
      }
      setWarning(phase === "warning");
      timeout = setTimeout(
        check,
        deadline - now - (phase === "running" ? SLEEP_WARNING_MS : 0),
      );
    };
    const subscription = AppState.addEventListener("change", check);
    timeout = setTimeout(check, 0);
    return () => {
      clearTimeout(timeout);
      subscription.remove();
    };
  }, [active, deadline]);

  function saveDuration(minutes: number) {
    if (!validSleepMinutes(minutes)) return;
    edits.current++;
    setLastMinutes(minutes);
    void repo
      ?.setSetting(SLEEP_DURATION_SETTING, minutes)
      .catch(() => onEvent("saveFailed"));
  }

  return {
    active,
    saveDuration,
    lastMinutes,
    deadline: active ? deadline : null,
    warning: active && warning,
    start(minutes: number) {
      if (!active || !validSleepMinutes(minutes)) return;
      saveDuration(minutes);
      applyDeadline(Date.now() + minutes * MINUTE);
      onEvent("started");
    },
    cancel() {
      if (current.current === null) return;
      applyDeadline(null);
      onEvent("cancelled");
    },
    extend() {
      const value = current.current;
      const now = Date.now();
      if (value !== null && value > now) {
        applyDeadline(value + 30 * MINUTE);
        onEvent("extended");
      }
    },
  };
}

export type SleepTimer = ReturnType<typeof useSleepTimer>;
