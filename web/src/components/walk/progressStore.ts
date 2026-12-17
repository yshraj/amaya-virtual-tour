// P7-D5: the walk's progress (0..1 through the recorded walk, or null when there is no journey) for the progress line.
// A tiny store, like lib/tour2/chrome.ts, so the shell does not need to know the journey's state.
import { useSyncExternalStore } from "react";

let value: number | null = null;
const subs = new Set<() => void>();

export function setWalkProgress(next: number | null) {
  if (next === value) return;
  value = next;
  subs.forEach((f) => f());
}

export function useWalkProgress(): number | null {
  return useSyncExternalStore(
    (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
    () => value,
    () => null,
  );
}

// P8-J3: whether the guided journey owns the stage (the shell then hides the tour's own room caption, which repeats the rail's title)
let journeyOn = false;
const journeySubs = new Set<() => void>();
export function setJourneyActive(next: boolean) {
  if (next === journeyOn) return;
  journeyOn = next;
  journeySubs.forEach((f) => f());
}
export function useJourneyActive(): boolean {
  return useSyncExternalStore(
    (cb) => { journeySubs.add(cb); return () => { journeySubs.delete(cb); }; },
    () => journeyOn,
    () => false,
  );
}
