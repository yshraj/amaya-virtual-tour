"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { Rect } from "@/components/hero/OrbitTurn";
import type { PlanHandover } from "@/components/plan/PlanRise";
import { loadPlan, planKeyFor, usePlan } from "@/components/plan/PlanDrawing";
import type { UnitInfo } from "@/lib/data/register";
import { loadSidecar, resolveShot, type AmayaData, type HeroSidecar, type Shot } from "@/lib/data/useAmaya";
import { baseStop } from "@/lib/hero/orbit";
import type { MoveEngine } from "@/lib/hero/moveEngine";
import type { IdMask } from "@/lib/hero/idMask";
import type { Selection, ViewMode } from "@/lib/state/store";
import { storyOpenedFromPlan } from "@/components/experience/navigation";
import type { useViewport } from "@/lib/hero/assets";
import { PLAN_VIA_AERIAL } from "@/lib/hero/planRoute";

type Vp = ReturnType<typeof useViewport>;
/** The N3 plan rise: the camera pushes into the tower, then the sheet grows out of the home's outline. */
export type PlanGo = {
  unit: string; level: number; topId: string; closeId: string; stage: "rise" | "push" | "sheet";
  rect?: { left: number; top: number; width: number; height: number }; top?: HeroSidecar; topSrc?: string; t0: number;
} | null;

/**
 * The two views over the images that a home opens: the floor plan (N3, from the home to its plan) and the project story (N7). Each one
 * moves the camera first, then opens the view on the same still; Back and Escape close them (navigation.ts).
 */
export function useOverlayIntents(a: {
  eng: MoveEngine; data: AmayaData | null | undefined; vp: Vp; shotObj: Shot | undefined; shot: string | null; stillRect: MutableRefObject<(Rect & { vw: number; vh: number }) | null>;
  readyCam: string | null; shown: { sidecar: HeroSidecar; mask: IdMask } | null; set: (p: Partial<Selection>) => void; mode: ViewMode;
  selView: Selection["view"]; selUnit: string | null; unit: UnitInfo | null; floor: number | null; reduceMotion: boolean; shotRef: MutableRefObject<Shot | undefined>;
  modeRef: MutableRefObject<ViewMode>; stops: Shot[]; goView: (s: Shot) => void;
}) {
  const { eng, data, vp, shotObj, shot, stillRect, readyCam, shown, set, mode, selView, selUnit, unit, floor, reduceMotion, shotRef, modeRef, stops, goView } = a;
  const { busy, moving, act, actRef, shotById, userIntent, ownIntent, planRise } = eng;
  const [planGo, setPlanGo] = useState<PlanGo>(null);
  const [planEnter, setPlanEnter] = useState<PlanHandover | null>(null);
  const [closeSc, setCloseSc] = useState<HeroSidecar | null>(null);
  const planOrigin = useRef<string | null>(null);
  const openPlan = () => {
    if (!unit || !data || !vp) return;
    storyGo.current = false;                      // a new destination: a story still waiting on its move is cancelled (NEW-2)
    const level = floor !== null && unit.levels.includes(floor) ? floor : unit.primaryLevel;
    const key = planKeyFor(unit, level);
    if (key) loadPlan(key).catch(() => {});
    if (reduceMotion || !PLAN_VIA_AERIAL) { set({ view: "plan" }); return; }   // the plan at once (no aerial detour); see lib/hero/planRoute.ts
    const portrait = vp.orientation === "portrait";
    const topId = portrait ? "TOP_P" : "TOP", closeId = `TOP${unit.tower}${portrait ? "_P" : ""}`;
    const closeShot = data.shots.find((x) => x.id === closeId);
    setCloseSc(null);
    // the close camera always gives the geometry; its image is used only once it has been rendered
    loadSidecar(closeId).then((sc) => {
      setCloseSc(sc);
      if (closeShot && closeShot.beauty !== "missing") { const im = new Image(); im.src = `/${sc.image.hero}`; im.decode().catch(() => {}); }
    }).catch(() => {});
    const from = shotRef.current;
    planOrigin.current = from && from.stop !== undefined ? from.id : from ? stops.find((x) => x.stop === baseStop(from))?.id ?? null : null;
    setPlanGo({ unit: unit.id, level, topId, closeId, stage: "rise", t0: performance.now() });
    if (from?.id !== topId || busy.current) { ownIntent.current = true; planRise.current = true; try { act({ kind: "view", id: topId }); } finally { ownIntent.current = false; planRise.current = false; } }
  };
  // At the top view, landed and still: start the push from exactly the still on screen.
  useEffect(() => {
    if (!planGo || planGo.stage !== "rise") return;
    // WP-T3: the push starts at the landing (busy clears there), not after the rise's 0.4 s fade-out (the layer is removed at onDone)
    if (busy.current || shot !== planGo.topId || readyCam !== planGo.topId || shown?.sidecar.camera !== planGo.topId) return;
    if (!closeSc || closeSc.camera !== planGo.closeId) return;
    const r = stillRect.current;
    const img = document.querySelector<HTMLImageElement>(".still-img.is-loaded:not(.is-prev)");
    if (!r || !img) return;
    setPlanGo({ ...planGo, stage: "push", rect: { left: r.left, top: r.top, width: r.width, height: r.height }, top: shown.sidecar, topSrc: img.currentSrc || img.src });
  }, [planGo, moving, shot, readyCam, shown, closeSc]);
  // Give up on the move (another view was chosen, or the move ended somewhere else): nothing opens later (WP-T3 NEW-1: no timer).
  useEffect(() => {
    if (!planGo) return;
    if (selUnit !== planGo.unit || mode !== "hero") { setPlanGo(null); setPlanEnter(null); return; }
    if (planGo.stage !== "rise") return;
    if (!moving && !busy.current && shot !== planGo.topId) setPlanGo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planGo, selUnit, mode, set, moving, shot]);
  /**
   * WP-T3 (NEW-1, NEW-2): any destination the buyer chooses while the plan or the story waits on its move cancels that intent for good.
   * The engine calls this from act() for every press that is not the overlay's own move.
   */
  const cancelIntents = () => {
    storyGo.current = false; storyOrigin.current = null;
    setPlanGo((g) => (g && (g.stage === "rise" || g.stage === "push") ? null : g));
  };
  userIntent.current = cancelIntents;
  const closePlan = useCallback(() => {
    set({ view: null, room: null });
    setPlanGo(null); setPlanEnter(null);
    const origin = planOrigin.current;
    planOrigin.current = null;
    if (origin && shotRef.current?.id.startsWith("TOP") && !reduceMotion) actRef.current({ kind: "stop", id: origin });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set, reduceMotion]);

  // N7: the project story. The camera pulls back along the Neighbourhood move; when it has landed, the story opens on that same still.
  // Back plays the move the other way, to the view the visitor came from (a direct link goes back to the hero).
  const storyGo = useRef(false);
  const storyOrigin = useRef<string | null>(null);
  const storySimplex = usePlan(selView === "story" ? "simplex" : null);
  const storyDuplex = usePlan(selView === "story" ? "duplex_lower" : null);
  const nbhdId = data && vp ? resolveShot(data.shots, "NBHD", vp.orientation)?.id ?? null : null;
  const openStory = () => {
    setPlanGo((g) => (g && (g.stage === "rise" || g.stage === "push") ? null : g));   // a new destination: a plan still waiting is cancelled (NEW-1)
    if (!data || !vp || modeRef.current !== "hero") { set({ view: "story" }); return; }
    const nb = nbhdId ? shotById(nbhdId) : undefined;
    storyOrigin.current = shotRef.current?.id ?? null;
    if (!nb || reduceMotion || shotRef.current?.id === nb.id) { set({ view: "story" }); return; }
    storyGo.current = true;
    ownIntent.current = true; try { goView(nb); } finally { ownIntent.current = false; }
  };
  useEffect(() => {
    if (storyGo.current && !moving && shotObj?.id && shotObj.id === nbhdId) { storyGo.current = false; set({ view: "story" }); }
  }, [moving, shotObj?.id, nbhdId, set]);
  // WP-U2: a story opened from the plan returns to the plan (ux/02 §1.5): the camera goes back to the top view, then the plan reopens.
  const storyReturn = useRef<string | null>(null);
  useEffect(() => {
    if (!storyReturn.current || moving || busy.current || shotObj?.id !== storyReturn.current) return;
    storyReturn.current = null; set({ view: "plan", room: null });
  }, [moving, shotObj?.id, set, busy]);
  const closeStory = () => {
    const o = storyOrigin.current; storyOrigin.current = null;
    if (storyOpenedFromPlan() && unit && vp) {
      const topId = vp.orientation === "portrait" ? "TOP_P" : "TOP";
      set({ view: null });
      if (shotRef.current?.id === topId) { set({ view: "plan", room: null }); return; }
      storyReturn.current = topId;
      ownIntent.current = true; try { act({ kind: "view", id: topId }); } finally { ownIntent.current = false; }
      return;
    }
    set({ view: null });
    const target = o ? shotById(o) : resolveShot(data?.shots ?? [], null, vp?.orientation ?? "landscape");
    if (target && target.id !== shotRef.current?.id) window.setTimeout(() => actRef.current(target.stop !== undefined ? { kind: "stop", id: target.id } : { kind: "view", id: target.id }), 0);
  };
  const closeStoryRef = useRef(closeStory);
  closeStoryRef.current = closeStory;

  return { planGo, setPlanGo, planEnter, setPlanEnter, closeSc, openPlan, closePlan, openStory, closeStory, closeStoryRef, storySimplex, storyDuplex, storyOrigin };
}
