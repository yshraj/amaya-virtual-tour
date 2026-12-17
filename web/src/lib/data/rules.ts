/*
 * Selection rules and honesty labels. Derived from register fields only.
 *   confirmed   -> selectable
 *   provisional -> selectable, always shown with a "provisional" flag and the register's reason
 *   excluded    -> not selectable; the UI says why (configuration being confirmed)
 * No carpet area, price or availability exists in the data, so none can be shown (criterion F4).
 */
import type { TowerId } from "@/lib/state/store";
import type { AmayaIndex, UnitInfo } from "./register";
import type { Selection } from "@/lib/state/store";

export const isSelectable = (u: UnitInfo): boolean => u.selection !== "excluded";
export const isProvisional = (u: UnitInfo): boolean => u.selection === "provisional";

const COMPASS: Record<string, string> = { N: "north", S: "south", E: "east", W: "west" };
/** "SE" -> "south-east" */
export function compassWords(code: string): string {
  return code.split("").map((c) => COMPASS[c] ?? c).join("-");
}

export function levelsLabel(u: UnitInfo): string {
  const [a, b] = [u.levels[0], u.levels[u.levels.length - 1]];
  return a === b ? `Floor ${a}` : `Floors ${a}–${b}`;
}

export function typeLabel(u: UnitInfo): string {
  if (u.type === "DUPLEX") return "Duplex";
  if (u.type === "SKYVILLA") return "Sky Villa";
  return u.type.replace("BHK", " BHK");
}

/**
 * Sprint 1 (A): the home's name plate and the poster title, from the register only: the home number and its type and floor ("B-1201", "3 BHK · Floor 12").
 * No facing: the live walk is the one representative simplex model, so a facing here could contradict what the walker sees.
 */
export function homePlate(u: UnitInfo): { title: string; sub: string } {
  return { title: u.id, sub: `${typeLabel(u)} · ${levelsLabel(u)}` };
}

/** Short buyer-facing name, e.g. "Tower A · Floor 12 · South-east home". */
export function unitTitle(u: UnitInfo): string {
  const corner = u.corners.length === 1 ? compassWords(u.corners[0] ?? "") : u.id.endsWith("S") ? "south" : u.id.endsWith("N") ? "north" : u.corners.map(compassWords).join(" + ");
  const where = corner ? `${corner.charAt(0).toUpperCase()}${corner.slice(1)}` : "";
  return `Tower ${u.tower} · ${levelsLabel(u)} · ${where} ${typeLabel(u)}`.replace(/\s+/g, " ").trim();
}

export interface ProvenanceLabel { text: string; tone: "official" | "interpreted" | "conflict" }
/** Map the register's provenance string to a short honest label. */
export function provenanceLabel(conf: string): ProvenanceLabel {
  if (/CONFLICT/i.test(conf)) return { text: "From official plan; orientation being confirmed", tone: "conflict" };
  if (/INTERPRETED/i.test(conf)) return { text: "Layout interpreted (not drawn on official plans)", tone: "interpreted" };
  if (/OFFICIAL-PLAN/i.test(conf)) return { text: "Layout from official floor plan", tone: "official" };
  return { text: conf, tone: "interpreted" };
}

/** Buyer-facing note (plain language). The register's technical reason stays available via selectionDetail(). */
export function selectionNote(u: UnitInfo): string | null {
  if (u.selection === "excluded") return "Configuration being confirmed: this home can\u2019t be selected yet.";
  if (u.selection === "provisional") return "Provisional: this layout is still being confirmed.";
  return null;
}

/** Technical reason from the register, for a "how we know" disclosure (not the headline). */
export function selectionDetail(u: UnitInfo): string | null {
  return u.selection === "confirmed" ? null : u.selectionReason;
}

export interface NormalisedSelection { selection: Selection; dropped: string | null }
/**
 * Make a (possibly URL-supplied) selection consistent with the register:
 *  - unknown tower / floor / unit -> dropped;
 *  - a unit implies its tower and (if the floor isn't one of its levels) its primary level;
 *  - excluded units are not selectable -> unit dropped, tower/floor kept, reason returned.
 */
export function normaliseSelection(sel: Selection, idx: AmayaIndex): NormalisedSelection {
  let { tower, floor, unit } = sel;
  let dropped: string | null = null;
  if (tower && !idx.towers.some((t) => t.id === tower)) { tower = null; dropped = "unknown tower"; }
  if (unit) {
    const u = idx.unitById.get(unit);
    if (!u) { unit = null; dropped = "unknown home"; }
    else {
      tower = u.tower;
      if (floor === null || !u.levels.includes(floor)) floor = u.primaryLevel;
      if (!isSelectable(u)) { unit = null; dropped = selectionNote(u); }
    }
  }
  if (floor !== null && (!tower || !idx.floor(tower as TowerId, floor))) { floor = null; dropped = dropped ?? "unknown floor"; }
  // Views over the images need what they show (15 §15.3): a plan or tour needs a home; a tour needs a home type that has one.
  let { view, room } = sel;
  const u = unit ? idx.unitById.get(unit) : undefined;
  if ((view === "plan" || view === "tour") && !u) view = null;
  if (view === "tour" && u && !tourFor(u)) { view = "plan"; dropped = dropped ?? (tourPending(u) ? "The walkthrough for this home is being prepared; showing its plan." : "No walkthrough for this home type yet; showing its plan."); }
  if (view === "outlook" && !u && (floor === null || !tower)) view = null;
  if (view !== "tour") room = null;
  return { selection: { ...sel, tower, floor, unit, view, room }, dropped };
}

/** The representative walkthrough a home gets (15 §15.4): simplex for every 3 BHK, duplex for both duplex levels, none for Sky Villas. */
export function tourFor(u: UnitInfo, duplexOn: boolean = DUPLEX_TOUR): "simplex" | "duplex" | null {
  return u.type === "3BHK" ? "simplex" : u.type === "DUPLEX" && duplexOn ? "duplex" : null;
}

/**
 * The duplex panoramas and films are not owner-approved (Bedroom 2 lands on a blank wall, some films end on a black wedge, the duplex grade is unreviewed),
 * so a buyer build shows a duplex home's card and plan but no walkthrough. NEXT_PUBLIC_AMAYA_DUPLEX_TOUR=1 turns it back on; developer and test builds
 * (AMAYA_DEV_PAGES=1) have it on by default so the duplex code stays tested. Decision O-4 in docs/amaya-master-plan.
 */
export const DUPLEX_TOUR: boolean = process.env.NEXT_PUBLIC_AMAYA_DUPLEX_TOUR === "1";

/** A home that will get a walkthrough but has none yet: say so instead of leaving a gap. */
export const tourPending = (u: UnitInfo): boolean => u.type === "DUPLEX" && !tourFor(u);
