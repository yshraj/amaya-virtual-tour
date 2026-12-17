/*
 * W3: make the shell's lift doors slide (software only: nothing in the asset files changes; the same idea as leaves.ts for hinged doors).
 *
 * What the shell really contains at the lift (found by scanning simplex_v2_shell_ktx2.glb, plan metres, x east / y north / z up):
 *  - the visible doors are the FRONT and BACK faces (y 10.06 / 10.14) of one bronze slab, x -4.9..-3.73, z 0..2.35, in the mesh named candle_h (material "bronze"), with
 *    rounded edges; the call button (x -3.56) is in the same mesh and is not touched;
 *  - behind them hide the steel leaves (mesh court_mirror_g, material "steel", 188 triangles, y 10.08..10.12) and a 2 cm black seam (console_gap, material "pocket", 12 triangles);
 *  - the lift_block's court-facing plaster face (y 10.25, normal towards the court) closes the doorway 15 cm behind the doors (mesh b1_head_s, material "plaster").
 * So: the bronze faces inside the door opening are split at the seam (x -4.315) into two leaves that slide apart (the pieces keep the SAME material, so the baked light map and the
 * later quality upgrade apply as before), the rest of the slab stays as the frame, and the steel, the seam and the plaster face are taken out of their meshes so the opening is open.
 * Closed, the result looks as it did before. Nothing here is reversible, so it runs only when a lift ride starts.
 */
import * as THREE from "three";
import { fan, polygonCentroid, splitByPlanes, type Plane, type Vtx } from "./liftClip";

export const LIFT_GEOM = {
  /** the door opening (plan x), the seam between the leaves, the opening's height (m) and the leaves' slide */
  x0: -4.84, x1: -3.79, xm: -4.315, top: 2.3, travel: 0.515, push: 0.05,
  /** plan y of the court-side wall face and of the lift block's front face */
  wallY: 10.1, blockY: 10.25,
  /** the bronze slab (frame + doors): plan x, y, z */
  slab: { x0: -4.91, x1: -3.72, y0: 10.05, y1: 10.15, z0: -0.01, z1: 2.36 },
} as const;

export interface LiftDoors {
  group: THREE.Group;
  /** 0 closed .. 1 open (the court-side leaves) */
  setOpen(p: number): void;
  stats: { left: number; right: number; frame: number; steel: number; pocket: number; plaster: number };
}

const smooth = (p: number) => { const x = Math.max(0, Math.min(1, p)); return x * x * (3 - 2 * x); };

function tris(m: THREE.Mesh): { idx: THREE.BufferAttribute; pos: THREE.BufferAttribute; nrm: THREE.BufferAttribute | null; uv: THREE.BufferAttribute | null; uv1: THREE.BufferAttribute | null } | null {
  const g = m.geometry, idx = g.index; if (!idx) return null;
  return { idx, pos: g.attributes.position as THREE.BufferAttribute, nrm: (g.attributes.normal as THREE.BufferAttribute) ?? null, uv: (g.attributes.uv as THREE.BufferAttribute) ?? null, uv1: (g.attributes.uv1 as THREE.BufferAttribute) ?? null };
}
function removeTris(m: THREE.Mesh, drop: Set<number>) {
  const g = m.geometry, idx = g.index!, keep: number[] = [];
  for (let t = 0; t < idx.count; t += 3) if (!drop.has(t)) keep.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
  const kept = new (idx.array.constructor as new (n: number) => Uint16Array | Uint32Array)(keep.length);
  kept.set(keep); g.setIndex(new THREE.BufferAttribute(kept, 1));
}
function buildMesh(list: Vtx[][], mat: THREE.Material | THREE.Material[], uv: boolean, uv1: boolean, name: string): THREE.Mesh | null {
  if (!list.length) return null;
  const n = list.length * 3, P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = uv ? new Float32Array(n * 2) : null, U1 = uv1 ? new Float32Array(n * 2) : null;
  let w = 0;
  for (const t of list) for (const v of t) { P.set(v.slice(0, 3), w * 3); N.set(v.slice(3, 6), w * 3); if (U) U.set(v.slice(6, 8), w * 2); if (U1) U1.set(v.slice(8, 10), w * 2); w++; }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  if (U) g.setAttribute("uv", new THREE.BufferAttribute(U, 2)); if (U1) g.setAttribute("uv1", new THREE.BufferAttribute(U1, 2));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat); m.name = name; m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false;
  return m;
}

export function cutLiftDoors(root: THREE.Object3D): LiftDoors | null {
  const L = LIFT_GEOM, S = L.slab;
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const group = new THREE.Group(); group.name = "lift_doors";
  const gL = new THREE.Group(), gR = new THREE.Group(); gL.name = "lift_leaf_L"; gR.name = "lift_leaf_R"; group.add(gL, gR);
  const stats = { left: 0, right: 0, frame: 0, steel: 0, pocket: 0, plaster: 0 };
  const planes: Plane[] = [{ axis: 0, c: L.x0 }, { axis: 0, c: L.xm }, { axis: 0, c: L.x1 }, { axis: 1, c: L.top }];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nm = new THREE.Matrix3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let bronzeSeen = 0;
  const apply: (() => void)[] = [];                                   // nothing is changed unless the whole cut is valid
  for (const mesh of meshes) {
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material, name = mat?.name ?? "", T = tris(mesh); if (!T) continue;
    const kind = /bronze/i.test(name) ? "bronze" : name === "steel" ? "steel" : name === "pocket" ? "pocket" : name === "plaster" ? "plaster" : null; if (!kind) continue;
    const mw = mesh.matrixWorld; nm.getNormalMatrix(mw);
    const drop = new Set<number>(), frame: Vtx[][] = [], left: Vtx[][] = [], right: Vtx[][] = [];
    for (let t = 0; t < T.idx.count; t += 3) {
      const i0 = T.idx.getX(t), i1 = T.idx.getX(t + 1), i2 = T.idx.getX(t + 2);
      a.fromBufferAttribute(T.pos, i0).applyMatrix4(mw); b.fromBufferAttribute(T.pos, i1).applyMatrix4(mw); c.fromBufferAttribute(T.pos, i2).applyMatrix4(mw);
      const cx = (a.x + b.x + c.x) / 3, py = -(a.z + b.z + c.z) / 3, pz = (a.y + b.y + c.y) / 3;       // plan x, plan y, height
      if (kind === "steel") { if (cx >= -4.86 && cx <= -3.77 && py >= 10.06 && py <= 10.14 && pz >= -0.02 && pz <= 2.32) { drop.add(t); stats.steel++; } continue; }
      if (kind === "pocket") { if (cx >= -4.33 && cx <= -4.29 && py >= 10.06 && py <= 10.14 && pz >= 0 && pz <= 2.3) { drop.add(t); stats.pocket++; } continue; }
      if (kind === "plaster") {
        const near = [a, b, c].every((p) => Math.abs(-p.z - L.blockY) < 0.005);
        if (near && cx >= -6.0 && cx <= -2.6) { e1.subVectors(b, a); e2.subVectors(c, a); const n = e1.cross(e2).normalize(); if (n.z > 0.9) { drop.add(t); stats.plaster++; } }   // normal +z (three) = towards the court
        continue;
      }
      if (!(cx >= S.x0 && cx <= S.x1 && py >= S.y0 && py <= S.y1 && pz >= S.z0 && pz <= S.z1)) continue;
      drop.add(t); bronzeSeen++;
      const vt = (p: THREE.Vector3, i: number): Vtx => {
        const n = T.nrm ? new THREE.Vector3().fromBufferAttribute(T.nrm, i).applyMatrix3(nm).normalize() : new THREE.Vector3(0, 0, 1);
        return [p.x, p.y, p.z, n.x, n.y, n.z, T.uv ? T.uv.getX(i) : 0, T.uv ? T.uv.getY(i) : 0, T.uv1 ? T.uv1.getX(i) : 0, T.uv1 ? T.uv1.getY(i) : 0];
      };
      for (const poly of splitByPlanes([vt(a, i0), vt(b, i1), vt(c, i2)], planes)) {
        const cen = polygonCentroid(poly), qx = cen[0], h = cen[1];
        const inOpening = qx > L.x0 && qx < L.x1 && h < L.top + 1e-6;
        for (const f of fan(poly)) (inOpening ? (qx < L.xm ? left : right) : frame).push(f);
      }
    }
    if (!drop.size) continue;
    apply.push(() => removeTris(mesh, drop));
    if (kind === "bronze") {
      const mk = (list: Vtx[][], n: string) => buildMesh(list, mesh.material, !!T.uv, !!T.uv1, n);
      const fm = mk(frame, "lift_frame_cut"), lm = mk(left, "lift_leaf_l"), rm = mk(right, "lift_leaf_r");
      if (fm) group.add(fm); if (lm) gL.add(lm); if (rm) gR.add(rm);
      stats.frame += frame.length; stats.left += left.length; stats.right += right.length;
    }
  }
  if (!bronzeSeen || !stats.left || !stats.right) { group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); return null; }
  for (const f of apply) f();
  const setOpen = (p: number) => {
    const push = L.push * smooth(p / 0.15), tr = L.travel * smooth((p - 0.08) / 0.92);
    gL.position.set(-tr, 0, -push); gR.position.set(tr, 0, -push);             // three z = -plan y: a positive push moves the leaf BEHIND the wall face
    gL.visible = gR.visible = true;
  };
  setOpen(0);
  return { group, setOpen, stats };
}
