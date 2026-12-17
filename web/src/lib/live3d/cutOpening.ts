/*
 * Live 3D walk: cuts an opening out of a flat piece of a loaded mesh (the en-suite doorway, the shower niche). The listed triangles are split at the opening's
 * edges and the pieces inside it are dropped; the remaining pieces go into a child mesh with the same material and interpolated attributes. No asset changes.
 */
import * as THREE from "three";
import { fan, polygonCentroid, splitByPlanes, type Vtx } from "./liftClip";

/**
 * `at` = start offsets (in the index buffer) of the triangles to look at; `planes` = the opening's edges in world axes (0 x, 1 y, 2 z); `inside` says whether
 * a piece, given its centroid [x, y, z], lies in the opening. Returns false when no triangle reached into it (the mesh is then left as it was).
 */
export function cutOpening(mesh: THREE.Mesh, at: number[], planes: { axis: 0 | 1 | 2; c: number }[], inside: (centroid: number[]) => boolean, name: string): boolean {
  mesh.updateWorldMatrix(true, false);
  const g = mesh.geometry, idx = g.index!, names = Object.keys(g.attributes).filter((n) => n !== "position");
  const drop = new Set<number>(), keep: Vtx[][] = [], p = new THREE.Vector3();
  const falls = (piece: Vtx[]) => inside(polygonCentroid(piece));
  for (const t of at) {
    const verts = [0, 1, 2].map((k) => {
      const i = idx.getX(t + k); p.fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld);
      return [p.x, p.y, p.z, ...names.flatMap((n) => { const A = g.attributes[n] as THREE.BufferAttribute; return Array.from({ length: A.itemSize }, (_, c) => A.getComponent(i, c)); })];
    });
    const pieces = splitByPlanes(verts, planes);
    if (!pieces.some(falls)) continue;
    drop.add(t);
    for (const piece of pieces) if (!falls(piece)) keep.push(...fan(piece));
  }
  if (!drop.size) return false;
  const rest: number[] = [];
  for (let t = 0; t + 2 < idx.count; t += 3) if (!drop.has(t)) rest.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
  const inv = mesh.matrixWorld.clone().invert(), out: Record<string, number[]> = { position: [] };
  for (const tri of keep) for (const v of tri) {
    p.set(v[0]!, v[1]!, v[2]!).applyMatrix4(inv); out.position!.push(p.x, p.y, p.z);
    let o = 3; for (const n of names) { const s = (g.attributes[n] as THREE.BufferAttribute).itemSize; (out[n] ??= []).push(...v.slice(o, o + s)); o += s; }
  }
  g.setIndex(rest);
  if (!keep.length) return true;
  const ng = new THREE.BufferGeometry();
  for (const n of Object.keys(out)) ng.setAttribute(n, new THREE.Float32BufferAttribute(out[n]!, (g.attributes[n] as THREE.BufferAttribute).itemSize));
  ng.setIndex(out.position!.map((_, i) => i).slice(0, out.position!.length / 3));
  const patch = new THREE.Mesh(ng, mesh.material); patch.name = name;
  mesh.add(patch);
  return true;
}
