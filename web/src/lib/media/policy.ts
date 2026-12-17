"use client";

import { p7Flags } from "@/lib/flags";

/*
 * P7-A3 intent-only media policy. Behind ?p7media (off by default; ?p7=0 forces it off).
 * With the flag on, no clip is fetched before a buyer action: the arrival film is not fetched on landing, neighbour turns and gallery
 * views are not warmed on settle, and the one clip a control would use is warmed when the pointer is over that control.
 * With the flag off, the legacy prefetch runs unchanged.
 */

/** Pure: whether the media flag is on for a query string (the tests use this). */
export function mediaIntentOnly(search: string): boolean {
  return p7Flags(search).p7media;
}

/** Client: whether the current URL has the media flag on. False on the server. */
export function mediaIntentOnlyNow(): boolean {
  return typeof window !== "undefined" && mediaIntentOnly(window.location.search);
}

/*
 * P7-A3 replay (the "Replay the arrival" control in the C1 Menu, under Elsewhere). Nothing here runs on its own: the film returns only
 * when the buyer clicks the control, the clip is fetched on hover, focus or press of that control, and it plays once.
 */

/** Which replay the control makes: the arrival film, or a short dissolve under reduced motion (the film never plays then). */
export type ReplayPlan = "film" | "dissolve";
export function arrivalReplayPlan(reduceMotion: boolean): ReplayPlan {
  return reduceMotion ? "dissolve" : "film";
}

/** The arrival clip set for a screen orientation (the same rule as the first arrival in useOpening). */
export function arrivalSetFor(orientation: string | null | undefined): "L" | "P" {
  return orientation === "portrait" ? "P" : "L";
}

/**
 * Whether the replay control may show: only on the landing view, the still the arrival film lands on. Any stage, selection,
 * stop or overlay hides it, so the film never ends on a picture that is not the landing one.
 */
export function atLandingView(s: {
  mode: string; overlay: string | null | undefined; tower: unknown; unit: unknown; view: unknown; curStop: boolean; heroRole: boolean;
}): boolean {
  return s.mode === "hero" && !s.overlay && !s.tower && !s.unit && !s.view && !s.curStop && s.heroRole;
}
