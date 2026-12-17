/**
 * Debug-only transition instrumentation (WP-01). Read-only: it records what the camera layers do and sends nothing anywhere.
 *
 * The flags are read ONCE, when this module is evaluated (page load, before the selection store rewrites the URL, which drops unknown
 * parameters). Without `?debug=transitions` nothing is recorded, no window hook is created and no sampler runs.
 * `drive=1` (only together with the debug flag) plays the journey drive law (planner C-1) for measurement; the shipped default is off.
 */
import { DEV_HOOKS } from "@/lib/devMode";

export const DEBUG_TRANSITIONS: boolean = (() => {
  try {
    return DEV_HOOKS && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("debug") === "transitions";
  } catch {
    return false;
  }
})();

/** true when the URL asked for the journey drive law (debug only); null otherwise, so the shipped default applies. */
export const DEBUG_DRIVE: true | false | null = (() => {
  try {
    if (!DEBUG_TRANSITIONS) return null;
    const d = new URLSearchParams(window.location.search).get("drive");
    // WP-X2: drive=1 forces the planner; drive=0 forces the legacy chain (the owner's comparison switch); unset = the shipped default.
    return d === "1" ? true : d === "0" ? false : null;
  } catch {
    return null;
  }
})();

export interface DebugEvent { t: number; type: string; [k: string]: unknown }
const RING = 5000;
const events: DebugEvent[] = [];

/** Records a timestamped event (no-op without the debug flag). */
export function dbgEvent(type: string, data: Record<string, unknown> = {}): void {
  if (!DEBUG_TRANSITIONS) return;
  events.push({ t: performance.now(), type, ...data });
  if (events.length > RING) events.splice(0, events.length - RING);
}

/** The last n events (all when n is omitted). */
export function dbgEvents(n?: number): DebugEvent[] {
  return n === undefined ? events.slice() : events.slice(-n);
}

export function dbgClear(): void {
  events.length = 0;
}
