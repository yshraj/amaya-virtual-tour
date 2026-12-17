/*
 * Tile selection and the texture budget (pure). The pyramid per node: p2k always, p4k when it exists, 512-px tiles of the 8K master
 * only where the screen needs more texels than p4k gives. Desktop caps the tile LRU at 96, phones at 24; mobile never uses tiles.
 */
import { DEG, wrapDeg } from "./geometry";

export type Level = "p2k" | "p4k" | "tiles";
/** `maxTexture`: the GPU's largest texture side (renderer.capabilities.maxTextureSize); the 4096-wide p4k level needs 4096. */
export interface LevelInfo { hasP4k: boolean; hasTiles: boolean; w: number; maxTexture?: number }

/** Texels per radian across the full 360 degrees at a given image width. */
export const texelsPerRad = (width: number) => width / (2 * Math.PI);

/**
 * The level whose texel density matches the screen: `needPerRad` = viewport height in device pixels per radian of the vertical field
 * of view. The first level that gives at least 90% of that is chosen; if none does, the finest allowed one.
 */
export function chooseLevel(info: LevelInfo, vfovDeg: number, viewportHeightPx: number, dpr: number, mobile: boolean): Level {
  const need = (viewportHeightPx * Math.max(1, dpr)) / (vfovDeg * DEG);
  const options: { level: Level; width: number }[] = [{ level: "p2k", width: 2048 }];
  // WP-X1: a GPU whose largest texture is under 4096 px (some older phones) never gets the p4k level; the 512-px tiles stay within any limit
  if (info.hasP4k && (info.maxTexture ?? 8192) >= 4096) options.push({ level: "p4k", width: 4096 });
  if (info.hasTiles && !mobile) options.push({ level: "tiles", width: info.w });
  for (const o of options) if (texelsPerRad(o.width) >= need * 0.9) return o.level;
  return options[options.length - 1]!.level;
}

/** Tiles whose centre lies within the view (plus the tile's own half size). Sorted: nearest to the view centre first. */
export function visibleTiles(rows: number, cols: number, lonDeg: number, latDeg: number, vfovDeg: number, aspect: number): { r: number; c: number }[] {
  const halfD = Math.atan(Math.tan((vfovDeg * DEG) / 2) * Math.hypot(aspect, 1));
  const tileHalf = Math.max(Math.PI / cols, Math.PI / rows) / 2 * 1.15;
  const limit = halfD + tileHalf;
  const cl = Math.cos(latDeg * DEG), sl = Math.sin(latDeg * DEG);
  const out: { r: number; c: number; d: number }[] = [];
  for (let r = 0; r < rows; r++) {
    const lat = (0.5 - (r + 0.5) / rows) * 180;
    for (let c = 0; c < cols; c++) {
      const lon = ((c + 0.5) / cols - 0.5) * 360;
      const dLon = wrapDeg(lon - lonDeg) * DEG;
      // angle between the two directions (great circle)
      const cosA = sl * Math.sin(lat * DEG) + cl * Math.cos(lat * DEG) * Math.cos(dLon);
      const ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
      if (ang <= limit) out.push({ r, c, d: ang });
    }
  }
  return out.sort((a, b) => a.d - b.d).map(({ r, c }) => ({ r, c }));
}

/** A least-recently-used cache with a size limit; values that are still in use are never evicted, and `dispose` runs on eviction. */
export class Lru<K, V> {
  private map = new Map<K, V>();
  constructor(public readonly max: number, private dispose: (v: V) => void, private inUse: (v: V) => boolean = () => false) {}
  get size() { return this.map.size; }
  has(k: K) { return this.map.has(k); }
  peek(k: K) { return this.map.get(k); }
  touch(k: K): V | undefined {
    const v = this.map.get(k);
    if (v !== undefined) { this.map.delete(k); this.map.set(k, v); }
    return v;
  }
  set(k: K, v: V) {
    this.map.delete(k);
    this.map.set(k, v);
    this.trim(k);
  }
  delete(k: K) { const v = this.map.get(k); if (v !== undefined) { this.map.delete(k); this.dispose(v); } }
  keys() { return [...this.map.keys()]; }
  /** Evicts the least recently used entries until the size is within the limit; entries in use are skipped. */
  trim(keep?: K) {
    if (this.map.size <= this.max) return;
    for (const [k, v] of this.map) {
      if (this.map.size <= this.max) break;
      if (k === keep || this.inUse(v)) continue;
      this.map.delete(k);
      this.dispose(v);
    }
  }
  clear() { for (const v of this.map.values()) this.dispose(v); this.map.clear(); }
}

/** Texture budget by device class (spec: desktop <= 96 tiles, phone <= 24). */
export const tileBudget = (mobile: boolean) => (mobile ? 24 : 96);
