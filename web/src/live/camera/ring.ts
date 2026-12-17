/*
 * Ring field: maps an azimuth (degrees) to ring frames through the eased azimuth table (P1).
 * The frames are not uniform in azimuth, so every lookup goes through the table. Pure; no DOM.
 */

export interface RingFrame { i: number; file: string; az: number }
export interface RingStop { id: string; azimuth: number }
export interface RingSet {
  frameSize: [number, number];
  stops: RingStop[];
  frames: RingFrame[];
}
export interface RingTable { schema: string; sets: Record<"L" | "P", RingSet> }

/** Fractional position in the ring: frames a and b (b wraps after the last frame) blended by t in [0,1). */
export interface RingPos { a: number; b: number; t: number }

export class Ring {
  readonly az: Float64Array;
  readonly n: number;
  constructor(readonly set: RingSet) {
    this.n = set.frames.length;
    this.az = Float64Array.from(set.frames.map((f) => f.az));
  }

  /** Azimuth of frame index i (frame n wraps to 360). */
  azOf(i: number): number {
    return i >= this.n ? 360 : this.az[i] ?? 0;
  }

  /** Find the frames that bracket azimuth theta. Binary search over the table. */
  position(theta: number): RingPos {
    const th = ((theta % 360) + 360) % 360;
    let lo = 0, hi = this.n - 1;
    if (th < this.az[0]!) return { a: this.n - 1, b: 0, t: 0 };
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.az[mid]! <= th) lo = mid; else hi = mid - 1;
    }
    const a = lo;
    const b = a + 1 >= this.n ? 0 : a + 1;
    const aAz = this.az[a]!;
    const bAz = b === 0 ? 360 : this.az[b]!;
    const span = bAz - aAz;
    const t = span > 0 ? (th - aAz) / span : 0;
    return { a, b, t: Math.min(0.999999, Math.max(0, t)) };
  }

  /**
   * Bracket with loaded frames: the nearest loaded frames before and after theta (wrap aware).
   * Used to fill gaps while frames stream in: a missing frame is replaced by a crossfade of its loaded neighbours.
   */
  bracketLoaded(theta: number, loaded: (i: number) => boolean): RingPos | null {
    const p = this.position(theta);
    if (loaded(p.a) && loaded(p.b)) return p;
    let below = -1;
    for (let k = 0; k < this.n; k++) {
      const i = (p.a - k + this.n) % this.n;
      if (loaded(i)) { below = i; break; }
    }
    let above = -1;
    for (let k = 0; k < this.n; k++) {
      const i = (p.b + k) % this.n;
      if (loaded(i)) { above = i; break; }
    }
    if (below < 0 || above < 0) return null;
    const th = ((theta % 360) + 360) % 360;
    const aAz = this.azOf(below);
    const bAz = above === below ? aAz : this.azOf(above);
    const forward = (x: number) => ((x - aAz) % 360 + 360) % 360;
    const span = forward(bAz) || 360;
    const t = above === below ? 0 : Math.min(0.999999, Math.max(0, forward(th) / span));
    return { a: below, b: above, t };
  }

  /**
   * Progressive order: first a coarse set of frames evenly spaced in azimuth (about every 11.8 degrees),
   * then the rest by distance from the hero angle (0 degrees), so the ring is usable early.
   */
  loadOrder(coarseCount = 31): number[] {
    const picked = new Set<number>();
    const order: number[] = [];
    for (let k = 0; k < coarseCount; k++) {
      const target = (360 * k) / coarseCount;
      let best = 0, bestD = Infinity;
      for (let i = 0; i < this.n; i++) {
        const d = Math.abs(((this.az[i]! - target + 540) % 360) - 180);
        if (d < bestD) { bestD = d; best = i; }
      }
      if (!picked.has(best)) { picked.add(best); order.push(best); }
    }
    const rest: number[] = [];
    for (let i = 0; i < this.n; i++) if (!picked.has(i)) rest.push(i);
    rest.sort((x, y) => {
      const dx = Math.min(this.az[x]!, 360 - this.az[x]!);
      const dy = Math.min(this.az[y]!, 360 - this.az[y]!);
      return dx - dy;
    });
    return order.concat(rest);
  }
}
