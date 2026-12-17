/*
 * Live 3D interior (POC): collision and navigation on a 2D plan, in the Blender frame (local metres, +x east, +y north).
 * The obstacles are the scene's own wall boxes, door leaves and furniture (public/live3d/nav.json, built from the source scene);
 * door gaps are real gaps between wall boxes. A walker is a circle of radius R. Pure functions, no three.js, no DOM: tested in node.
 */
export type Pt = [number, number];
export interface NavObstacle { n: string; z0: number; z1: number; hull: Pt[] }
export interface NavRoom { id: string; rect: [number, number, number, number] }
export interface NavNode { id: string; xy: Pt }
export interface Nav { eye_m: number; rooms: NavRoom[]; nodes: NavNode[]; aliases: Record<string, string>; graph: [string, string][]; obstacles: NavObstacle[] }

export const WALK_R = 0.22;            // body radius (m)
const PAD = 0.5;                       // safety box around the rooms

export interface Poly { n: string; h: Pt[]; x0: number; y0: number; x1: number; y1: number }
export interface World { polys: Poly[]; rooms: NavRoom[]; bx0: number; by0: number; bx1: number; by1: number }

export function buildWorld(nav: Nav): World {
  const polys: Poly[] = nav.obstacles.map((o) => {
    const xs = o.hull.map((p) => p[0]), ys = o.hull.map((p) => p[1]);
    return { n: o.n, h: o.hull, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  });
  const rx = nav.rooms.flatMap((r) => [r.rect[0], r.rect[2]]), ry = nav.rooms.flatMap((r) => [r.rect[1], r.rect[3]]);
  return { polys, rooms: nav.rooms, bx0: Math.min(...rx) - PAD, by0: Math.min(...ry) - PAD, bx1: Math.max(...rx) + PAD, by1: Math.max(...ry) + PAD };
}

/** Safety limit only: the home's own walls, glazing and balcony rails close the plan (verified by flood fill in the tests), so the walkable
 *  area is "everything the obstacles leave free". This box just keeps a stray position from ever leaving the model. */
export function inRooms(w: World, x: number, y: number): boolean {
  return x >= w.bx0 && x <= w.bx1 && y >= w.by0 && y <= w.by1;
}
export const ROOM_GAP = 0.1;
/** The room whose rectangle holds the point (the first one listed: ids may repeat for L-shaped rooms). The rectangles stop at the walls, so a doorway strip (a wall's thickness, up to
 *  0.16 m, e.g. the Toilet 2 door at y 3.63..3.68 or the glazing line at x 4.27..4.32) is in none of them: there the NEAREST rectangle within ROOM_GAP (10 cm) answers, so the walker is never "nowhere" on
 *  the floor. A point further than that from every rectangle (inside a wall, outside the home) is still null. */
export function roomAt(w: World, x: number, y: number): string | null {
  for (const r of w.rooms) if (x >= r.rect[0] && x <= r.rect[2] && y >= r.rect[1] && y <= r.rect[3]) return r.id;
  let best: string | null = null, bd = ROOM_GAP;
  for (const r of w.rooms) {
    const d = Math.max(r.rect[0] - x, x - r.rect[2], r.rect[1] - y, y - r.rect[3]);   // L-infinity distance outside the rectangle (positive here)
    if (d <= bd) { bd = d; best = r.id; }
  }
  return best;
}

/** Closest point on a convex CCW polygon to p; `inside` when p is within it. */
function closest(h: Pt[], px: number, py: number): { cx: number; cy: number; d: number; inside: boolean } {
  let best = Infinity, cx = 0, cy = 0, inside = true;
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!;
    const ex = b[0] - a[0], ey = b[1] - a[1];
    if (ex * (py - a[1]) - ey * (px - a[0]) < 0) inside = false;       // right of an edge of a CCW polygon: outside
    const t = Math.max(0, Math.min(1, ((px - a[0]) * ex + (py - a[1]) * ey) / (ex * ex + ey * ey || 1)));
    const qx = a[0] + t * ex, qy = a[1] + t * ey, d = Math.hypot(px - qx, py - qy);
    if (d < best) { best = d; cx = qx; cy = qy; }
  }
  return { cx, cy, d: best, inside };
}

/** Signed clearance of a circle at (x, y): smallest distance to any obstacle (negative = inside one). */
export function clearance(w: World, x: number, y: number): number {
  let m = Infinity;
  for (const p of w.polys) {
    if (x < p.x0 - 3 || x > p.x1 + 3 || y < p.y0 - 3 || y > p.y1 + 3) continue;
    const c = closest(p.h, x, y);
    m = Math.min(m, c.inside ? -c.d : c.d);
  }
  return m;
}

/** Push a circle out of every obstacle it overlaps (a few passes settle corners). */
export function pushOut(w: World, x: number, y: number, r = WALK_R): Pt {
  for (let pass = 0; pass < 8; pass++) {
    let moved = false;
    for (const p of w.polys) {
      if (x < p.x0 - r || x > p.x1 + r || y < p.y0 - r || y > p.y1 + r) continue;
      const c = closest(p.h, x, y);
      if (c.inside) {                                              // centre inside: leave through the nearest edge
        let bestD = Infinity, nx = 0, ny = 0;
        for (let i = 0; i < p.h.length; i++) {
          const a = p.h[i]!, b = p.h[(i + 1) % p.h.length]!;
          const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1;
          const dist = (ex * (y - a[1]) - ey * (x - a[0])) / L;     // >= 0 inside
          if (dist < bestD) { bestD = dist; nx = ey / L; ny = -ex / L; }
        }
        x += nx * (bestD + r); y += ny * (bestD + r); moved = true;
      } else if (c.d < r) {
        const k = (r - c.d) / (c.d || 1);
        x += (x - c.cx) * k; y += (y - c.cy) * k; moved = true;
      }
    }
    if (!moved) break;
  }
  return [x, y];
}

/** Move a circle from `a` towards `b`, sliding along obstacles and staying inside the home. Sub-stepped so a fast move cannot tunnel. */
export function moveCircle(w: World, ax: number, ay: number, bx: number, by: number, r = WALK_R): Pt {
  const dx = bx - ax, dy = by - ay, steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (r * 0.4)));
  let x = ax, y = ay;
  for (let i = 1; i <= steps; i++) {
    const tx = x + dx / steps, ty = y + dy / steps;                // each sub-step starts from where the walker actually is (no tunnelling)
    let [nx, ny] = pushOut(w, tx, ty, r);
    if (!inRooms(w, nx, ny)) {                                     // outside the safety box: try each axis alone
      const [px, py] = pushOut(w, tx, y, r), [qx, qy] = pushOut(w, x, ty, r);
      if (inRooms(w, px, py)) { nx = px; ny = py; } else if (inRooms(w, qx, qy)) { nx = qx; ny = qy; } else { nx = x; ny = y; }
    }
    if (clearance(w, nx, ny) < r - 0.02) { nx = x; ny = y; }        // a tight corner the push-out could not settle: stay where we were (always a valid spot)
    x = nx; y = ny;
  }
  return [x, y];
}

// ------------------------------------------------------------------ route finding (grid A*, 5 cm cells)
export interface Grid { x0: number; y0: number; cell: number; nx: number; ny: number; free: Uint8Array }
export function buildGrid(w: World, r = WALK_R + 0.03, cell = 0.05): Grid {
  const nx = Math.ceil((w.bx1 - w.bx0) / cell), ny = Math.ceil((w.by1 - w.by0) / cell);
  const free = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) free[j * nx + i] = inRooms(w, w.bx0 + (i + 0.5) * cell, w.by0 + (j + 0.5) * cell) ? 1 : 0;
  for (const p of w.polys) {
    const i0 = Math.max(0, Math.floor((p.x0 - r - w.bx0) / cell)), i1 = Math.min(nx - 1, Math.ceil((p.x1 + r - w.bx0) / cell));
    const j0 = Math.max(0, Math.floor((p.y0 - r - w.by0) / cell)), j1 = Math.min(ny - 1, Math.ceil((p.y1 + r - w.by0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = w.bx0 + (i + 0.5) * cell, py = w.by0 + (j + 0.5) * cell, c = closest(p.h, px, py);
      if (c.inside || c.d < r) free[j * nx + i] = 0;
    }
  }
  return { x0: w.bx0, y0: w.by0, cell, nx, ny, free };
}
const cellOf = (g: Grid, x: number, y: number): [number, number] => [Math.floor((x - g.x0) / g.cell), Math.floor((y - g.y0) / g.cell)];
const isFree = (g: Grid, i: number, j: number) => i >= 0 && j >= 0 && i < g.nx && j < g.ny && g.free[j * g.nx + i] === 1;
function los(g: Grid, a: Pt, b: Pt): boolean {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (g.cell * 0.5));
  for (let k = 0; k <= n; k++) { const [i, j] = cellOf(g, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n); if (!isFree(g, i, j)) return false; }
  return true;
}
/** Nearest free cell to a point (for a click that lands on furniture). */
export function snapFree(g: Grid, x: number, y: number, maxR = 0.6): Pt | null {
  const [ci, cj] = cellOf(g, x, y); const R = Math.ceil(maxR / g.cell);
  let best: Pt | null = null, bd = Infinity;
  for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) if (isFree(g, ci + di, cj + dj)) { const d = di * di + dj * dj; if (d < bd) { bd = d; best = [g.x0 + (ci + di + 0.5) * g.cell, g.y0 + (cj + dj + 0.5) * g.cell]; } }
  return best;
}
export function findPath(g: Grid, a: Pt, b: Pt): Pt[] | null {
  const s = snapFree(g, a[0], a[1]), t = snapFree(g, b[0], b[1]); if (!s || !t) return null;
  const [si, sj] = cellOf(g, s[0], s[1]), [ti, tj] = cellOf(g, t[0], t[1]);
  const N = g.nx * g.ny, gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap: [number, number][] = []; const push = (f: number, id: number) => { heap.push([f, id]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p]![0] <= heap[c]![0]) break; [heap[p], heap[c]] = [heap[c]!, heap[p]!]; c = p; } };
  const pop = () => { const top = heap[0]!; const last = heap.pop()!; if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l; if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c]!, heap[m]!]; c = m; } } return top; };
  const sid = sj * g.nx + si, tid = tj * g.nx + ti; gs[sid] = 0; push(0, sid);
  const h = (i: number, j: number) => Math.hypot(i - ti, j - tj);
  while (heap.length) {
    const [, id] = pop(); if (closed[id]) continue; closed[id] = 1; if (id === tid) break;
    const i = id % g.nx, j = (id / g.nx) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const ni = i + di, nj = j + dj; if (!isFree(g, ni, nj)) continue;
      if (di && dj && (!isFree(g, i + di, j) || !isFree(g, i, j + dj))) continue;       // no cutting corners
      const nid = nj * g.nx + ni, ng = gs[id]! + (di && dj ? 1.4142 : 1);
      if (ng < gs[nid]!) { gs[nid] = ng; from[nid] = id; push(ng + h(ni, nj), nid); }
    }
  }
  if (from[tid] === -1 && sid !== tid) return null;
  const raw: Pt[] = []; for (let id = tid; id !== -1; id = from[id]!) raw.push([g.x0 + ((id % g.nx) + 0.5) * g.cell, g.y0 + (((id / g.nx) | 0) + 0.5) * g.cell]);
  raw.reverse();
  const out: Pt[] = [raw[0]!]; let k = 0;                                                  // string-pull: keep only the corners that matter
  while (k < raw.length - 1) { let m = raw.length - 1; while (m > k + 1 && !los(g, raw[k]!, raw[m]!)) m--; out.push(raw[m]!); k = m; }
  return out;
}
export const pathLength = (p: Pt[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1]![0], q[1] - p[i - 1]![1]) : 0), 0);

// ------------------------------------------------------------------ W2: face stand-off (a camera must not end nose-to-face with a door leaf)
/** Preferred minimum distance (m) from the eye to the face of a door leaf it is looking at. The wall stand-off (WALK_R = 0.22) is unchanged. */
export const FACE_STANDOFF = 0.45;

/** A one-obstacle world around a hull (for pushing a walker out of a single leaf). Generous bounds: only `polys` matters to pushOut. */
export function polyWorld(n: string, h: Pt[]): World {
  const xs = h.map((p) => p[0]), ys = h.map((p) => p[1]);
  return { polys: [{ n, h, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }], rooms: [], bx0: -1e4, by0: -1e4, bx1: 1e4, by1: 1e4 };
}

/** Distance along the ray (x, y) + t * (fx, fy), t > 0, to the first edge of a convex hull; Infinity when it misses (or the origin is inside). `minCos` (W3): an edge met at a grazing angle (|cos| between the ray and the edge's normal below it) does not count: a leaf the walker is walking ALONG is not a face looked at. */
export function rayHullDistance(h: Pt[], x: number, y: number, fx: number, fy: number, minCos = 0): number {
  let best = Infinity;
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!, ex = b[0] - a[0], ey = b[1] - a[1], den = fx * ey - fy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - x) * ey - (a[1] - y) * ex) / den, u = ((a[0] - x) * fy - (a[1] - y) * fx) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && t < best) { if (minCos > 0 && Math.abs(den) / (Math.hypot(ex, ey) * Math.hypot(fx, fy)) < minCos) continue; best = t; }
  }
  return best;
}

/** How near the eye is, along the view, to the face of the nearest of `leaves` (three rays: straight ahead and 20 degrees either side). Infinity when none is in view. */
export function faceDistance(leaves: Pt[][], x: number, y: number, fx: number, fy: number, angles: number[] = [0, 0.35, -0.35]): number {
  const L = Math.hypot(fx, fy) || 1; fx /= L; fy /= L;
  let best = Infinity;
  for (const a of angles) {
    const c = Math.cos(a), s = Math.sin(a), rx = fx * c - fy * s, ry = fx * s + fy * c;
    for (const h of leaves) best = Math.min(best, rayHullDistance(h, x, y, rx, ry, 0.5));
  }
  return best;
}

/**
 * Keep the eye at least `min` metres in front of a leaf face it is looking at: if the walker has just moved closer, step it back along the view by the
 * shortfall (at most 0.35 m). Only the leaf in view counts, so walking PAST an open leaf (parallel to its face) and through a doorway is unaffected.
 * Returns the position unchanged when the step back would leave the free floor (a dead end: better to keep the old spot than push into a wall).
 */
export function faceStandoff(w: World, leaves: Pt[][], x: number, y: number, fx: number, fy: number, min = FACE_STANDOFF, r = WALK_R, angles: number[] = [0, 0.35, -0.35]): Pt {
  const t = faceDistance(leaves, x, y, fx, fy, angles);
  if (!(t < min)) return [x, y];
  const L = Math.hypot(fx, fy) || 1, back = Math.min(0.35, min - t);
  const nx = x - (fx / L) * back, ny = y - (fy / L) * back;
  return clearance(w, nx, ny) >= r - 0.02 && inRooms(w, nx, ny) ? [nx, ny] : [x, y];
}
