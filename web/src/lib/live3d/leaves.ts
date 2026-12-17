/*
 * Live 3D walk: cut a door leaf out of the merged model so it can swing (software only, nothing in the asset files changes).
 *
 * The baked GLB merges every object that shares a material into one mesh, so a door leaf is a set of triangles inside a bigger mesh. A leaf is found by
 * where its triangles sit: the centroid inside the leaf's baked box (the open hull from nav.json, 2 cm tolerance) in a mesh whose material is a door
 * material; the handle is the bronze triangles within 8 cm of the leaf between 0.55 and 1.95 m (the main door's pull runs from 0.6 to 1.9 m; its two end caps must travel with it). The cut triangles are removed from their source mesh (index
 * buffer only) and rebuilt as a new mesh, with the SAME material (so the baked light map and the later quality upgrade apply to it as before), in a
 * group whose origin is the hinge. The light map was baked with the leaf in its open pose; a closed leaf shows that same light (documented limit).
 */
import * as THREE from "three";
import type { Pt } from "./collision";
import { hullBox, rad, type DoorDef } from "./doors";

const LEAF_MAT = /^(oak_v[xy]|walnut_v[xy]|oak|walnut)$/;
const PULL_MAT = /bronze|brass/i;

export interface Leaf { group: THREE.Group; triangles: number; meshes: number }

export function cutLeaf(root: THREE.Object3D, def: DoorDef, baked: Pt[], extra: { castShadow?: boolean; flatLight?: boolean; wallLight?: boolean; edgeOwn?: boolean } = {}): Leaf | null {
  root.updateMatrixWorld(true);
  const leafBox = hullBox(baked, 0.02), pullBox = hullBox(baked, 0.08);
  const hx = def.hinge[0], hz = -def.hinge[1];
  const group = new THREE.Group(); group.name = `leaf:${def.id}`; group.position.set(hx, 0, hz);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  let total = 0, meshes = 0;
  const targets: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) targets.push(o as THREE.Mesh); });
  // wallLight: the light the walls beside the doorway received (see the group loop below). Collected once per door from the meshes that are not door leaves:
  // plan position, plan normal and the light-map coordinate of every wall triangle within 1.6 m of the hinge.
  const near: { x: number; y: number; z: number; nx: number; ny: number; u: number; v: number }[] = [];
  if (extra.wallLight) {
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    for (const mesh of targets) {
      const mt = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
      if (LEAF_MAT.test(mt.name) || PULL_MAT.test(mt.name)) continue;
      const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, uv1 = g.attributes.uv1 as THREE.BufferAttribute | undefined, idx = g.index;
      if (!uv1 || !idx) continue;
      const mw = mesh.matrixWorld;
      for (let t = 0; t < idx.count; t += 3) {
        A.fromBufferAttribute(pos, idx.getX(t)).applyMatrix4(mw);
        if (Math.abs(A.x - hx) > 1.8 || Math.abs(A.z - hz) > 1.8) continue;                 // cheap reject on the first vertex
        B.fromBufferAttribute(pos, idx.getX(t + 1)).applyMatrix4(mw); C.fromBufferAttribute(pos, idx.getX(t + 2)).applyMatrix4(mw);
        e1.subVectors(B, A); e2.subVectors(C, A); const nrm = e1.cross(e2); const len = nrm.length(); if (len < 1e-9) continue; nrm.multiplyScalar(1 / len);
        if (Math.abs(nrm.y) > 0.3) continue;                                                   // vertical faces only
        const cx = (A.x + B.x + C.x) / 3, cy = (A.y + B.y + C.y) / 3, cz = (A.z + B.z + C.z) / 3;
        if (cy < 0.2 || cy > 2.2) continue;
        near.push({ x: cx, y: -cz, z: cy, nx: nrm.x, ny: -nrm.z, u: (uv1.getX(idx.getX(t)) + uv1.getX(idx.getX(t + 1)) + uv1.getX(idx.getX(t + 2))) / 3, v: (uv1.getY(idx.getX(t)) + uv1.getY(idx.getX(t + 1)) + uv1.getY(idx.getX(t + 2))) / 3 });
      }
    }
  }
  for (const mesh of targets) {
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    const isLeafMat = LEAF_MAT.test(mat.name), isPullMat = PULL_MAT.test(mat.name);
    if (!isLeafMat && !isPullMat) continue;
    const g = mesh.geometry, pos = g.attributes.position as THREE.BufferAttribute, idx = g.index;
    if (!idx) continue;
    const box = isLeafMat ? leafBox : pullBox, zlo = isLeafMat ? -0.02 : 0.55, zhi = isLeafMat ? 2.45 : 1.95;
    const mw = mesh.matrixWorld, take: number[] = [], keep: number[] = [];
    const tri = new THREE.Vector3(), c = new THREE.Vector3();
    for (let t = 0; t < idx.count; t += 3) {
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++) { tri.fromBufferAttribute(pos, idx.getX(t + k)).applyMatrix4(mw); c.add(tri); }
      c.multiplyScalar(1 / 3);                                             // world (three): x east, y up, z = -plan y
      const px = c.x, py = -c.z, pz = c.y;
      if (px >= box.x0 && px <= box.x1 && py >= box.y0 && py <= box.y1 && pz >= zlo && pz <= zhi) take.push(t); else keep.push(t);
    }
    if (!take.length) continue;
    if (isPullMat && take.length > 600) continue;                          // a bronze mesh with that many triangles near the leaf is not a handle: leave it
    // build the leaf mesh (non-indexed, world positions relative to the hinge)
    const n3 = take.length * 3, P = new Float32Array(n3 * 3), N = g.attributes.normal ? new Float32Array(n3 * 3) : null;
    const UV = g.attributes.uv ? new Float32Array(n3 * 2) : null, UV1 = g.attributes.uv1 ? new Float32Array(n3 * 2) : null;
    nm.getNormalMatrix(mw);
    let w = 0;
    for (const t of take) for (let k = 0; k < 3; k++, w++) {
      const vi = idx.getX(t + k);
      p.fromBufferAttribute(pos, vi).applyMatrix4(mw); P[w * 3] = p.x - hx; P[w * 3 + 1] = p.y; P[w * 3 + 2] = p.z - hz;
      if (N) { n.fromBufferAttribute(g.attributes.normal as THREE.BufferAttribute, vi).applyMatrix3(nm).normalize(); N[w * 3] = n.x; N[w * 3 + 1] = n.y; N[w * 3 + 2] = n.z; }
      if (UV) { const a = g.attributes.uv as THREE.BufferAttribute; UV[w * 2] = a.getX(vi); UV[w * 2 + 1] = a.getY(vi); }
      if (UV1) { const a = g.attributes.uv1 as THREE.BufferAttribute; UV1[w * 2] = a.getX(vi); UV1[w * 2 + 1] = a.getY(vi); }
    }
    const ng = new THREE.BufferGeometry();
    // the light map was baked with the leaf in its OPEN pose, tucked against a wall: its texels are darker towards the hinge edge. A closed leaf stands in the
    // doorway, so that smear reads as a dirty edge. flatLight gives each flat face of the leaf ONE light value (the mean of its baked texels): no gradient,
    // no extra texture, no new shader, no cost at load beyond this loop.
    if (extra.flatLight && UV1 && N) {
      const grp = new Map<string, { sx: number; sy: number; n: number; idx: number[] }>();
      for (let v = 0; v < n3; v++) { const key = `${Math.round(N[v * 3]! * 3)},${Math.round(N[v * 3 + 1]! * 3)},${Math.round(N[v * 3 + 2]! * 3)}`; let g = grp.get(key); if (!g) grp.set(key, (g = { sx: 0, sy: 0, n: 0, idx: [] })); g.sx += UV1[v * 2]!; g.sy += UV1[v * 2 + 1]!; g.n++; g.idx.push(v); }
      for (const g of grp.values()) for (const v of g.idx) { UV1[v * 2] = g.sx / g.n; UV1[v * 2 + 1] = g.sy / g.n; }
    }
    // The face that rested against a wall in the baked open pose has little or no light (a closed door showed a near-black or brown leaf from one side): each of
    // its corners takes the light-map coordinate of the matching corner of the opposite face. def.wallSide is that face's plan normal in the open pose
    // (world: x east, z = -plan y).
    if (def.wallSide && UV1 && N) {
      const [wx, wy] = def.wallSide, along = (v: number) => N[v * 3]! * wx - N[v * 3 + 2]! * wy;
      const lit: number[] = [];
      for (let v = 0; v < n3; v++) if (along(v) < -0.9) lit.push(v);
      // distance in the plane of the face only (the leaf's thickness, along the normal, is ignored)
      const off = (i: number, j: number) => Math.hypot((P[i * 3]! - P[j * 3]!) * wy + (P[i * 3 + 2]! - P[j * 3 + 2]!) * wx, P[i * 3 + 1]! - P[j * 3 + 1]!);
      if (lit.length) for (let v = 0; v < n3; v++) if (along(v) > 0.9) {
        let best = lit[0]!;
        for (const j of lit) if (off(v, j) < off(v, best)) best = j;
        UV1[v * 2] = UV1[best * 2]!; UV1[v * 2 + 1] = UV1[best * 2 + 1]!;
      }
    }
    // The narrow edges of a flat-lit leaf have only slivers of light map, and their mean coordinate can land on an unlit texel (a black band down the
    // Bedroom 3 door). They take the light of the big face that faces the room.
    if (extra.flatLight && !extra.edgeOwn && UV1 && N) shareFaceLight(P, N, UV1, def.wallSide);
    // wallLight: each vertical face of the leaf takes the light value of the wall beside the doorway on the SAME side, found where the closed leaf stands
    // (the baked texels of the leaf sit where the open leaf was, tucked against a wall in the dark, which made some leaves much darker than their walls).
    // Per face: the wall triangles that face the same way, lie within 0.25 m of the face plane and within 1.1 m sideways; the nearest one fixes the light-map
    // island and the value is the mean over the ones in that island. A face with no such wall keeps its own light.
    if (extra.wallLight && UV1 && N && near.length) {
      const cs = Math.cos(rad(-def.open)), sn = Math.sin(rad(-def.open));
      const rot = (x: number, y: number): [number, number] => { const dx = x - def.hinge[0], dy = y - def.hinge[1]; return [def.hinge[0] + dx * cs - dy * sn, def.hinge[1] + dx * sn + dy * cs]; };
      const grp = new Map<string, { nx: number; ny: number; nz: number; px: number; py: number; n: number; idx: number[] }>();
      for (let v = 0; v < n3; v++) {
        const key = `${Math.round(N[v * 3]! * 3)},${Math.round(N[v * 3 + 1]! * 3)},${Math.round(N[v * 3 + 2]! * 3)}`; let q = grp.get(key);
        if (!q) grp.set(key, (q = { nx: 0, ny: 0, nz: 0, px: 0, py: 0, n: 0, idx: [] }));
        q.nx += N[v * 3]!; q.ny += N[v * 3 + 1]!; q.nz += N[v * 3 + 2]!; q.px += P[v * 3]! + hx; q.py += -(P[v * 3 + 2]! + hz); q.n++; q.idx.push(v);
      }
      for (const q of grp.values()) {
        const l = Math.hypot(q.nx, q.ny, q.nz) || 1; if (Math.abs(q.ny / l) > 0.5) continue;       // top and bottom edges keep their own light
        const [cx, cy] = rot(q.px / q.n, q.py / q.n), nr = rot(q.nx / l + def.hinge[0], -q.nz / l + def.hinge[1]), nx = nr[0] - def.hinge[0], ny = nr[1] - def.hinge[1];
        const c: { d: number; u: number; v: number }[] = [];
        for (const w of near) {
          if (w.nx * nx + w.ny * ny < 0.9) continue;
          const dx = w.x - cx, dy = w.y - cy, along = dx * nx + dy * ny, side = Math.abs(-dx * ny + dy * nx);
          if (along < -0.05 || along > 0.25 || side > 1.1 || side < 0.3) continue;               // beside the leaf, not the leaf's own span
          c.push({ d: side, u: w.u, v: w.v });
        }
        if (!c.length) continue;
        c.sort((a, b) => a.d - b.d); const r0 = c[0]!; let su = 0, sv = 0, k = 0;
        for (const e of c) if (Math.abs(e.u - r0.u) < 0.02 && Math.abs(e.v - r0.v) < 0.02) { su += e.u; sv += e.v; k++; }
        for (const v of q.idx) { UV1[v * 2] = su / k; UV1[v * 2 + 1] = sv / k; }
      }
    }
    ng.setAttribute("position", new THREE.BufferAttribute(P, 3));
    if (N) ng.setAttribute("normal", new THREE.BufferAttribute(N, 3));
    if (UV) ng.setAttribute("uv", new THREE.BufferAttribute(UV, 2));
    if (UV1) ng.setAttribute("uv1", new THREE.BufferAttribute(UV1, 2));
    ng.computeBoundingSphere();
    const lm = new THREE.Mesh(ng, mesh.material);
    lm.castShadow = extra.castShadow ?? true; lm.receiveShadow = true; lm.frustumCulled = false;
    group.add(lm); total += take.length; meshes++;
    // take the triangles out of the source mesh: keep the rest, in the same index type
    const kept = new (idx.array.constructor as new (n: number) => Uint16Array | Uint32Array)(keep.length * 3);
    let o = 0; for (const t of keep) { kept[o++] = idx.getX(t); kept[o++] = idx.getX(t + 1); kept[o++] = idx.getX(t + 2); }
    g.setIndex(new THREE.BufferAttribute(kept, 1));
  }
  return meshes ? { group, triangles: total, meshes } : null;
}

/**
 * Gives every vertex that is not on one of the two big faces of a leaf the light-map coordinate of one big face (the one away from the wall it rested
 * against, when known). Non-indexed triangles; N per vertex; a leaf's big faces have the largest area.
 */
export function shareFaceLight(P: Float32Array, N: Float32Array, UV1: Float32Array, wallSide?: readonly [number, number]): void {
  const key = (v: number) => `${Math.round(N[v * 3]! * 3)},${Math.round(N[v * 3 + 1]! * 3)},${Math.round(N[v * 3 + 2]! * 3)}`;
  const faces = new Map<string, { area: number; v: number }>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = P.length / 3;
  for (let t = 0; t + 2 < n; t += 3) {
    a.fromArray(P, t * 3); b.fromArray(P, (t + 1) * 3); c.fromArray(P, (t + 2) * 3);
    const third = b.sub(a).cross(c.sub(a)).length() / 6;
    for (let v = t; v < t + 3; v++) { const f = faces.get(key(v)); if (f) f.area += third; else faces.set(key(v), { area: third, v }); }
  }
  const largest = Math.max(...[...faces.values()].map((f) => f.area));
  const big = [...faces].filter(([, f]) => f.area > largest / 2);
  // wallSide is plan (x, y); world z is -y. The face towards the wall has a normal along +wallSide.
  const lit = (wallSide && big.find(([, f]) => N[f.v * 3]! * wallSide[0] - N[f.v * 3 + 2]! * wallSide[1] < -0.9)) || big[0];
  if (!lit) return;
  const u = UV1[lit[1].v * 2]!, w = UV1[lit[1].v * 2 + 1]!, own = new Set(big.map(([k]) => k));
  for (let v = 0; v < n; v++) if (!own.has(key(v))) { UV1[v * 2] = u; UV1[v * 2 + 1] = w; }
}
