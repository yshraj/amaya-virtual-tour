/*
 * Selection outlines traced from the exact ID-mask pixels (fix phase, BUG-01 / BUG-02 / BUG-05).
 *
 * The highlight used to be the axis-aligned bounding box of every pixel of a group. A bounding box can never be an L, it swallows the
 * neighbouring tower on oblique views, and a few detached pixels widen it. This module returns the real boundary instead:
 *   1. the group's pixels are cut out of the mask (rows and columns outside their extent are never read),
 *   2. detached specks (under a small share of the largest piece) are dropped,
 *   3. 1 px cracks are closed and enclosed holes (mullions, balcony rails inside a home) are filled,
 *   4. the outer boundary of every remaining piece is walked along pixel edges,
 *   5. the stair-steps of a skewed edge are simplified to straight segments (Douglas-Peucker, a tolerance of about a pixel).
 * Pure functions, no DOM; picking never uses this (it reads the mask directly).
 */
export type Pt = [number, number];
export interface Outline { pts: Pt[]; area: number }

export interface TraceOptions {
  /** Pieces smaller than this share of the largest piece are dropped (default 0.04), and never below `minPx`. */
  minShare?: number;
  minPx?: number;
  /** Douglas-Peucker tolerance in mask pixels (default 1.4). */
  tolerance?: number;
}

/** Polygon area (shoelace, absolute). */
export function polyArea(p: readonly Pt[]): number {
  let a = 0;
  for (let i = 0, n = p.length; i < n; i++) { const [x0, y0] = p[i]!, [x1, y1] = p[(i + 1) % n]!; a += x0 * y1 - x1 * y0; }
  return Math.abs(a) / 2;
}

function simplify(ring: Pt[], eps: number): Pt[] {
  const n = ring.length;
  if (n <= 4) return ring;
  // split the ring at its two farthest-apart points so each half is an open polyline
  let a = 0, b = 0, best = -1;
  for (let i = 0; i < n; i += Math.max(1, (n / 64) | 0)) for (let j = i + 1; j < n; j += Math.max(1, (n / 64) | 0)) {
    const d = (ring[i]![0] - ring[j]![0]) ** 2 + (ring[i]![1] - ring[j]![1]) ** 2;
    if (d > best) { best = d; a = i; b = j; }
  }
  const half = (from: number, to: number): Pt[] => { const out: Pt[] = []; for (let k = from; ; k = (k + 1) % n) { out.push(ring[k]!); if (k === to) break; } return out; };
  const dp = (pts: Pt[]): Pt[] => {
    if (pts.length < 3) return pts;
    const [x0, y0] = pts[0]!, [x1, y1] = pts[pts.length - 1]!;
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    let idx = -1, far = eps;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs(dy * pts[i]![0] - dx * pts[i]![1] + x1 * y0 - y1 * x0) / len;
      if (d > far) { far = d; idx = i; }
    }
    if (idx < 0) return [pts[0]!, pts[pts.length - 1]!];
    return [...dp(pts.slice(0, idx + 1)).slice(0, -1), ...dp(pts.slice(idx))];
  };
  const h1 = dp(half(a, b)), h2 = dp(half(b, a));
  return [...h1.slice(0, -1), ...h2.slice(0, -1)];
}

/**
 * Trace the outer outline(s) of the pixels for which `member(slot)` is true.
 * `slot` is the mask's per-pixel slot array (row-major, `width` wide). Coordinates are mask pixels (pixel corners), y down.
 */
export function traceOutlines(width: number, height: number, slot: ArrayLike<number>, member: (slot: number) => boolean, opt: TraceOptions = {}): Outline[] {
  const minShare = opt.minShare ?? 0.04, minPx = opt.minPx ?? 12, eps = opt.tolerance ?? 1.4;
  // extent of the group, with a 2 px margin for the closing step
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  const lut = new Map<number, boolean>();
  const isM = (s: number) => { let v = lut.get(s); if (v === undefined) { v = s !== 0 && member(s); lut.set(s, v); } return v; };
  for (let i = 0; i < slot.length; i++) {
    const s = slot[i]!;
    if (s === 0 || !isM(s)) continue;
    const x = i % width, y = (i / width) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return [];
  const M = 2, w = x1 - x0 + 1 + 2 * M, h = y1 - y0 + 1 + 2 * M;
  const g = new Uint8Array(w * h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (isM(slot[y * width + x]!)) g[(y - y0 + M) * w + (x - x0 + M)] = 1;

  // 2. pieces (4-connected), keep the large ones
  const label = new Int32Array(w * h), areas: number[] = [0];
  const stack: number[] = [];
  for (let i = 0; i < g.length; i++) {
    if (!g[i] || label[i]) continue;
    const id = areas.length; let n = 0; stack.push(i); label[i] = id;
    while (stack.length) {
      const p = stack.pop()!; n++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && g[p - 1] && !label[p - 1]) { label[p - 1] = id; stack.push(p - 1); }
      if (x < w - 1 && g[p + 1] && !label[p + 1]) { label[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && g[p - w] && !label[p - w]) { label[p - w] = id; stack.push(p - w); }
      if (y < h - 1 && g[p + w] && !label[p + w]) { label[p + w] = id; stack.push(p + w); }
    }
    areas.push(n);
  }
  const biggest = Math.max(...areas.slice(1));
  const keep = new Uint8Array(areas.length);
  for (let id = 1; id < areas.length; id++) keep[id] = areas[id]! >= Math.max(minPx, biggest * minShare) ? 1 : 0;
  const b = new Uint8Array(w * h);
  for (let i = 0; i < b.length; i++) b[i] = keep[label[i]!] ? 1 : 0;

  // 3. close 1 px cracks (dilate then erode), then fill enclosed holes
  const dil = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    dil[p] = (b[p] || b[p - 1] || b[p + 1] || b[p - w] || b[p + w] || b[p - w - 1] || b[p - w + 1] || b[p + w - 1] || b[p + w + 1]) ? 1 : 0;
  }
  const clo = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    clo[p] = (dil[p] && dil[p - 1] && dil[p + 1] && dil[p - w] && dil[p + w] && dil[p - w - 1] && dil[p - w + 1] && dil[p + w - 1] && dil[p + w + 1]) ? 1 : 0;
  }
  for (let i = 0; i < clo.length; i++) if (b[i]) clo[i] = 1;     // closing never removes a pixel
  const out = new Uint8Array(w * h);                             // background reachable from the border
  stack.length = 0;
  for (let x = 0; x < w; x++) { stack.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { stack.push(y * w, y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop()!;
    if (out[p] || clo[p]) continue;
    out[p] = 1;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) stack.push(p - 1); if (x < w - 1) stack.push(p + 1); if (y > 0) stack.push(p - w); if (y < h - 1) stack.push(p + w);
  }
  const f = new Uint8Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = out[i] ? 0 : 1;      // foreground = everything not outside

  // 4. outer boundary edges, foreground on the right (clockwise on screen), then walk the loops
  const key = (x: number, y: number) => y * (w + 1) + x;
  const next = new Map<number, number[]>();                       // vertex -> end vertices of its outgoing edges
  const add = (ax: number, ay: number, bx: number, by: number) => { const k = key(ax, ay); const l = next.get(k); if (l) l.push(key(bx, by)); else next.set(k, [key(bx, by)]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!f[y * w + x]) continue;
    if (y === 0 || !f[(y - 1) * w + x]) add(x, y, x + 1, y);
    if (x === w - 1 || !f[y * w + x + 1]) add(x + 1, y, x + 1, y + 1);
    if (y === h - 1 || !f[(y + 1) * w + x]) add(x + 1, y + 1, x, y + 1);
    if (x === 0 || !f[y * w + x - 1]) add(x, y + 1, x, y);
  }
  const res: Outline[] = [];
  for (const [start] of next) {
    while ((next.get(start)?.length ?? 0) > 0) {
      const ring: Pt[] = []; let cur = start;
      for (let guard = 0; guard < 4_000_000; guard++) {
        const l = next.get(cur); if (!l || !l.length) break;
        const nx = l.pop()!;
        ring.push([(cur % (w + 1)) + x0 - M, ((cur / (w + 1)) | 0) + y0 - M]);
        cur = nx; if (cur === start) break;
      }
      if (ring.length < 4) continue;
      // drop collinear runs, then simplify the staircase
      const thin: Pt[] = [];
      for (let i = 0; i < ring.length; i++) {
        const p = ring[(i + ring.length - 1) % ring.length]!, c = ring[i]!, q = ring[(i + 1) % ring.length]!;
        if ((c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]) !== 0) thin.push(c);
      }
      const pts = simplify(thin.length >= 3 ? thin : ring, eps);
      if (pts.length >= 3) res.push({ pts, area: polyArea(pts) });
    }
  }
  return res.sort((a, b2) => b2.area - a.area);
}
