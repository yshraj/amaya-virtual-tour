import type { IdMask } from "@/lib/hero/idMask";

/*
 * The level datum (docs/amaya-next-phase/04_CONTROLS_UI.md §4.3): a rail beside the chosen tower with one tick per floor,
 * registered to the real floors in the image. The floor heights come from the pick mask itself: every single-level home of the
 * tower gives the rows its floor occupies on screen. Floors with nothing visible (duplex levels, whose homes span two floors, or a
 * floor hidden behind a neighbour) are interpolated between their measured neighbours, so the ticks stay evenly registered.
 */

export interface DatumBand { level: number; y: number; measured: boolean }
export interface DatumGeom {
  /** One entry per level of the tower, top floor first, y in mask pixels (centre of the floor). */
  bands: DatumBand[];
  /** Horizontal extent of the tower in mask pixels (the rail sits just outside it). */
  x0: number;
  x1: number;
}

const cache = new WeakMap<IdMask, Map<string, DatumGeom | null>>();

/**
 * Floor centres for one tower. `levelsOf(home)` gives the levels a home occupies (only homes on one level are measured);
 * `levels` lists every level of the tower. Sampled every 2nd pixel; cached per mask and tower.
 */
export function datumFor(mask: IdMask, tower: string, levels: number[], levelsOf: (home: string) => number[] | undefined): DatumGeom | null {
  let m = cache.get(mask);
  if (!m) { m = new Map(); cache.set(mask, m); }
  const key = `${tower}|${levels.length}`;
  if (m.has(key)) return m.get(key)!;
  const { width: w, height: h, slot } = mask;
  const lvOfSlot = new Int16Array(mask.homes + 1).fill(-1);
  for (let s = 1; s <= mask.homes; s++) {
    const id = mask.homeOf(s);
    if (!id || mask.towerOf(s) !== tower) continue;
    const lv = levelsOf(id);
    lvOfSlot[s] = lv && lv.length === 1 ? lv[0]! : -2;              // -2: this tower, but spans two floors
  }
  const sum = new Map<number, [number, number]>();
  let x0 = w, x1 = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const s = slot[y * w + x]!;
    if (!s || mask.towerOf(s) !== tower) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    const lv = s <= mask.homes ? lvOfSlot[s]! : -1;
    if (lv < 0) continue;
    const a = sum.get(lv) ?? [0, 0]; a[0] += y; a[1]++; sum.set(lv, a);
  }
  // A floor counts as measured only with enough pixels to place its centre reliably.
  const meas = [...sum].filter(([, [, n]]) => n >= 6).map(([lv, [t, n]]) => [lv, t / n] as [number, number]).sort((a, b) => a[0] - b[0]);
  if (meas.length < 2 || x1 < 0) { m.set(key, null); return null; }
  const at = (lv: number): number => {
    let i = meas.findIndex(([l]) => l >= lv);
    if (i < 0) i = meas.length - 1; if (i === 0) i = 1;            // extrapolate from the nearest pair at either end
    const [la, ya] = meas[i - 1]!, [lb, yb] = meas[i]!;
    return ya + ((yb - ya) * (lv - la)) / (lb - la);
  };
  const have = new Set(meas.map(([l]) => l));
  const bands = [...levels].sort((a, b) => b - a).map((level) => ({ level, y: at(level), measured: have.has(level) }));
  const g = { bands, x0, x1: x1 + 2 };
  m.set(key, g);
  return g;
}

/** The level nearest a y (mask pixels). */
export function levelAt(g: DatumGeom, y: number): number {
  let best = g.bands[0]!, d = Infinity;
  for (const b of g.bands) { const e = Math.abs(b.y - y); if (e < d) { d = e; best = b; } }
  return best.level;
}
