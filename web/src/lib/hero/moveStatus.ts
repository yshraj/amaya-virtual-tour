"use client";

import { useSyncExternalStore } from "react";
import { DEBUG_TRANSITIONS } from "@/lib/debug/transitions";

/**
 * What the camera is doing, for the status line (WP-T3 owns the phases; WP-U1 renders them). Shape agreed in HANDOVERS.md.
 * `since` is performance.now() of the last phase change.
 */
export type MoveStatus = {
  phase: "idle" | "preparing" | "loading_cue" | "moving" | "arriving" | "fallback";
  destinationLabel: string | null;
  since: number;
};

const IDLE: MoveStatus = { phase: "idle", destinationLabel: null, since: 0 };
let current: MoveStatus = IDLE;
const listeners = new Set<() => void>();

/** Merges a change into the status and tells the subscribers (a no-op when nothing changes). */
export function setMoveStatus(next: Partial<MoveStatus>): void {
  const merged: MoveStatus = { ...current, ...next };
  if (merged.phase === current.phase && merged.destinationLabel === current.destinationLabel && (next.since === undefined || next.since === current.since)) return;
  if (next.since === undefined && merged.phase !== current.phase) merged.since = typeof performance === "undefined" ? 0 : performance.now();
  current = merged;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The current status (SSR and first render: idle). */
export function useMoveStatus(): MoveStatus {
  return useSyncExternalStore(subscribe, () => current, () => IDLE);
}

/**
 * Skip (spec 12): while a loading cue is showing, the move can be finished at once with a dissolve, logged as a user skip. The Skip
 * control is offered when `phase === "loading_cue"` and `Date.now()`-based age of `since` is at least SKIP_AFTER_MS (about 2 s after the
 * press). WP-U1 renders the button and calls requestSkip(); the engine registers the handler while a clip is awaited.
 */
export const SKIP_AFTER_MS = 1700;
let skipFn: (() => void) | null = null;
/** The engine sets the handler while it awaits a clip (null when nothing can be skipped). */
export function setSkipHandler(f: (() => void) | null): void { skipFn = f; }
/** Finishes the awaited move with a dissolve. Returns false when nothing can be skipped. */
export function requestSkip(): boolean {
  if (!skipFn) return false;
  skipFn();
  return true;
}

// Debug only (the same ?debug=transitions flag as the trace): lets the E2E rows read the status and call the skip.
if (typeof window !== "undefined" && DEBUG_TRANSITIONS) {
  (window as unknown as { __moveStatus?: unknown }).__moveStatus = { get: () => current, skip: requestSkip };
}
