/*
 * Live 3D walk: some wall pieces in the baked model sit on exactly the same plane and overlap (two objects modelled on top of each other). Their light map
 * texels differ, so the two copies flicker through each other as blocky patches. This drops every triangle that is completely covered by other, larger
 * triangles on the same plane with the same facing. Only fully covered triangles go, so no hole can open. Index buffer only; no asset changes.
 *
 * `within` limits it to triangles lying wholly inside a box. Run over the whole home it also changed which of two copies showed elsewhere, and some door
 * jambs came out darker than before (2026-12-13), so the viewer passes only the spot where the flicker is visible (FLICKER_SPOTS).
 */
import * as THREE from "three";

const EPS = 0.002; // m: planes this close count as the same plane (positions are quantised in the GLB)
const SLACK = 0.0003; // m: how far outside an edge still counts as covered
const TIE = 0.00005; // m: copies closer than this resolve to the same depth (GLB position quantum)
const TRIM_SLACK = -0.00005; // m: for trimming, a later face counts as covering only 0.05 mm inside its edges, so faces that merely touch are never cut

type P2 = [number, number];
const signedArea = (p: P2[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]!; return s + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0);

const bounds = (p: P2[]) => [Math.min(p[0]![0], p[1]![0], p[2]![0]), Math.min(p[0]![1], p[1]![1], p[2]![1]), Math.max(p[0]![0], p[1]![0], p[2]![0]), Math.max(p[0]![1], p[1]![1], p[2]![1])] as const;

/** The parts of a convex polygon that lie outside a triangle, as convex polygons. */
export function subtract(poly: P2[], tri: P2[], slack = SLACK): P2[][] {
  const turn = signedArea(tri) >= 0 ? 1 : -1, out: P2[][] = [];
  let inner = poly;
  for (let i = 0; i < 3 && inner.length > 2; i++) {
    const [x0, y0] = tri[i]!, [x1, y1] = tri[(i + 1) % 3]!, l = Math.hypot(x1 - x0, y1 - y0);
    if (l < 1e-9) return [poly];
    const d = (q: P2) => (turn * ((x1 - x0) * (q[1] - y0) - (y1 - y0) * (q[0] - x0))) / l + slack;       // > 0: inside this edge
    const keep: P2[] = [], cut: P2[] = [];
    for (let j = 0; j < inner.length; j++) {
      const a = inner[j]!, b = inner[(j + 1) % inner.length]!, da = d(a), db = d(b);
      (da >= 0 ? keep : cut).push(a);
      if (da >= 0 !== db >= 0) { const t = da / (da - db), m: P2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; keep.push(m); cut.push(m); }
    }
    if (cut.length > 2) out.push(cut);
    inner = keep;
  }
  return out;
}

/** World boxes (x east, y up, z = -plan y). Bedroom 2: the 19 cm wall piece beside the Toilet 2 door that lies on the longer wall behind it. Vestibule: the same beside the Bedroom 2 door. Toilet 2: the south-west corner beside the shower niche. */
export const FLICKER_SPOTS = [
  new THREE.Box3(new THREE.Vector3(-7.66, -0.01, -3.65), new THREE.Vector3(-7.43, 3.06, -3.61)),
  new THREE.Box3(new THREE.Vector3(-2.63, -0.01, -2.7), new THREE.Vector3(-2.61, 3.06, -2.52)),
  new THREE.Box3(new THREE.Vector3(-9.6, -0.01, -3.79), new THREE.Vector3(-9.0, 3.06, -3.77)),
];
/** Bedroom 3: the 15 cm wall end beside the en-suite door. Cleared before the doorway is cut, while both copies are still in one mesh. */
export const ENSUITE_SPOT = [new THREE.Box3(new THREE.Vector3(-0.11, -0.01, -9.16), new THREE.Vector3(-0.09, 3.06, -8.99))];

export function dropCoveredTriangles(mesh: THREE.Mesh, within?: THREE.Box3[]): number {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, idx = g.index;
  if (!idx) return 0;
  mesh.updateWorldMatrix(true, false);
  type Tri = { t: number; may: boolean; area: number; p: P2[] };
  const planes = new Map<string, Tri[]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let t = 0; t < idx.count; t += 3) {
    a.fromBufferAttribute(pos, idx.getX(t)).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, idx.getX(t + 1)).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, idx.getX(t + 2)).applyMatrix4(mesh.matrixWorld);
    n.subVectors(b, a).cross(e.subVectors(c, a));
    const len = n.length(); if (len < 1e-8) continue; n.divideScalar(len);
    const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)].findIndex((v) => v > 0.999);
    if (ax < 0) continue;                                                          // axis-aligned faces only (walls, floors, ceilings)
    const [u, v] = ax === 0 ? [1, 2] : ax === 1 ? [0, 2] : [0, 1];
    const key = `${ax}${n.getComponent(ax) > 0 ? "+" : "-"}${Math.round(a.getComponent(ax) / (EPS * 2))}`;
    const may = !within || within.some((box) => box.containsPoint(a) && box.containsPoint(b) && box.containsPoint(c));
    const tri: Tri = { t, may, area: len / 2, p: [a, b, c].map((q) => [q.getComponent(u), q.getComponent(v)] as P2) };
    let list = planes.get(key); if (!list) planes.set(key, (list = [])); list.push(tri);
  }
  const dropped = new Set<number>();
  for (const list of planes.values()) {
    if (list.length < 2 || !list.some((x) => x.may)) continue;
    list.sort((x, y) => y.area - x.area || x.t - y.t);
    const kept: Tri[] = [];
    for (const tri of list) {
      if (!tri.may) { kept.push(tri); continue; }
      // cut every kept (larger) triangle out of this one, exactly: it is dropped only when nothing is left (sampling points missed narrow gaps between two faces)
      let rest: P2[][] = [tri.p];
      const b = bounds(tri.p);
      for (const k of kept) {
        const c = bounds(k.p); if (c[0] > b[2] || c[2] < b[0] || c[1] > b[3] || c[3] < b[1]) continue;       // boxes apart: nothing to cut (most pairs)
        rest = rest.flatMap((poly) => subtract(poly, k.p)); if (!rest.length) break;
      }
      if (kept.length && rest.reduce((sum, poly) => sum + Math.abs(signedArea(poly)), 0) < 1e-6) dropped.add(tri.t); else kept.push(tri);
    }
  }
  if (!dropped.size) return 0;
  const keep = new (idx.array.constructor as new (n: number) => Uint16Array | Uint32Array)(idx.count - dropped.size * 3);
  let o = 0; for (let t = 0; t < idx.count; t += 3) if (!dropped.has(t)) for (let k = 0; k < 3; k++) keep[o++] = idx.getX(t + k);
  g.setIndex(new THREE.BufferAttribute(keep, 1));
  return dropped.size;
}
/**
 * Flicker work (2026-12-15). Walls and ceilings built from overlapping boxes leave two or more faces of ONE mesh on the same plane, often triangulated
 * differently. Where they overlap, their depths differ only by rounding, so which copy shows changes from frame to frame as the camera moves, and the copies
 * carry different light-map texels: bands and lines that shimmer on walls (measured with scripts/flicker/micro.mjs). dropCoveredTriangles only removes
 * faces covered completely; this also trims faces covered in part.
 *
 * Rule: the face that already shows stays as it is: the nearer copy, or, where two copies lie at the same depth, the one drawn later (higher in the index
 * buffer), which the depth test (LessEqual) shows on a tie. Every other face on the plane is cut down to the part no shown face covers. The remaining pieces get every
 * attribute (position, normal, uv, uv1, ...) interpolated over the original triangle, so they look exactly as that part did. Nothing is removed that a
 * shown face does not draw over, so no hole can open. Quantised attributes of a trimmed mesh are stored as plain floats afterwards. Index buffer plus appended vertices; no asset changes. Returns { dropped, trimmed, pieces }.
 */
export function trimCoveredByLater(mesh: THREE.Mesh, within?: THREE.Box3[]): { dropped: number; trimmed: number; pieces: number } {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, idx = g.index;
  const res = { dropped: 0, trimmed: 0, pieces: 0 };
  if (!idx || g.groups.length > 1) return res;
  mesh.updateWorldMatrix(true, false);
  type Tri = { t: number; may: boolean; p: P2[]; ax: number; u: number; v: number; o: number };
  const planes = new Map<string, Tri[]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let t = 0; t < idx.count; t += 3) {
    a.fromBufferAttribute(pos, idx.getX(t)).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, idx.getX(t + 1)).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, idx.getX(t + 2)).applyMatrix4(mesh.matrixWorld);
    n.subVectors(b, a).cross(e.subVectors(c, a));
    const len = n.length(); if (len < 1e-8) continue; n.divideScalar(len);
    const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)].findIndex((x) => x > 0.999);
    if (ax < 0) continue;
    const [u, v] = ax === 0 ? [1, 2] : ax === 1 ? [0, 2] : [0, 1];
    const key = `${ax}${n.getComponent(ax) > 0 ? "+" : "-"}${Math.round(a.getComponent(ax) / (EPS * 2))}`;
    const may = !within || within.some((box) => box.containsPoint(a) && box.containsPoint(b) && box.containsPoint(c));
    let list = planes.get(key); if (!list) planes.set(key, (list = []));
    const o = ((a.getComponent(ax) + b.getComponent(ax) + c.getComponent(ax)) / 3) * Math.sign(n.getComponent(ax));   // height above the plane, towards the side it faces
    list.push({ t, may, ax, u, v, o, p: [a, b, c].map((q) => [q.getComponent(u), q.getComponent(v)] as P2) });
  }
  const remove = new Set<number>(), add: { t: number; polys: P2[][]; tri: Tri }[] = [];
  for (const list of planes.values()) {
    if (list.length < 2 || !list.some((x) => x.may)) continue;
    // the face that shows first: the one nearer the side the plane faces (copies a fraction of a millimetre apart: the nearer always wins the depth test),
    // and among copies at the same depth the later one (LessEqual lets the later draw win a tie). Every other face is cut against the ones before it.
    list.sort((x, y) => (Math.abs(x.o - y.o) > TIE ? y.o - x.o : y.t - x.t));
    for (let i = 1; i < list.length; i++) {
      const tri = list[i]!; if (!tri.may) continue;
      const bb = bounds(tri.p); let rest: P2[][] = [tri.p], hit = false;
      for (let j = 0; j < i; j++) {
        const k = list[j]!, cb = bounds(k.p);
        if (cb[0] > bb[2] || cb[2] < bb[0] || cb[1] > bb[3] || cb[3] < bb[1]) continue;
        const next = rest.flatMap((poly) => subtract(poly, k.p, TRIM_SLACK));
        const before = rest.reduce((s, q) => s + Math.abs(signedArea(q)), 0), after = next.reduce((s, q) => s + Math.abs(signedArea(q)), 0);
        if (before - after > 1e-9) { hit = true; rest = next; }
        if (!rest.length) break;
      }
      if (!hit) continue;
      rest = rest.filter((q) => q.length > 2 && width(q) > 0.0002);   // slivers along a later face's edges lie under that face (TRIM_SLACK)
      remove.add(tri.t);
      if (!rest.length) { res.dropped++; continue; }
      res.trimmed++; add.push({ t: tri.t, polys: rest, tri });
    }
  }
  if (!remove.size) return res;
  // new vertices: every attribute interpolated over the original triangle (barycentric in its plane)
  const names = Object.keys(g.attributes), attrs = names.map((k) => g.attributes[k] as THREE.BufferAttribute | THREE.InterleavedBufferAttribute);
  const extra: number[][] = attrs.map(() => []), newIdx: number[] = [];
  let nv = pos.count;
  for (const { t, polys, tri } of add) {
    const ids = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)], [A, B, C] = tri.p as [P2, P2, P2];
    const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
    const turn0 = Math.sign(signedArea(tri.p));
    for (const poly of polys) {
      const base = nv;
      for (const q of poly) {
        const l0 = ((B[1] - C[1]) * (q[0] - C[0]) + (C[0] - B[0]) * (q[1] - C[1])) / den, l1 = ((C[1] - A[1]) * (q[0] - C[0]) + (A[0] - C[0]) * (q[1] - C[1])) / den, l2 = 1 - l0 - l1;
        attrs.forEach((at, j) => { for (let k = 0; k < at.itemSize; k++) extra[j]!.push(l0 * comp(at, ids[0]!, k) + l1 * comp(at, ids[1]!, k) + l2 * comp(at, ids[2]!, k)); });
        nv++;
      }
      const flip = Math.sign(signedArea(poly)) !== turn0;   // keep the facing of the original triangle
      for (let k = 1; k + 1 < poly.length; k++) { res.pieces++; if (flip) newIdx.push(base, base + k + 1, base + k); else newIdx.push(base, base + k, base + k + 1); }
    }
  }
  // attributes may be interleaved or normalised (quantised GLB): rebuilt as plain float arrays from their real (denormalised) values
  names.forEach((k, j) => {
    const at = attrs[j]!, m = at.itemSize, out = new Float32Array(nv * m);
    for (let i = 0; i < at.count; i++) for (let c2 = 0; c2 < m; c2++) out[i * m + c2] = comp(at, i, c2);
    out.set(extra[j]!, at.count * m);
    g.setAttribute(k, new THREE.BufferAttribute(out, m));
  });
  const kept: number[] = [];
  for (let t = 0; t < idx.count; t += 3) if (!remove.has(t)) kept.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
  g.setIndex([...kept, ...newIdx]);
  return res;
}
/** Component k of item i, denormalised (getX..getW apply the normalisation of quantised attributes; getComponent does not). */
function comp(at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, k: number): number {
  return k === 0 ? at.getX(i) : k === 1 ? at.getY(i) : k === 2 ? at.getZ(i) : at.getW(i);
}
/** Mean width of a convex polygon: 2 x area / perimeter (a strip w wide and l long gives about w). */
function width(p: P2[]): number {
  const per = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]!; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);
  return per > 0 ? (2 * Math.abs(signedArea(p))) / per : 0;
}
