/*
 * Compare homes (pure rows builder). Only fields that are in the register or derived from it are ever emitted: tower, floor(s), home type,
 * the type-level official super built-up area, facing (from the plan corner), living-room side, the indicative view side and floor band, and the
 * sun illustration. No price, availability, per-home area or view quality exists in the data, so none appears here (docs/amaya-next-phase-research-2026-12-10).
 */
import type { UnitInfo } from "@/lib/data/register";
import { FACING, homeLook } from "@/lib/data/bearing";
import { BANDS } from "@/lib/data/finder";
import { SUN_BY_CORNER, TYPE_AREA, type AreaKey } from "@/lib/data/homeFacts";
import { compassWords, typeLabel } from "@/lib/data/rules";
import { bandFor, outlookSides } from "@/lib/data/outlookSides";

export type CompareRowKey = "tower" | "floor" | "type" | "area" | "facing" | "side" | "view" | "sun";
export interface CompareRow {
  key: CompareRowKey;
  /** The row heading, with its honesty marker ("derived from the plan", "indicative", "official, super built-up", ...). */
  label: string;
  /** Short name for the summary line. */
  short: string;
  values: string[];
  differs: boolean;
  /** A quiet line under the row when it is the same in all and the same type (area only). */
  sameNote: string | null;
}
export interface CompareModel {
  columns: { id: string; heading: string }[];
  rows: CompareRow[];
  differing: CompareRow[];
  same: CompareRow[];
  summary: string;
}

export const MAX_COMPARE = 3;
export const SAME_TYPE_LINE = "Same for every home of this type";
export const SUN_LABEL = "Sun direction (illustration, not a daylight study)";

const areaKey = (u: UnitInfo): AreaKey => (u.type === "DUPLEX" ? "duplex" : u.type === "SKYVILLA" ? "skyvilla" : "simplex");
/** "Floor 12" or, for a duplex, "Floors 16 and 17". */
export function floorText(u: UnitInfo): string {
  return u.levels.length > 1 ? `Floors ${u.levels.slice(0, -1).join(", ")} and ${u.levels[u.levels.length - 1]}` : `Floor ${u.levels[0]}`;
}
export function areaText(u: UnitInfo): string {
  const a = TYPE_AREA[areaKey(u)];
  return u.type === "DUPLEX" ? `${a}, both levels` : a;
}
const corner = (u: UnitInfo) => u.corners[0] ?? "SE";
export const facingText = (u: UnitInfo): string => `Faces ${FACING[corner(u)] ?? compassWords(corner(u))}`;
const bandText = (b: string): string => { const [lo, hi] = BANDS[b as keyof typeof BANDS]; return `floors ${lo} to ${hi}`; };
export function viewText(u: UnitInfo): string {
  const sides = outlookSides(u);
  const bands = [...new Set(u.levels.map(bandFor))];
  return `Indicative view: ${sides.join(" and ")}, ${bands.map(bandText).join(" and ")}`;
}
export const sunText = (u: UnitInfo): string => SUN_BY_CORNER[corner(u)] ?? "Not available for this home";

export function buildCompare(homes: readonly UnitInfo[]): CompareModel {
  const mk = (key: CompareRowKey, label: string, short: string, f: (u: UnitInfo) => string): CompareRow => {
    const values = homes.map(f);
    return { key, label, short, values, differs: new Set(values).size > 1, sameNote: null };
  };
  const rows: CompareRow[] = [
    mk("tower", "Tower", "tower", (u) => `Tower ${u.tower}`),
    mk("floor", "Floor", "floor", floorText),
    mk("type", "Home type", "home type", typeLabel),
    mk("area", "Area (official, super built-up)", "area", (u) => `${areaText(u)}, official, super built-up`),
    mk("facing", "Facing (derived from the plan)", "facing", facingText),
    mk("side", "Living-room side (derived from the plan)", "living-room side", (u) => (homeLook(u.corners).side === "east" ? "East (SG Highway side)" : "West")),
    mk("view", "View side and floor band (indicative)", "indicative view", viewText),
    mk("sun", SUN_LABEL, "sun", sunText),
  ];
  const area = rows.find((r) => r.key === "area")!;
  if (!area.differs && homes.length > 1) area.sameNote = SAME_TYPE_LINE;
  const differing = rows.filter((r) => r.differs), same = rows.filter((r) => !r.differs);
  const summary = differing.length ? `These homes differ in: ${differing.map((r) => r.short).join(", ")}.` : "Apart from the home number, these homes are the same in everything shown.";
  return { columns: homes.map((u) => ({ id: u.id, heading: u.id })), rows, differing, same, summary };
}
