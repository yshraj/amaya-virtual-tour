import type { Selection } from "@/lib/state/store";
import { FACING } from "@/lib/data/bearing";

/*
 * W6 presenter mode: the 90-second story, written as data. Every step is a patch over the state the app already keeps in its address
 * (tower, floor, unit, view, room, light), held for `ms`, with one caption. Nothing here adds a screen: it is choreography over the
 * existing ones. The home is B-1201 (a simplex 3 BHK, the one with a live walk, a plan and a view); captions state only what the
 * register, the plan sheet or the render notes already say.
 */
export interface PresenterStep {
  id: string;
  /** How long the step is held, in milliseconds. */
  ms: number;
  /** The state to show; applied without a history entry. */
  patch: Partial<Selection>;
  /** One short line, in the product's own words. */
  caption: string;
  /** Live walk only: the stop to walk to once the walk is up (the panorama walk follows `patch.room`). */
  walkTo?: string;
}

const OVERVIEW: Partial<Selection> = { tower: null, floor: null, unit: null, view: null, room: null, shot: null };
export type PresenterTower = "A" | "B" | "C";
export const PRESENTER_TOWERS: readonly PresenterTower[] = ["A", "B", "C"];
/** The home every script shows: floor 12, unit 01 of the tower (a simplex 3 BHK; A-1201, B-1201 and C-1201 are all confirmed in the register). */
export const presenterHome = (t: PresenterTower): string => `${t}-1201`;
export const PRESENTER_HOME = presenterHome("B");

/**
 * The 90-second story for one tower (S5: a sales screen in tower A, B or C tells its own tower's story). The steps and timings are the same for every tower, because the
 * plans are shared; the tower letter, the home id and the facing line differ. `corners` is the home's corner codes from the register (UnitInfo.corners); when they are
 * unknown the caption leaves the facing out rather than guess.
 */
export function buildPresenterScript(tower: PresenterTower, corners: readonly string[] = []): readonly PresenterStep[] {
  const home = presenterHome(tower), H: Partial<Selection> = { tower, floor: 12, unit: home, room: null };
  const face = FACING[corners[0] ?? ""];
  return [
    { id: "towers", ms: 8000, patch: { ...OVERVIEW, light: null }, caption: "Three towers on one site, beside SG Highway." },
    { id: "sunset", ms: 7000, patch: { light: "sunset" }, caption: "The same towers as the day goes on." },
    { id: "night", ms: 7000, patch: { light: "night" }, caption: "Night lighting is illustrative." },
    { id: "floor", ms: 9000, patch: { ...OVERVIEW, light: null, tower, floor: 12 }, caption: `Tower ${tower}: choose a floor to see the homes on it.` },
    { id: "home", ms: 8000, patch: { ...H, view: null }, caption: face ? `${home}, floor 12. Faces ${face}.` : `${home}, floor 12.` },
    { id: "plan", ms: 10000, patch: { ...H, view: "plan" }, caption: "The official floor plan. Each room is a button." },
    { id: "walk", ms: 14000, patch: { ...H, view: "tour", room: "s3" }, caption: "Step inside: a live walk through the home (a prototype)." },
    { id: "balcony", ms: 10000, patch: { ...H, view: "tour", room: "s6" }, caption: "Out to the balcony.", walkTo: "S6" },
    { id: "view", ms: 10000, patch: { ...H, view: "outlook", room: null }, caption: "The view from this home: indicative, from our model of the surroundings." },
    { id: "end", ms: 7000, patch: { ...OVERVIEW, light: null }, caption: "That is AMAYA. Start over, or take the controls." },
  ];
}

/** The script as built before S5 (tower B, home B-1201, corner 01 faces the south-east), kept as the default. */
export const PRESENTER_SCRIPT: readonly PresenterStep[] = buildPresenterScript("B", ["SE"]);

export const presenterTotalMs = (s: readonly PresenterStep[] = PRESENTER_SCRIPT): number => s.reduce((n, x) => n + x.ms, 0);
