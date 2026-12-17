/*
 * P7-E1: the home -> walkthrough bridge timeline. Pure (no DOM), so the timing and the interruption rules can be unit tested.
 *
 * Timeline (full motion): push 900 ms (the existing lens push, baked cubic ease = easeInOut in lib/hero/orbit), then a 300 ms
 * dissolve to the walkthrough, which settles at its first stop. Reduced motion: no push, a 250 ms dissolve.
 * Media late: the push ends and the held frame stays; after 300 ms a short "Going to ..." label shows; the dissolve starts
 * when the walkthrough reports ready.
 * Interruption: any intent (Back, Escape, a click on the picture) cancels to the known state with a 200 ms fade of the picture.
 * A new intent is a new bridge (a new id): no stacked timers, because every state is a function of (state, now, ready).
 *
 * Honesty: the push is the same fixed camera with a longer lens (same picture, nothing re-projected); the badge shows data only.
 */
import { easeInOut } from "@/lib/hero/orbit";
import { isSelectable, tourFor, typeLabel, unitTitle } from "@/lib/data/rules";
import type { UnitInfo } from "@/lib/data/register";
import type { Box } from "@/lib/hero/idMask";

export const BRIDGE_MS = { push: 900, dissolve: 300, dissolveReduced: 250, label: 300, cancel: 200 } as const;
/** Largest lens push into a home's window (the picture stays sharp at the still's 2560 px source). */
export const BRIDGE_PUSH_MAX = 2.4;
/** The window fills about this share of the picture height when the push settles. */
const WINDOW_SHARE = 0.7;

export type BridgePhase = "push" | "hold" | "dissolve" | "settled" | "cancelled";

export interface BridgeState {
  id: number;
  phase: BridgePhase;
  reduced: boolean;
  /** When the bridge started. */
  t0: number;
  /** When the current phase started (ms, same clock as `now`). */
  phaseAt: number;
}

/** Eligibility: a selectable home with a walkthrough. Excluded homes never enter (DR-U2). The guided route is the simplex pilot. */
export function bridgeEligibility(u: UnitInfo): { enter: boolean; guided: boolean } {
  if (!isSelectable(u)) return { enter: false, guided: false };
  const tour = tourFor(u);
  return { enter: tour !== null, guided: tour === "simplex" };
}

const pushLen = (s: BridgeState) => (s.reduced ? 0 : BRIDGE_MS.push);
const dissolveLen = (s: BridgeState) => (s.reduced ? BRIDGE_MS.dissolveReduced : BRIDGE_MS.dissolve);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A new bridge for a new intent. It is advanced at once so a ready walkthrough dissolves on the same frame. */
export function startBridge(id: number, now: number, reduced: boolean, ready: boolean): BridgeState {
  return advanceBridge({ id, phase: "push", reduced, t0: now, phaseAt: now }, now, ready);
}

/** Advance to `now`. Phases only move forward; `ready` is the walkthrough's panorama being shown and settled. */
export function advanceBridge(s: BridgeState, now: number, ready: boolean): BridgeState {
  switch (s.phase) {
    case "push": {
      const end = s.t0 + pushLen(s);
      if (now < end) return s;
      return advanceBridge({ ...s, phase: ready ? "dissolve" : "hold", phaseAt: end }, now, ready);
    }
    case "hold":
      if (!ready) return s;
      return advanceBridge({ ...s, phase: "dissolve", phaseAt: now }, now, ready);
    case "dissolve": {
      const end = s.phaseAt + dissolveLen(s);
      return now < end ? s : { ...s, phase: "settled", phaseAt: end };
    }
    default:
      return s;
  }
}

/** Interruption: cancel an active bridge (no-op once settled). The picture fades out from where it is. */
export function cancelBridge(s: BridgeState, now: number): BridgeState {
  if (s.phase === "settled" || s.phase === "cancelled") return s;
  return { ...s, phase: "cancelled", phaseAt: now };
}

/** Push progress 0..1 with the baked cubic ease (1 once past the push). */
export function pushProgress(s: BridgeState, now: number): number {
  if (s.phase !== "push") return 1;
  const len = pushLen(s);
  return len === 0 ? 1 : easeInOut(clamp01((now - s.t0) / len));
}

/** Dissolve progress 0..1 (the walkthrough's opacity). */
export function dissolveProgress(s: BridgeState, now: number): number {
  if (s.phase === "settled") return 1;
  if (s.phase !== "dissolve") return 0;
  return clamp01((now - s.phaseAt) / dissolveLen(s));
}

/** Opacity of the held picture: full until the dissolve, fades down through it, and out on cancel. */
export function pictureOpacity(s: BridgeState, now: number): number {
  switch (s.phase) {
    case "push":
    case "hold":
      return 1;
    case "dissolve":
      return 1 - dissolveProgress(s, now);
    case "cancelled":
      return 1 - clamp01((now - s.phaseAt) / BRIDGE_MS.cancel);
    default:
      return 0;
  }
}

/** The walkthrough shows only during the dissolve and after it. */
export const walkVisible = (s: BridgeState) => s.phase === "dissolve" || s.phase === "settled";

/** The "Going to ..." label shows only while the walkthrough is held, and only after 300 ms. */
export function labelShown(s: BridgeState, now: number): boolean {
  return s.phase === "hold" && now - s.phaseAt >= BRIDGE_MS.label;
}

/** A cancelled bridge is gone once its fade has finished. */
export const bridgeGone = (s: BridgeState, now: number) => s.phase === "cancelled" && now - s.phaseAt >= BRIDGE_MS.cancel;

/**
 * Scale of the lens push into a home's window, from the base framing (the still's normal crop). Fills about 70 % of the picture height,
 * never less than the floor band's own push (1.5) and never more than the limit.
 */
export function windowPushK(base: { h: number }, box: Box): number {
  const bh = box.y1 - box.y0;
  if (!(bh > 0)) return 1;
  return Math.min(BRIDGE_PUSH_MAX, Math.max(1.5, (WINDOW_SHARE * base.h) / bh));
}

/** Door badge facts: data only. There is no published carpet area (the register forbids showing footprint areas as carpet). */
export interface DoorBadge { home: string; title: string; type: string; area: string }
export function doorBadge(u: UnitInfo): DoorBadge {
  return { home: u.id, title: unitTitle(u), type: typeLabel(u), area: "Carpet area not yet published" };
}
