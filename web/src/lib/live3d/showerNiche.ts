/*
 * Live 3D walk: the Toilet 2 shower niche. The model draws it as a flat near-black box standing 2 cm proud of the marble (home "t2_niche"), which reads as a
 * black tile stuck on the wall. It is shown here as what it stands for: a shallow recess in the marble, lined in the room's bronze. A frame fixed to the wall
 * (the first attempt) read as an empty picture frame, twice with the mirror. Same place and size; nothing in the asset files changes.
 */
import * as THREE from "three";
import { cutOpening } from "./cutOpening";

/** plan metres (x east, y north, z up), from the scene script: box("t2_niche", ..., -9.45, 4.2, 1.1, -9.43, 4.5, 1.4). depth = how far the recess goes into the wall. */
export const NICHE = { wall: -9.45, front: -9.43, y0: 4.2, y1: 4.5, z0: 1.1, z1: 1.4, depth: 0.09, edge: 0.008 };   // edge = the shelf lip

type P3 = [number, number, number]; // plan x, y, z

export function openShowerNiche(root: THREE.Object3D): boolean {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = []; root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const matOf = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material[0]! : m.material);
  const bronze = meshes.find((m) => matOf(m).name === "bronze");
  if (!bronze) return false;
  // the marble wall the niche sits in, and how to read both its maps at any point of its plane
  const wall = marbleAt(meshes.filter((m) => matOf(m).name === "travertine"));
  if (!wall) return false;
  const p = new THREE.Vector3(), t = 0.008;
  const inBox = () => p.x >= NICHE.wall - t && p.x <= NICHE.front + t && -p.z >= NICHE.y0 - t && -p.z <= NICHE.y1 + t && p.y >= NICHE.z0 - t && p.y <= NICHE.z1 + t;
  let found = false;
  for (const mesh of meshes) {
    if (matOf(mesh).name !== "pocket") continue;
    const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, idx = g.index;
    if (!idx) continue;
    const keep: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      let inside = true;
      for (let k = 0; k < 3; k++) { p.fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(mesh.matrixWorld); inside &&= inBox(); }
      if (!inside) keep.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
    }
    if (keep.length === idx.count) continue;
    found = true; g.setIndex(keep);
  }
  if (!found) return false;

  // the hole in the wall face
  const { y0, y1, z0, z1, depth, edge } = NICHE, x = NICHE.wall, back = x - depth, w = y1 - y0;
  cutOpening(wall.mesh, wall.triangles, [{ axis: 2, c: -y1 }, { axis: 2, c: -y0 }, { axis: 1, c: z0 }, { axis: 1, c: z1 }], (c) => -c[2]! > y0 && -c[2]! < y1 && c[1]! > z0 && c[1]! < z1, "sheetfix_niche_wall");

  // five faces of the recess: the back in the wall's marble, a bronze lining round it (without the darker lining the recess reads as a frame on a flat wall).
  // The wall behind the old box got no light in the bake, so light is read from the wall just beside the niche.
  const side = w * 1.4;
  const marble = (matOf(wall.mesh) as THREE.MeshStandardMaterial).clone(); marble.color.multiplyScalar(0.36);
  const soffit = (bronze.material as THREE.MeshStandardMaterial).clone(); soffit.color.multiplyScalar(0.45);
  const face = (name: string, mat: THREE.Material, corners: P3[], uvAt: [number, number][]) => {
    const P: number[] = [], A: number[] = [], B: number[] = [];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const c = corners[i]!, [u, v] = uvAt[i]!;
      P.push(c[0], c[2], -c[1]); A.push(...wall.uv(u, v)); B.push(...wall.uv1(u + side, v));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(A, 2)); g.setAttribute("uv1", new THREE.Float32BufferAttribute(B, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.name = name; root.add(m);
  };
  const flat: [number, number][] = [[y0, z0], [y1, z0], [y1, z1], [y0, z1]];
  face("sheetfix_niche_back", marble, [[back, y0, z0], [back, y1, z0], [back, y1, z1], [back, y0, z1]], flat);
  face("sheetfix_niche_ledge", bronze.material as THREE.Material, [[x, y0, z0], [x, y1, z0], [back, y1, z0], [back, y0, z0]], [[y0, z0], [y1, z0], [y1, z0 + depth], [y0, z0 + depth]]);
  face("sheetfix_niche_soffit", soffit, [[back, y0, z1], [back, y1, z1], [x, y1, z1], [x, y0, z1]], [[y0, z1 - depth], [y1, z1 - depth], [y1, z1], [y0, z1]]);
  face("sheetfix_niche_south", bronze.material as THREE.Material, [[x, y0, z0], [back, y0, z0], [back, y0, z1], [x, y0, z1]], [[y0, z0], [y0 + depth, z0], [y0 + depth, z1], [y0, z1]]);
  face("sheetfix_niche_north", bronze.material as THREE.Material, [[back, y1, z0], [x, y1, z0], [x, y1, z1], [back, y1, z1]], [[y1 - depth, z0], [y1, z0], [y1, z1], [y1 - depth, z1]]);

  // the shelf's front lip only: a bronze outline round the opening read as an empty picture frame
  const g = new THREE.BoxGeometry(0.006, edge * 1.5, w);
  const light = wall.uv1(y0 + w / 2 + side, (z0 + z1) / 2);
  g.setAttribute("uv1", new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position!.count }, () => light).flat(), 2));
  const lip = new THREE.Mesh(g, bronze.material); lip.name = "sheetfix_niche"; lip.position.set(x + 0.003, z0 - edge * 0.75, -(y0 + w / 2)); root.add(lip);
  return true;
}

/** The travertine wall triangles on the niche's plane: the mesh, their offsets, and readers for both texture coordinate sets at (plan y, height). */
function marbleAt(walls: THREE.Mesh[]) {
  const ym = (NICHE.y0 + NICHE.y1) / 2, zm = (NICHE.z0 + NICHE.z1) / 2, v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], bary = new THREE.Vector3();
  for (const mesh of walls) {
    const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, idx = g.index;
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined, uv1 = g.attributes.uv1 as THREE.BufferAttribute | undefined;
    if (!idx || !uv || !uv1) continue;
    const triangles: number[] = []; let tri: THREE.Triangle | null = null, at = 0;
    for (let i = 0; i < idx.count; i += 3) {
      for (let k = 0; k < 3; k++) v[k]!.fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(mesh.matrixWorld);
      if (v.some((q) => Math.abs(q.x - NICHE.wall) > 0.005)) continue;
      triangles.push(i);
      const t = new THREE.Triangle(v[0]!.clone(), v[1]!.clone(), v[2]!.clone());
      if (!tri && t.getBarycoord(new THREE.Vector3(NICHE.wall, zm, -ym), bary) && bary.x >= 0 && bary.y >= 0 && bary.z >= 0) { tri = t; at = i; }
    }
    if (!tri) continue;
    // both maps are linear across this flat wall triangle, so any point of the wall plane can be read from its corners
    const corner = [0, 1, 2].map((k) => idx.getX(at + k)), found = tri;
    const read = (a: THREE.BufferAttribute) => (y: number, z: number): [number, number] => {
      found.getBarycoord(new THREE.Vector3(NICHE.wall, z, -y), bary);
      const w = [bary.x, bary.y, bary.z];
      return [0, 1].map((c) => w.reduce((s, wk, k) => s + wk * a.getComponent(corner[k]!, c), 0)) as [number, number];
    };
    return { mesh, triangles, uv: read(uv), uv1: read(uv1) };
  }
  return null;
}
