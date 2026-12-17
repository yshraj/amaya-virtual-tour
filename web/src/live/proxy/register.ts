/*
 * Unit register helpers (pure). ID scheme from data/amaya_units.json _meta.id_scheme:
 *   <tower>-<LL><pp> (pp = 01 SE, 02 SW, 03 NW, 04 NE); duplex keyed on its lower level; sky villa <tower>-30S / -30N.
 * Selection rule (_meta.selection_rule): confirmed = selectable; provisional = shown but flagged; excluded = not selectable.
 * Footprint areas are NOT carpet areas and are never shown as such.
 */

export type Selection = "confirmed" | "provisional" | "excluded";
export type Tower = "A" | "B" | "C";

export interface ParsedId {
  tower: Tower;
  level: number;
  /** Plan position within the level (01..04) or the sky villa suffix (S / N). */
  position: string;
  skyVilla: boolean;
}

const RE_UNIT = /^([ABC])-(\d{2})(\d{2})$/;
const RE_SKY = /^([ABC])-(\d{2})([SN])$/;

export function parseUnitId(id: string): ParsedId | null {
  const a = RE_UNIT.exec(id);
  if (a) return { tower: a[1] as Tower, level: Number(a[2]), position: a[3]!, skyVilla: false };
  const b = RE_SKY.exec(id);
  if (b) return { tower: b[1] as Tower, level: Number(b[2]), position: b[3]!, skyVilla: true };
  return null;
}

export function floorOf(id: string): number | null {
  return parseUnitId(id)?.level ?? null;
}

export function isSelectable(sel: Selection | string | undefined): boolean {
  return sel !== "excluded";
}

export function isFlagged(sel: Selection | string | undefined): boolean {
  return sel === "provisional";
}

/** Plain copy for a home's selection status. Never claims availability. */
export function statusCopy(sel: Selection | string | undefined): string {
  switch (sel) {
    case "provisional":
      return "Shown for reference. To be confirmed.";
    case "excluded":
      return "Not selectable yet.";
    default:
      return "Shown on the plans.";
  }
}

export const TYPE_LABEL: Record<string, string> = {
  "3BHK": "3 bedroom",
  DUPLEX: "Duplex",
  SKYVILLA: "Sky villa",
};

export function typeLabel(t: string | undefined): string {
  if (!t) return "Home type not in the register";
  return TYPE_LABEL[t] ?? t;
}
