/*
 * WP-U3: what the walkthrough puts in the context bar (the room crumb, the duplex level switch and the exit). The walkthrough publishes
 * it; the ContextBar reads it. A tiny store, so Experience.tsx does not need to know the walkthrough's state (the level slot, U1-C3).
 */
import { useSyncExternalStore } from "react";

export interface WalkLevel { label: string; pressed: boolean; index: number }
export interface WalkChrome {
  /** the room being shown (the last crumb), or null while the walkthrough loads */
  room: string | null;
  /** the level switch (duplex only, when a node is shown) */
  levels: WalkLevel[] | null;
  exitLabel: string;
  /** a small tag after the crumbs, e.g. "prototype" (Sprint 1: the prototype label lives in the breadcrumb) */
  tag?: string;
  onLevel: (index: number) => void;
  /** the "Walkthrough" crumb: back to the entry room */
  onStart: () => void;
  onExit: () => void;
}

let current: WalkChrome | null = null;
const subs = new Set<() => void>();

export function setWalkChrome(next: WalkChrome | null) {
  current = next;
  subs.forEach((f) => f());
}

export function useWalkChrome(): WalkChrome | null {
  return useSyncExternalStore(
    (cb) => { subs.add(cb); return () => { subs.delete(cb); }; },
    () => current,
    () => null,
  );
}
