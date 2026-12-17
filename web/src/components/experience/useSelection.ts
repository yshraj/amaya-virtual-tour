"use client";

import { useMemo, useState } from "react";
import { isSelectable, selectionNote } from "@/lib/data/rules";
import type { UnitInfo } from "@/lib/data/register";
import type { AmayaData } from "@/lib/data/useAmaya";
import type { IdMask } from "@/lib/hero/idMask";
import type { Selection, TowerId } from "@/lib/state/store";

/**
 * Selection in the exterior view: the chosen unit and its floor, the highlight sets (the floor under the cursor and the chosen floor),
 * where each tower sits across the still, and the selection actions.
 * A locked home (configuration being confirmed) is not selected: it sets the tower and floor and shows its reason inline
 * (lockNote), with no toast (ux/02 §2.4). The note shows only while the buyer stays on that tower and floor.
 */
export function useSelection(a: {
  idx: AmayaData["idx"] | null; sel: Selection; set: (p: Partial<Selection>) => void;
  hoverFloor: number | null; mask: IdMask | null;
}) {
  const { idx, sel, set, hoverFloor, mask } = a;
  const tower = sel.tower, floor = sel.floor;
  const unit = sel.unit && idx ? idx.unitById.get(sel.unit) ?? null : null;
  const [lock, setLock] = useState<{ id: string; tower: TowerId; floor: number } | null>(null);
  const lockNote = lock && lock.tower === tower && lock.floor === floor && !sel.unit && idx
    ? selectionNote(idx.unitById.get(lock.id)!) : null;
  const floorUnits = useMemo(() => new Set(tower && floor !== null && idx ? idx.floor(tower, floor)?.unitIds ?? [] : []), [idx, tower, floor]);
  const hoverFloorUnits = useMemo(() => new Set(tower && hoverFloor !== null && idx ? idx.floor(tower, hoverFloor)?.unitIds ?? [] : []), [idx, tower, hoverFloor]);
  // Where each tower sits across the still (0 = left edge, 1 = right edge), from the pick mask.
  const towerX = useMemo(() => {
    const out = new Map<string, number>();
    if (!mask) return out;
    const sum = new Map<string, [number, number]>();
    for (let i = 0; i < mask.slot.length; i += 7) {
      const s = mask.slot[i]!; if (!s) continue;
      const t = mask.towerOf(s); if (!t) continue;
      const a = sum.get(t) ?? [0, 0]; a[0] += i % mask.width; a[1]++; sum.set(t, a);
    }
    for (const [t, [x, n]] of sum) out.set(t, x / n / mask.width);
    return out;
  }, [mask]);
  const selectTower = (t: TowerId | null) => { setLock(null); set({ tower: t, floor: null, unit: null }); };
  const selectFloor = (l: number | null) => { setLock(null); set({ floor: l, unit: null }); };
  const selectHome = (u: UnitInfo) => {
    if (!isSelectable(u)) {
      setLock({ id: u.id, tower: u.tower, floor: u.primaryLevel });
      set({ tower: u.tower, floor: u.primaryLevel, unit: null });
      return;
    }
    setLock(null);
    set({ tower: u.tower, floor: floor !== null && u.levels.includes(floor) ? floor : u.primaryLevel, unit: u.id });
  };
  return { unit, floorUnits, hoverFloorUnits, towerX, lockNote, selectTower, selectFloor, selectHome };
}
