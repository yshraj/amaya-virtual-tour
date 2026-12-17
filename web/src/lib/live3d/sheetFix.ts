/*
 * Live 3D walk: on the official sales sheet the north wall of the Bedroom 3 en-suite is continuous (the en-suite door is on its east side).
 * The baked model left a doorway in that wall; the wardrobe hides most of it, and the 20 cm left over showed an unbuilt room with the
 * balcony soffit for a ceiling (a dark slot beside the wardrobe). This closes it at load: the lit 15 cm piece of the same wall face next to
 * the opening is copied and stretched across it, keeping its light-map texels. The asset is not changed.
 */
import * as THREE from "three";

/** World x east, y up, z = -plan y. FROM: the wall piece that exists (wall.061, plan x -0.25..-0.10). TO: the opening beside it (plan x -1.05..-0.25). */
export const ENSUITE_GAP = { z: -9.15, from: [-0.25, -0.1] as const, to: [-1.05, -0.25] as const };
const EPS = 0.004; // m: positions are quantised in the GLB

export function closeWallGap(mesh: THREE.Mesh, gap = ENSUITE_GAP): THREE.Mesh | null {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute | undefined, idx = g.index;
  if (!pos || !idx) return null;
  mesh.updateWorldMatrix(true, false);
  const [f0, f1] = gap.from, [t0, t1] = gap.to, inv = mesh.matrixWorld.clone().invert();
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = new THREE.Vector3(), e = new THREE.Vector3();
  const found: { ids: [number, number, number]; p: THREE.Vector3[] }[] = [];
  // 2026-12 flicker: the opening is a doorway, so the wall face above its head (the lintel) already exists on this plane. A patch the full height of the
  // wall lay on that face at the same depth and the two fought through each other above the wardrobe. The patch now stops at the lowest point of
  // any wall face already standing over the opening.
  let head = Infinity;
  for (let t = 0; t + 2 < idx.count; t += 3) {
    const ids: [number, number, number] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    ids.forEach((i, k) => p[k]!.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    if (!p.every((q) => Math.abs(q.z - gap.z) < EPS)) continue;
    n.subVectors(p[1]!, p[0]!).cross(e.subVectors(p[2]!, p[0]!));
    if (n.z >= 0) continue;                                          // only the face turned to the bedroom (plan +y)
    if (p.every((q) => q.x > f0 - EPS && q.x < f1 + EPS)) found.push({ ids, p: p.map((q) => q.clone()) });
    else if (-n.z > 0.9 * n.length() && Math.min(p[0]!.x, p[1]!.x, p[2]!.x) < t1 - EPS && Math.max(p[0]!.x, p[1]!.x, p[2]!.x) > t0 + EPS) head = Math.min(head, p[0]!.y, p[1]!.y, p[2]!.y);
  }
  if (!found.length || head < EPS) return null;
  const names = Object.keys(g.attributes), out: Record<string, number[]> = Object.fromEntries(names.map((k) => [k, []]));
  for (const tri of found) {
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
    // the tiled plaster map keeps its scale: how uv runs along x is read from the two corners of the triangle that differ most in x
    let du = 0, dv = 0;
    if (uv) {
      const [a, b] = ([[0, 1], [1, 2], [2, 0]] as const).map((c) => c).sort((c, d) => Math.abs(tri.p[d[1]]!.x - tri.p[d[0]]!.x) - Math.abs(tri.p[c[1]]!.x - tri.p[c[0]]!.x) || Math.abs(tri.p[c[1]]!.y - tri.p[c[0]]!.y) - Math.abs(tri.p[d[1]]!.y - tri.p[d[0]]!.y))[0]!;
      const dx = tri.p[b]!.x - tri.p[a]!.x;
      if (Math.abs(dx) > 1e-4) { du = (uv.getX(tri.ids[b]) - uv.getX(tri.ids[a])) / dx; dv = (uv.getY(tri.ids[b]) - uv.getY(tri.ids[a])) / dx; }
    }
    tri.ids.forEach((i, k) => {
      const w = tri.p[k]!.clone(), x = t0 + ((w.x - f0) / (f1 - f0)) * (t1 - t0), shift = x - w.x;
      w.x = x; w.applyMatrix4(inv);
      for (const name of names) {
        const a = g.attributes[name] as THREE.BufferAttribute;
        if (name === "position") out[name]!.push(w.x, w.y, w.z);
        else for (let c = 0; c < a.itemSize; c++) out[name]!.push(a.getComponent(i, c) + (name === "uv" ? shift * (c === 0 ? du : dv) : 0));
      }
    });
  }
  const ng = new THREE.BufferGeometry();
  for (const name of names) ng.setAttribute(name, new THREE.Float32BufferAttribute(out[name]!, (g.attributes[name] as THREE.BufferAttribute).itemSize));
  if (Number.isFinite(head)) clipBelow(ng, mesh.matrixWorld, head);
  if (!(ng.attributes.position as THREE.BufferAttribute).count) return null;
  const patch = new THREE.Mesh(ng, mesh.material);
  patch.name = "sheetfix_ensuite_wall";
  return patch;
}

/** Cuts a non-indexed geometry (local space, placed by `world`) at world height `y`, keeping what lies below; every attribute is interpolated. */
function clipBelow(g: THREE.BufferGeometry, world: THREE.Matrix4, y: number): void {
  const names = Object.keys(g.attributes), sizes = names.map((k) => (g.attributes[k] as THREE.BufferAttribute).itemSize), pos = g.attributes.position as THREE.BufferAttribute;
  const wy = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(world).y;
  const vtx = (i: number) => names.flatMap((k, j) => Array.from({ length: sizes[j]! }, (_, c) => (g.attributes[k] as THREE.BufferAttribute).getComponent(i, c)));
  const out: number[][] = names.map(() => []);
  const emit = (v: number[]) => { let o = 0; names.forEach((_, j) => { for (let c = 0; c < sizes[j]!; c++) out[j]!.push(v[o + c]!); o += sizes[j]!; }); };
  for (let t = 0; t + 2 < pos.count; t += 3) {
    const vs = [t, t + 1, t + 2].map((i) => ({ v: vtx(i), y: wy(i) })), poly: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const a = vs[k]!, b = vs[(k + 1) % 3]!;
      if (a.y <= y) poly.push(a.v);
      if ((a.y <= y) !== (b.y <= y)) { const f = (y - a.y) / (b.y - a.y); poly.push(a.v.map((x, c) => x + (b.v[c]! - x) * f)); }
    }
    for (let k = 1; k + 1 < poly.length; k++) { emit(poly[0]!); emit(poly[k]!); emit(poly[k + 1]!); }
  }
  names.forEach((k, j) => g.setAttribute(k, new THREE.Float32BufferAttribute(out[j]!, sizes[j]!)));
}
/** The strip of the Bedroom 2 north wall that the removed flicker piece lay on (FLICKER_SPOTS): the copy left there carries soft dark marks in its light map. */
export const MARKED_STRIP = { z: -3.63, x: [-7.66, -7.43] as const, y: [0, 3.05] as const, from: -0.25 };

/**
 * Lays a strip 0.8 mm in front of a flat wall (facing +z in the world) that takes its light-map and tile coordinates from the same wall `from` metres
 * along x. Returns null unless every corner of the strip finds wall to copy from, so it can never appear over an opening or a different mesh.
 */
export function relightStrip(mesh: THREE.Mesh, s = MARKED_STRIP, rows = 24): THREE.Mesh | null {
  const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute | undefined, idx = g.index;
  if (!pos || !idx || !g.attributes.uv1) return null;
  mesh.updateWorldMatrix(true, false);
  const xa = s.x[0] + s.from, xb = s.x[1] + s.from;
  const tris: { ids: number[]; p: THREE.Vector3[] }[] = [];
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let t = 0; t + 2 < idx.count; t += 3) {
    const ids = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    ids.forEach((i, k) => p[k]!.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    if (!p.every((q) => Math.abs(q.z - s.z) < 0.008)) continue;
    n.subVectors(p[1]!, p[0]!).cross(e.subVectors(p[2]!, p[0]!));
    if (n.z <= 1e-8 || Math.max(p[0]!.x, p[1]!.x, p[2]!.x) < xa - 0.01 || Math.min(p[0]!.x, p[1]!.x, p[2]!.x) > xb + 0.01) continue;
    tris.push({ ids, p: p.map((q) => q.clone()) });
  }
  if (!tris.length) return null;
  /** The wall triangle holding (x, y), and the weights of its corners there. */
  const at = (x: number, y: number) => {
    for (const t of tris) {
      const [a, b, c] = t.p as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y); if (Math.abs(d) < 1e-9) continue;
      const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / d, v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / d, w = 1 - u - v;
      if (u > -0.02 && v > -0.02 && w > -0.02) return { ids: t.ids, w: [u, v, w] };
    }
    return null;
  };
  const names = Object.keys(g.attributes), out: Record<string, number[]> = Object.fromEntries(names.map((k) => [k, []]));
  const inv = mesh.matrixWorld.clone().invert(), q = new THREE.Vector3(), index: number[] = [];
  const top = Math.min(s.y[1], Math.max(...tris.flatMap((t) => t.p.map((v) => v.y))));
  for (let r = 0; r <= rows; r++) for (let c = 0; c < 2; c++) {
    const x = s.x[c]!, y = s.y[0] + ((top - s.y[0]) * r) / rows, h = at(x + s.from, Math.min(Math.max(y, s.y[0] + 0.002), top - 0.002));
    if (!h) return null;
    q.set(x, y, s.z + 0.0008).applyMatrix4(inv);
    for (const name of names) {
      const a = g.attributes[name] as THREE.BufferAttribute;
      if (name === "position") out[name]!.push(q.x, q.y, q.z);
      else for (let k = 0; k < a.itemSize; k++) out[name]!.push(h.ids.reduce((sum, i, j) => sum + a.getComponent(i, k) * h.w[j]!, 0));
    }
    if (c === 0 && r < rows) { const o = r * 2; index.push(o, o + 1, o + 3, o, o + 3, o + 2); }
  }
  const ng = new THREE.BufferGeometry();
  for (const name of names) ng.setAttribute(name, new THREE.Float32BufferAttribute(out[name]!, (g.attributes[name] as THREE.BufferAttribute).itemSize));
  ng.setIndex(index);
  const patch = new THREE.Mesh(ng, mesh.material);
  patch.name = "sheetfix_bed2_strip";
  return patch;
}

/**
 * The floor strips in the Toilet 2 doorway were baked into light-map slivers a fraction of a texel wide, so they sampled unlit texels and read as a
 * dark bar across the threshold. Each strip takes the light of the floor just outside it, on its own side of the door (plan y as three z).
 */
export const TOILET2_SILL = { x: [-7.45, -6.6] as const, z: [-3.78, -3.63] as const, bedZ: -3.56, wcZ: -3.86 };

export function relightSill(root: THREE.Object3D, s = TOILET2_SILL): number {
  root.updateMatrixWorld(true);
  type Tri = { mesh: THREE.Mesh; ids: number[]; p: THREE.Vector3[] };
  const strips: Tri[] = [], floor: Tri[] = [];
  const inside = (v: THREE.Vector3) => v.x > s.x[0] - 0.01 && v.x < s.x[1] + 0.01 && v.z > s.z[0] - EPS && v.z < s.z[1] + EPS;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
    const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute | undefined, idx = g.index;
    if (!pos || !idx || !g.attributes.uv1) return;
    const bb = new THREE.Box3().setFromBufferAttribute(pos).applyMatrix4(mesh.matrixWorld);
    if (bb.min.y > 0.01 || bb.max.x < s.x[0] || bb.min.x > s.x[1] || bb.max.z < s.wcZ || bb.min.z > s.bedZ) return;
    for (let t = 0; t + 2 < idx.count; t += 3) {
      const ids = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const p = ids.map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
      if (!p.every((q) => Math.abs(q.y) < 0.003)) continue;
      (p.every(inside) ? strips : floor).push({ mesh, ids, p });
    }
  });
  /** Light-map coordinate of the topmost floor surface at (x, z), leaving the strips out. */
  const lightAt = (x: number, z: number): [number, number] | null => {
    let best: [number, number] | null = null, top = -Infinity;
    for (const t of floor) {
      const [a, b, c] = t.p as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-9) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d, v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      const y = u * a.y + v * b.y + w * c.y; if (y <= top) continue;
      const uv = t.mesh.geometry.attributes.uv1 as THREE.BufferAttribute, k = [u, v, w];
      top = y; best = [t.ids.reduce((n, i, j) => n + uv.getX(i) * k[j]!, 0), t.ids.reduce((n, i, j) => n + uv.getY(i) * k[j]!, 0)];
    }
    return best;
  };
  let done = 0;
  for (const t of strips) {
    const side = (t.p[0]!.z + t.p[1]!.z + t.p[2]!.z) / 3 > (s.z[0] + s.z[1]) / 2 ? s.bedZ : s.wcZ;
    const uvs = t.p.map((q) => lightAt(Math.min(Math.max(q.x, s.x[0] + 0.03), s.x[1] - 0.03), side));
    if (uvs.some((v) => !v)) continue;
    const uv = t.mesh.geometry.attributes.uv1 as THREE.BufferAttribute;
    t.ids.forEach((i, k) => uv.setXY(i, uvs[k]![0], uvs[k]![1]));
    uv.needsUpdate = true; done++;
  }
  return done;
}
