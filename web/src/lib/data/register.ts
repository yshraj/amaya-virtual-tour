/*
 * AMAYA unit register: typed loader + derived indices.
 *
 * Single source of truth: public/data/amaya_units.json (Phase 1 register, generated from the official plans).
 * Nothing in this file hardcodes a project figure: towers, floors, unit counts, positions, orientations and
 * labels are all derived from the register at runtime. (Plan criterion R3.)
 */
import type { TowerId } from "@/lib/state/store";
import { readTypeMedia, type TypeMediaMap } from "./mediaByType";

// ---------------------------------------------------------------- raw JSON shape (as written by Phase 1)

export type RawSelection = "confirmed" | "provisional" | "excluded";
export type RawUnitType = "3BHK" | "DUPLEX" | "SKYVILLA";
/** Level-map values; e.g. "DUPLEX_LOWER" on the lower level of a duplex pair. */
export type RawLevelType = "3BHK" | "DUPLEX_LOWER" | "DUPLEX_UPPER" | "SKYVILLA";

export interface RawFootprint {
  level: number;
  floor_type: string;
  polygon: [number, number][];
}

export interface RawUnit {
  id: string;
  tower: TowerId;
  position: string;
  unit_type: RawUnitType;
  levels: number[];
  footprints: RawFootprint[];
  conf: string;
  selection: RawSelection;
  selection_reason: string;
}

export interface RawRegister {
  _meta: { id_scheme: string; coords: string; selection_rule: string; not_for_sales: string; [k: string]: string };
  floor_types: Record<string, Record<string, unknown>>;
  level_maps: { plans: Record<string, RawLevelType>; renders: Record<string, RawLevelType> };
  counts: { by_type: Record<string, number>; by_selection: Record<string, number>; total: number };
  units: RawUnit[];
  /** Buyer-facing media per home type (mediaByType.ts). Optional: absent means no media is declared. */
  media_by_type?: unknown;
}

// ---------------------------------------------------------------- derived model

export interface UnitInfo {
  id: string;
  tower: TowerId;
  type: RawUnitType;
  /** All levels the home occupies (duplex: 2). */
  levels: number[];
  /** Level the home is keyed on (duplex: its lower level). */
  primaryLevel: number;
  /** Position code(s) from the register, e.g. "101" or "101+102". */
  position: string;
  /** Plan corner(s) of the home, from the register's id scheme, e.g. ["SE"]. */
  corners: string[];
  selection: RawSelection;
  selectionReason: string;
  /** Provenance string from the register (e.g. "OFFICIAL-PLAN (traced consensus)"). */
  conf: string;
  raw: RawUnit;
}

export interface FloorInfo {
  tower: TowerId;
  level: number;
  /** Floor type from the default (plans) level map. */
  levelType: RawLevelType;
  /** Homes present on this level (a duplex appears on both of its levels). */
  unitIds: string[];
}

export interface TowerInfo {
  id: TowerId;
  levels: number[];
}

export interface AmayaIndex {
  meta: RawRegister["_meta"];
  towers: TowerInfo[];
  units: UnitInfo[];
  unitById: Map<string, UnitInfo>;
  floor: (tower: TowerId, level: number) => FloorInfo | undefined;
  floorsOf: (tower: TowerId) => FloorInfo[];
  /** Corner code -> compass label, parsed from the register id scheme ("01 SE, 02 SW, ..."). */
  cornerByCode: Map<string, string>;
  levelMaps: RawRegister["level_maps"];
  counts: { total: number; byType: Record<string, number>; bySelection: Record<string, number> };
  /** Media declared per home type; a slot with no asset stays null (never invented). */
  media: TypeMediaMap;
}

/** Parse "pp = 01 SE, 02 SW, 03 NW, 04 NE" out of the id scheme text. */
export function parseCornerCodes(idScheme: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of idScheme.matchAll(/\b(\d{2})\s+([NS][EW])\b/g)) {
    if (m[1] && m[2]) out.set(m[1], m[2]);
  }
  return out;
}

/** "101" -> ["01"], "101+102" -> ["01","02"] (last two digits of each position code). */
export function positionCodes(position: string): string[] {
  return position.split("+").map((p) => p.trim().slice(-2));
}

export function buildIndex(raw: RawRegister): AmayaIndex {
  const cornerByCode = parseCornerCodes(raw._meta.id_scheme);
  const units: UnitInfo[] = raw.units.map((u) => {
    const levels = [...u.levels].sort((a, b) => a - b);
    const primaryLevel = levels[0];
    if (primaryLevel === undefined) throw new Error(`unit ${u.id} has no levels`);
    return {
      id: u.id,
      tower: u.tower,
      type: u.unit_type,
      levels,
      primaryLevel,
      position: u.position,
      corners: positionCodes(u.position).map((c) => cornerByCode.get(c) ?? "?"),
      selection: u.selection,
      selectionReason: u.selection_reason,
      conf: u.conf,
      raw: u,
    };
  });
  const unitById = new Map(units.map((u) => [u.id, u]));
  if (unitById.size !== units.length) throw new Error("duplicate unit ids in register");

  const levelNums = Object.keys(raw.level_maps.plans).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const towerIds = [...new Set(units.map((u) => u.tower))].sort() as TowerId[];
  const floors = new Map<string, FloorInfo>();
  const key = (t: TowerId, l: number) => `${t}:${l}`;
  for (const t of towerIds) {
    for (const l of levelNums) {
      const levelType = raw.level_maps.plans[String(l)];
      if (levelType) floors.set(key(t, l), { tower: t, level: l, levelType, unitIds: [] });
    }
  }
  for (const u of units) {
    for (const l of u.levels) floors.get(key(u.tower, l))?.unitIds.push(u.id);
  }
  for (const f of floors.values()) f.unitIds.sort();

  return {
    meta: raw._meta,
    towers: towerIds.map((id) => ({ id, levels: levelNums })),
    units,
    unitById,
    floor: (t, l) => floors.get(key(t, l)),
    floorsOf: (t) => levelNums.map((l) => floors.get(key(t, l))).filter((f): f is FloorInfo => !!f),
    cornerByCode,
    levelMaps: raw.level_maps,
    counts: { total: raw.counts.total, byType: raw.counts.by_type, bySelection: raw.counts.by_selection },
    media: readTypeMedia(raw.media_by_type),
  };
}

/** Fetch the register from the static export (same origin, no external request). */
export async function loadRegister(url = "/data/amaya_units.json", fetchFn: typeof fetch = fetch): Promise<AmayaIndex> {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`register load failed: ${res.status}`);
  return buildIndex((await res.json()) as RawRegister);
}
