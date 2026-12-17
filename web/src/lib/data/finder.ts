/*
 * Find a home: the filters and the order of the list (pure, so the rules are tested without a browser).
 * No price, area or availability is ever filtered or shown: the register does not hold them (D-11, D-13). A home whose
 * configuration is still being confirmed is listed, marked, and cannot be chosen.
 */
import { isSelectable } from "@/lib/data/rules";
import { homeLook } from "@/lib/data/bearing";
import type { UnitInfo } from "@/lib/data/register";
import type { TowerId } from "@/lib/state/store";

export type TypeFilter = "all" | "3BHK" | "DUPLEX" | "SKYVILLA";
export type BandFilter = "all" | "low" | "mid" | "high";
/** Which corner of the tower a home is on (the register's own corner code: SE, SW, NW, NE), from the id scheme. Sprint 1 (C). */
export type FacingFilter = "all" | "SE" | "SW" | "NW" | "NE";
/** The living-room side (east is the SG Highway side), derived by homeLook(): the same source as the plan sheet and the home card. */
export type SideFilter = "all" | "east" | "west";
export interface FinderFilters { tower: TowerId | "all"; type: TypeFilter; band: BandFilter; facing: FacingFilter; side: SideFilter; /** "Floor and above": null = off, else 1..30 */ minFloor: number | null }
export const NO_FILTERS: FinderFilters = { tower: "all", type: "all", band: "all", facing: "all", side: "all", minFloor: null };
/** Is any filter narrowing the list? */
export const filtersActive = (f: FinderFilters): boolean => f.tower !== "all" || f.type !== "all" || f.band !== "all" || f.facing !== "all" || f.side !== "all" || f.minFloor !== null;
/** A string that changes whenever any filter changes (the building re-styles on it). */
export const filtersKey = (f: FinderFilters): string => [f.tower, f.type, f.band, f.facing, f.side, f.minFloor ?? "-"].join("|");
/** A home is "from floor N" when any of its levels is at or above N (so a duplex counts by its upper level, as the bands count either level). */
export const fromFloor = (u: UnitInfo, n: number | null): boolean => n === null || u.levels.some((l) => l >= n);
/** One home against the filters (the list and the building both use this). */
export function matches(u: UnitInfo, f: FinderFilters): boolean {
  return (f.tower === "all" || u.tower === f.tower) && (f.type === "all" || u.type === f.type) && inBand(u, f.band) && (f.facing === "all" || u.corners.includes(f.facing))
    && fromFloor(u, f.minFloor) && (f.side === "all" || homeLook(u.corners).side === f.side);
}
/** Matches per tower (the building's labels). */
export function matchCounts(units: readonly UnitInfo[], f: FinderFilters): Record<TowerId, number> {
  const n: Record<TowerId, number> = { A: 0, B: 0, C: 0 };
  for (const u of units) if (matches(u, f)) n[u.tower] += 1;
  return n;
}

/** The three floor bands of a 30-floor tower: low 1-10, middle 11-20, high 21-30. */
export const BANDS: Record<Exclude<BandFilter, "all">, [number, number]> = { low: [1, 10], mid: [11, 20], high: [21, 30] };

export function inBand(u: UnitInfo, band: BandFilter): boolean {
  if (band === "all") return true;
  const [lo, hi] = BANDS[band];
  return u.levels.some((l) => l >= lo && l <= hi);
}

/** Matching homes: those a buyer can open first, then those being confirmed; tower by tower, highest floor first, then by position. */
export function filterHomes(units: readonly UnitInfo[], f: FinderFilters): UnitInfo[] {
  return units
    .filter((u) => matches(u, f))
    .sort((a, b) => Number(isSelectable(b)) - Number(isSelectable(a)) || a.tower.localeCompare(b.tower) || b.primaryLevel - a.primaryLevel
      || a.position.localeCompare(b.position, undefined, { numeric: true }));
}

export const countLabel = (n: number): string => (n === 1 ? "1 home" : `${n} homes`);
/** How many of the matches can be opened (the rest are being confirmed). */
export const openableCount = (homes: readonly UnitInfo[]): number => homes.filter(isSelectable).length;

const TOWER_WORD = (t: TowerId | "all") => `Tower ${t}`;
const BAND_WORD: Record<Exclude<BandFilter, "all">, string> = { low: "floors 1–10", mid: "floors 11–20", high: "floors 21–30" };
const CORNER_WORD: Record<Exclude<FacingFilter, "all">, string> = { SE: "south-east corner", SW: "south-west corner", NW: "north-west corner", NE: "north-east corner" };
const TYPE_WORD: Record<Exclude<TypeFilter, "all">, string> = { "3BHK": "3 BHK", DUPLEX: "Duplex", SKYVILLA: "Sky Villa" };
/** The active filters in words, in a fixed order, for the summary and the no-match message (never a claim about views). */
export function filterWords(f: FinderFilters): string[] {
  const w: string[] = [];
  if (f.tower !== "all") w.push(TOWER_WORD(f.tower));
  if (f.type !== "all") w.push(TYPE_WORD[f.type]);
  if (f.band !== "all") w.push(BAND_WORD[f.band]);
  if (f.minFloor !== null) w.push(`floor ${f.minFloor} and above`);
  if (f.side !== "all") w.push(`${f.side} side`);
  if (f.facing !== "all") w.push(CORNER_WORD[f.facing]);
  return w;
}
/** "14 homes match: Tower B, floor 12 and above, east side." / "No homes match: ..." / with no filter, "330 homes" (no period: the breakdown below has none) */
export function summaryLine(n: number, f: FinderFilters): string {
  const w = filterWords(f);
  if (!w.length) return countLabel(n);  // P2 fix FAH-05: no trailing period for consistency with breakdown line below
  return n === 0 ? `No homes match: ${w.join(", ")}.` : `${countLabel(n)} ${n === 1 ? "matches" : "match"}: ${w.join(", ")}.`;
}
