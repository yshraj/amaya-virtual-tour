/*
 * W3: axis-plane polygon splitting for the lift-door cut (pure, no three.js). The lift's bronze doors are two big front and back faces of one slab: to make two sliding leaves
 * out of it the faces must be split at the seam and at the door's edges, keeping every vertex attribute (normal, uv, light-map uv) interpolated.
 * A vertex is a flat array [px, py, pz, nx, ny, nz, u, v, u1, v1].
 */
export type Vtx = number[];
export interface Plane { axis: 0 | 1 | 2; c: number }
export const VTX = 10;

const lerpV = (a: Vtx, b: Vtx, t: number): Vtx => a.map((x, i) => x + (b[i]! - x) * t);

/** Split a convex polygon by the plane `p[axis] = c`: [the part below c, the part above c] (either may be empty). */
export function splitPolygon(poly: Vtx[], pl: Plane): [Vtx[], Vtx[]] {
  const lo: Vtx[] = [], hi: Vtx[] = [], eps = 1e-9;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, da = a[pl.axis]! - pl.c, db = b[pl.axis]! - pl.c;
    if (da <= eps) lo.push(a);
    if (da >= -eps) hi.push(a);
    if ((da < -eps && db > eps) || (da > eps && db < -eps)) { const m = lerpV(a, b, da / (da - db)); lo.push(m); hi.push(m); }
  }
  return [lo.length >= 3 ? lo : [], hi.length >= 3 ? hi : []];
}

/** Split a triangle by every plane in turn: a list of convex polygons that tile it. */
export function splitByPlanes(tri: Vtx[], planes: Plane[]): Vtx[][] {
  let polys: Vtx[][] = [tri];
  for (const pl of planes) {
    const next: Vtx[][] = [];
    for (const p of polys) { const [lo, hi] = splitPolygon(p, pl); if (lo.length) next.push(lo); if (hi.length) next.push(hi); }
    polys = next;
  }
  return polys.filter((p) => polygonArea(p) > 1e-10);
}

export function polygonArea(p: Vtx[]): number {
  let ax = 0, ay = 0, az = 0;
  for (let i = 1; i + 1 < p.length; i++) {
    const e1 = [p[i]![0]! - p[0]![0]!, p[i]![1]! - p[0]![1]!, p[i]![2]! - p[0]![2]!], e2 = [p[i + 1]![0]! - p[0]![0]!, p[i + 1]![1]! - p[0]![1]!, p[i + 1]![2]! - p[0]![2]!];
    ax += e1[1]! * e2[2]! - e1[2]! * e2[1]!; ay += e1[2]! * e2[0]! - e1[0]! * e2[2]!; az += e1[0]! * e2[1]! - e1[1]! * e2[0]!;
  }
  return Math.hypot(ax, ay, az) / 2;
}

export function polygonCentroid(p: Vtx[]): [number, number, number] {
  let x = 0, y = 0, z = 0; for (const v of p) { x += v[0]!; y += v[1]!; z += v[2]!; }
  return [x / p.length, y / p.length, z / p.length];
}

/** Triangle-fan a convex polygon. */
export function fan(p: Vtx[]): Vtx[][] { const out: Vtx[][] = []; for (let i = 1; i + 1 < p.length; i++) out.push([p[0]!, p[i]!, p[i + 1]!]); return out; }
