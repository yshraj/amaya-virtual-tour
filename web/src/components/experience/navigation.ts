"use client";

import { useCallback, useEffect, type MutableRefObject } from "react";
import { ladderOn, parentOf, previousEntryIs, useSelectionStore, type Selection } from "@/lib/state/store";
import { BACK_IMAGES, BACK_PLAN, backToFloor, backToTower, backToUnit } from "@/components/experience/text";

/*
 * One Back (ux/02 §1.5). `back()` moves to the parent of the current stage, and Escape calls the same function. The labels that name
 * each parent come from `parentLabel`, so every overlay names the same destination the button goes to.
 *
 * Origins live in memory, like the story's origin in useOverlayIntents: the outlook and the story remember whether they were opened
 * from the plan (a direct link has no origin, so it goes to the nearest parent the URL names).
 */

let outlookFromPlan = false;
let storyFromPlan = false;
let outlookFromTour = false;               // the outlook was opened from the live walk at the balcony (its Back returns to the walk)
let outlookInApp = false;                  // the outlook was opened by this page (its entry sits right after the origin in the history)
let tourFromHome: boolean | null = null;   // null: unknown (a direct link): the history entry before decides
let tracking = false;

/** Record where the outlook and the story were opened from (the view before them), once per page. */
export function trackOrigins(): void {
  if (tracking || typeof window === "undefined") return;
  tracking = true;
  useSelectionStore.subscribe((s, p) => {
    if (s.view === "outlook" && p.view !== "outlook") { outlookFromPlan = p.view === "plan"; outlookFromTour = p.view === "tour"; outlookInApp = p.view === "plan" || p.view === "tour" || (p.view === null && !!p.unit && p.unit === s.unit); }
    if (s.view === "story" && p.view !== "story") storyFromPlan = p.view === "plan";
    // the walkthrough (live 3D and panorama alike): entered from the home panel or from the plan. A page load from a link has no
    // previous home (its unit is empty), so it stays unknown.
    if (s.view === "tour" && p.view !== "tour") tourFromHome = p.view === "plan" ? false : p.view === null && !!p.unit && p.unit === s.unit ? true : null;
  });
}

/**
 * Where leaving the walkthrough goes, the same for live 3D and the panorama (fix phase). The view it was entered from, when the page
 * remembers it; after a refresh or from a link, the history entry before it (the entry the browser's own Back would return to); otherwise the plan.
 */
export function tourExit(): { patch: Partial<Selection>; label: string; home: boolean } {
  const home = tourFromHome ?? (ladderOn() && previousEntryIs({ view: null, room: null }));
  return home ? { patch: { view: null, room: null }, label: "‹ Back to the home", home: true } : { patch: { view: "plan", room: null }, label: "‹ Back to the plan", home: false };
}

/** True when the story was opened from the plan (its Back returns to the plan). */
export const storyOpenedFromPlan = (): boolean => storyFromPlan;
/** True when the outlook was opened from the plan (its Back returns to the plan). */
export const outlookOpenedFromPlan = (): boolean => outlookFromPlan;

/** The label of the parent that Back returns to, for each overlay (ux/02 §1.5). */
export const parentLabel = {
  story: (): string => (storyFromPlan ? BACK_PLAN : BACK_IMAGES),
  plan: (unitId: string): string => backToUnit(unitId),
  outlook: (unitId: string | null, floor: number | null, tower: string | null): string =>
    outlookFromTour ? "Back to the balcony" : outlookFromPlan ? BACK_PLAN : unitId ? backToUnit(unitId) : floor !== null && tower ? backToFloor(floor) : backToTower(tower ?? ""),
};

export function useBackNavigation(a: {
  dialog: null | "credits" | "enquire"; set: (p: Partial<Selection>) => void; closePlan: () => void; closeStoryRef: MutableRefObject<() => void>;
  /** Audit AUD-03: Esc / Back on the location map returns to the images (the same move as the Towers button on the map). */
  closeLocation?: () => void;
}) {
  const { dialog, set, closePlan, closeStoryRef, closeLocation } = a;
  const back = useCallback(() => {
    const s = useSelectionStore.getState();
    // P7-C3 (p7nav): when the entry before is the parent, Back is the browser's Back, so Forward and browser Back stay one ladder.
    // Overlays (plan, outlook, story) and deep links keep the handlers below.
    if (ladderOn() && (s.view === null || s.view === "tour")) {
      const patch = s.view === "tour" ? tourExit().patch : parentOf(s);
      if (patch && previousEntryIs(patch)) { window.history.back(); return; }
    }
    // location map: back to the images (selection kept)
    if (s.view === "location" && closeLocation) { closeLocation(); return; }
    // story: its own close (returns to the plan, or to the image it came from)
    if (s.view === "story") { closeStoryRef.current(); return; }
    // walkthrough: back to where it was entered from. When this page pushed that entry itself (the origin is known), the entry before is the
    // origin, so exiting is the browser's Back and adds nothing (no ping-pong); after a refresh or from a link it sets the parent.
    if (s.view === "tour") { if (tourFromHome !== null) window.history.back(); else set(tourExit().patch); return; }
    // plan: the home panel of the same unit (the unit stays selected)
    if (s.view === "plan") { closePlan(); return; }
    // outlook: the plan when it was opened from the plan, otherwise the home
    // AUD-13: when this page opened it, leaving is the browser's Back (no extra entry, so Back after Esc does not re-enter the outlook)
    if (s.view === "outlook") { if (outlookInApp) { outlookInApp = false; window.history.back(); return; } if (outlookFromPlan && s.unit) set({ view: "plan", room: null }); else closePlan(); return; }
    // the unit, then the floor, then the tower
    if (s.unit) set({ unit: null }); else if (s.floor !== null) set({ floor: null }); else if (s.tower) set({ tower: null });
  }, [set, closePlan, closeStoryRef, closeLocation]);
  useEffect(() => { trackOrigins(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !dialog) back(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back, dialog]);
  return back;
}
