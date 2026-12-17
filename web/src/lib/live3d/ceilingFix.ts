/*
 * Live 3D walk: the living-room ceiling board was built from x -2.62 instead of from the living-room wall (home_simplex.py, slab_with_holes "fceil"),
 * so it runs through the wall into Bedroom 1, at the same height as that room's own ceiling and across two sides of its light tray. This takes the
 * stray part out of Bedroom 1 only; the vestibule, where the same board overlaps its own ceiling, is left as approved. The asset is not changed.
 */
import * as THREE from "three";
import { fan, polygonCentroid, splitByPlanes, type Vtx } from "./liftClip";
import { subtract } from "./dedupe";

/** Plan metres. The stray board's west column (x0..x1) from its south edge to y1, a line inside the Bedroom 1 / vestibule wall; h = its two faces. */
export const STRAY_BOARD = { x0: -2.62, x1: 0, y0: 0, y1: 2.45, h: [2.845, 2.875] } as const;
const S = STRAY_BOARD, EPS = 0.006;

/** Removes the board's triangles (or the part of them) inside Bedroom 1. Returns the replacement pieces as a mesh to add to `mesh`, or null if none is left (none cut, or every piece lies on a face the mesh already has). */
export function clipStrayBoard(mesh: THREE.Mesh): THREE.Mesh | null {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute | undefined, idx = g.index;
  if (!pos || !idx) return null;
  mesh.updateWorldMatrix(true, false);
  const names = Object.keys(g.attributes).filter((n) => n !== "position"), drop = new Set<number>(), keep: Vtx[][] = [], p = new THREE.Vector3();
  for (let t = 0; t + 2 < idx.count; t += 3) {
    const ids = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    const w = ids.map((i) => p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).toArray());
    // only the stray column itself, faces and edges: inside its height and width, reaching one of its two sides (Bedroom 1's own board stops short of both)
    if (!w.every((q) => q[1] > S.h[0] && q[1] < S.h[1] && q[0] > S.x0 - EPS && q[0] < S.x1 + EPS && -q[2] > S.y0 - EPS)) continue;
    if (!(w.some((q) => q[0] < S.x0 + EPS || q[0] > S.x1 - EPS) && Math.min(...w.map((q) => -q[2])) < S.y1)) continue;
    const verts = ids.map((i, k) => [...w[k]!, ...names.flatMap((n) => { const A = g.attributes[n] as THREE.BufferAttribute; return Array.from({ length: A.itemSize }, (_, c) => A.getComponent(i, c)); })]);
    drop.add(t);
    for (const piece of splitByPlanes(verts, [{ axis: 2, c: -S.y1 }])) if (-polygonCentroid(piece)[2] > S.y1) keep.push(...fan(piece));
  }
  if (!drop.size) return null;
  const rest: number[] = [];
  for (let t = 0; t + 2 < idx.count; t += 3) if (!drop.has(t)) rest.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
  // 2026-12 flicker: north of y1 the board lies in the vestibule on the plane of the vestibule's own ceiling (2.85 m, same face, same light-map texels).
  // The two copies fought for the same depth across the whole vestibule ceiling. A remaining piece is kept only where no face of the mesh already covers it.
  const faces: THREE.Vector3[][] = [];
  for (let k = 0; k + 2 < rest.length; k += 3) {
    const f = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, rest[k + j]!).applyMatrix4(mesh.matrixWorld));
    if (f.every((q) => q.y > S.h[0] && q.y < S.h[1]) && Math.abs(new THREE.Vector3().subVectors(f[1]!, f[0]!).cross(new THREE.Vector3().subVectors(f[2]!, f[0]!)).y) > 1e-6) faces.push(f);
  }
  const open = keep.flatMap((tri) => uncoveredParts(tri, faces)); keep.length = 0; keep.push(...open);
  g.setIndex(rest);
  if (!keep.length) return null;
  const inv = mesh.matrixWorld.clone().invert(), out: Record<string, number[]> = { position: [] };
  for (const n of names) out[n] = [];
  for (const tri of keep) for (const v of tri) {
    p.set(v[0]!, v[1]!, v[2]!).applyMatrix4(inv); out.position!.push(p.x, p.y, p.z);
    let o = 3; for (const n of names) { const s = (g.attributes[n] as THREE.BufferAttribute).itemSize; out[n]!.push(...v.slice(o, o + s)); o += s; }
  }
  const ng = new THREE.BufferGeometry();
  for (const n of Object.keys(out)) ng.setAttribute(n, new THREE.Float32BufferAttribute(out[n]!, (g.attributes[n] as THREE.BufferAttribute).itemSize));
  const patch = new THREE.Mesh(ng, mesh.material); patch.name = "sheetfix_ceiling_rest";
  return patch;
}

interface FaceRow { up: number; minY: number; maxY: number; x0: number; x1: number; z0: number; z1: number }
const faceTables = new WeakMap<THREE.Vector3[][], FaceRow[]>();
/** Facing (sign of the normal's y), height range and plan box of each face, computed once per face list. */
function faceTable(faces: THREE.Vector3[][]): FaceRow[] {
  let t = faceTables.get(faces);
  if (t && t.length === faces.length) return t;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  t = faces.map((f) => ({
    up: Math.sign(a.subVectors(f[1]!, f[0]!).cross(b.subVectors(f[2]!, f[0]!)).y),
    minY: Math.min(f[0]!.y, f[1]!.y, f[2]!.y), maxY: Math.max(f[0]!.y, f[1]!.y, f[2]!.y),
    x0: Math.min(f[0]!.x, f[1]!.x, f[2]!.x), x1: Math.max(f[0]!.x, f[1]!.x, f[2]!.x), z0: Math.min(f[0]!.z, f[1]!.z, f[2]!.z), z1: Math.max(f[0]!.z, f[1]!.z, f[2]!.z),
  }));
  faceTables.set(faces, t);
  return t;
}
/**
 * The parts of triangle `tri` (world vertices with their attributes after x, y, z) that no triangle of `faces` covers on its plane: faces facing the
 * same way (up or down) within 2 mm in height. Horizontal faces only. The attributes of each part are interpolated over `tri`.
 */
export function uncoveredParts(tri: Vtx[], faces: THREE.Vector3[][]): Vtx[][] {
  const up = (f: THREE.Vector3[]) => Math.sign(new THREE.Vector3().subVectors(f[1]!, f[0]!).cross(new THREE.Vector3().subVectors(f[2]!, f[0]!)).y);
  const tv = tri.map((v) => new THREE.Vector3(v[0]!, v[1]!, v[2]!)), s0 = up(tv);
  if (!s0) return [tri];
  const h = (tv[0]!.y + tv[1]!.y + tv[2]!.y) / 3;
  let polys: [number, number][][] = [tv.map((q) => [q.x, q.z] as [number, number])];
  // Perf (2026-12-17): the face list is every horizontal face of the slab (thousands) and this runs once per kept piece. The facing and the height are
  // read from a table built once per `faces` array, and a face whose box lies clear of the piece is skipped: subtract() would return the piece unchanged
  // (its clip margin is 3e-4, the box margin here is 2e-3). Same result as before, without a Vector3 allocation per face per piece.
  const tab = faceTable(faces);
  const x0 = Math.min(...tv.map((q) => q.x)) - 2e-3, x1 = Math.max(...tv.map((q) => q.x)) + 2e-3, z0 = Math.min(...tv.map((q) => q.z)) - 2e-3, z1 = Math.max(...tv.map((q) => q.z)) + 2e-3;
  for (let i = 0; i < faces.length; i++) {
    const e = tab[i]!;
    if (e.up !== s0 || Math.abs(e.minY - h) > 0.002 || Math.abs(e.maxY - h) > 0.002 || e.x1 < x0 || e.x0 > x1 || e.z1 < z0 || e.z0 > z1) continue;
    const f = faces[i]!;
    polys = polys.flatMap((p) => subtract(p, f.map((q) => [q.x, q.z] as [number, number])));
    if (!polys.length) return [];
  }
  const [A, B, C] = tv as [THREE.Vector3, THREE.Vector3, THREE.Vector3], den = (B.z - C.z) * (A.x - C.x) + (C.x - B.x) * (A.z - C.z);
  const at = ([x, z]: [number, number]): Vtx => { const u = ((B.z - C.z) * (x - C.x) + (C.x - B.x) * (z - C.z)) / den, v = ((C.z - A.z) * (x - C.x) + (A.x - C.x) * (z - C.z)) / den, w = 1 - u - v; return tri[0]!.map((_, i) => u * tri[0]![i]! + v * tri[1]![i]! + w * tri[2]![i]!); };
  const area = (p: [number, number][]) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]!; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
  const out: Vtx[][] = [];
  for (const p of polys) if (p.length > 2 && area(p) > 1e-7) {
    const pv = p.map(at);
    for (let i = 1; i + 1 < pv.length; i++) { const t = [pv[0]!, pv[i]!, pv[i + 1]!]; if (up(t.map((v) => new THREE.Vector3(v[0]!, v[1]!, v[2]!))) === s0) out.push(t); else out.push([t[0]!, t[2]!, t[1]!]); }
  }
  return out;
}
/** Bedroom 1's light tray and Bedroom 3's (same cove, same height), in plan metres [x0, y0, x1, y1]; `h` is the slab soffit seen inside a tray. */
export const TRAY = { bed1: [-3.2, -0.3, -0.8, 1.9], bed3: [-2.0, 10.0, 0.3, 12.8], h: 3.05 } as const;

/**
 * The slab inside Bedroom 1's tray was light-baked while the stray board covered it, so it is brown. Lays a sheet 1 mm under it that takes its
 * light-map texels from the same slab inside Bedroom 3's tray, corner to corner. Null unless `mesh` holds the slab over both rooms.
 */
export function relightTray(mesh: THREE.Mesh): THREE.Mesh | null {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute | undefined, idx = g.index;
  if (!pos || !idx || !g.attributes.uv1) return null;
  mesh.updateWorldMatrix(true, false);
  const tris: { ids: number[]; p: THREE.Vector3[] }[] = [];
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let t = 0; t + 2 < idx.count; t += 3) {
    const ids = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    ids.forEach((i, k) => p[k]!.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    if (!p.every((q) => Math.abs(q.y - TRAY.h) < 0.004)) continue;
    n.subVectors(p[1]!, p[0]!).cross(e.subVectors(p[2]!, p[0]!));
    if (n.y < -0.5) tris.push({ ids, p: p.map((q) => q.clone()) });      // faces down
  }
  const at = (x: number, z: number) => {
    for (const t of tris) {
      const [a, b, c] = t.p as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-9) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d, v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d, w = 1 - u - v;
      if (u > -0.02 && v > -0.02 && w > -0.02) return { ids: t.ids, w: [u, v, w] };
    }
    return null;
  };
  const names = Object.keys(g.attributes), out: Record<string, number[]> = Object.fromEntries(names.map((k) => [k, []]));
  const inv = mesh.matrixWorld.clone().invert(), q = new THREE.Vector3(), [ax0, ay0, ax1, ay1] = TRAY.bed1, [bx0, by0, bx1, by1] = TRAY.bed3;
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
    const h = at(bx0 + u * (bx1 - bx0), -(by0 + v * (by1 - by0)));
    if (!h) return null;
    q.set(ax0 + u * (ax1 - ax0), TRAY.h - 0.001, -(ay0 + v * (ay1 - ay0))).applyMatrix4(inv);
    for (const name of names) {
      const a = g.attributes[name] as THREE.BufferAttribute;
      if (name === "position") out[name]!.push(q.x, q.y, q.z);
      else for (let k = 0; k < a.itemSize; k++) out[name]!.push(h.ids.reduce((sum, i, j) => sum + a.getComponent(i, k) * h.w[j]!, 0));
    }
  }
  const ng = new THREE.BufferGeometry();
  for (const name of names) ng.setAttribute(name, new THREE.Float32BufferAttribute(out[name]!, (g.attributes[name] as THREE.BufferAttribute).itemSize));
  ng.setIndex([0, 1, 2, 0, 2, 3]);   // counter-clockwise from below
  const sheet = new THREE.Mesh(ng, mesh.material); sheet.name = "sheetfix_tray_light";
  return sheet;
}
