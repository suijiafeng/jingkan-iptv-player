import { useSyncExternalStore } from "react";
import { hasDiagnostics } from "./diagnostics";

const listeners = new Set<() => void>();
let unlocked = false;
let presses = 0;
let lastPress = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => unlocked;

export function useDiagnosticAccess() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function resetDiagnosticVersionPresses() {
  presses = 0;
  lastPress = 0;
}

export function hideDiagnostics() {
  resetDiagnosticVersionPresses();
  if (!unlocked) return;
  unlocked = false;
  listeners.forEach((listener) => listener());
}

export function pressDiagnosticVersion() {
  if (!hasDiagnostics || unlocked) return;
  const now = performance.now();
  if (now - lastPress > 2_000) presses = 0;
  lastPress = now;
  if (++presses === 7) {
    unlocked = true;
    listeners.forEach((listener) => listener());
  }
}
