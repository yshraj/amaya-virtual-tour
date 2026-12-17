import fs from "node:fs";
import * as THREE from "three";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu, KHRTextureTransform } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { beforeAll, describe, expect, it } from "vitest";
import { LIFT_GEOM, cutLiftDoors } from "../../../src/lib/live3d/liftLeaves";

// The cut runs on the REAL shell (public/live3d/simplex_v2_shell_ktx2.glb), decoded with gltf-transform and rebuilt as three meshes (positions, normals, uv, uv1, the node's world matrix, the
// material name). The synthetic test in w3_liftClip.test.ts proves the algorithm; this one proves the classification matches what the file really contains: if it did not, the ride would
// silently not start (start() returns false and the walk opens as before).
const FILE = "public/live3d/simplex_v2_shell_ktx2.glb";
let root: THREE.Group, built: { plaster: THREE.Mesh[]; bronze: THREE.Mesh[]; steel: THREE.Mesh[]; pocket: THREE.Mesh[] };

beforeAll(async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, KHRTextureBasisu, KHRTextureTransform]).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await io.read(FILE);
  root = new THREE.Group(); built = { plaster: [], bronze: [], steel: [], pocket: [] };
  const attr = (acc: { getCount(): number; getElement(i: number, t: number[]): number[] } | null, n: number) => {
    if (!acc) return null; const a = new Float32Array(acc.getCount() * n), t = new Array<number>(n).fill(0);
    for (let i = 0; i < acc.getCount(); i++) { acc.getElement(i, t); for (let k = 0; k < n; k++) a[i * n + k] = t[k]!; } return new THREE.BufferAttribute(a, n);
  };
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial()?.getName() ?? ""; if (!/^(bronze|steel|pocket|plaster)$/.test(name)) continue;
      const g = new THREE.BufferGeometry(), pos = attr(prim.getAttribute("POSITION"), 3)!, idx = prim.getIndices();
      g.setAttribute("position", pos); const nrm = attr(prim.getAttribute("NORMAL"), 3), uv = attr(prim.getAttribute("TEXCOORD_0"), 2), uv1 = attr(prim.getAttribute("TEXCOORD_1"), 2);
      if (nrm) g.setAttribute("normal", nrm); if (uv) g.setAttribute("uv", uv); if (uv1) g.setAttribute("uv1", uv1);
      g.setIndex(Array.from({ length: idx ? idx.getCount() : pos.count }, (_, i) => (idx ? idx.getScalar(i) : i)));
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name, side: THREE.DoubleSide }));
      m.matrixAutoUpdate = false; m.matrix.fromArray(node.getWorldMatrix()); m.name = node.getName(); root.add(m);
      (built[name as keyof typeof built] as THREE.Mesh[]).push(m);
    }
  }
}, 60000);

const planTris = (m: THREE.Mesh) => {
  const p = m.geometry.attributes.position as THREE.BufferAttribute, idx = m.geometry.index!, out: { key: string; ys: number[]; xs: number[]; zs: number[] }[] = [], v = new THREE.Vector3();
  m.updateMatrixWorld(true);
  for (let t = 0; t < idx.count; t += 3) {
    const xs: number[] = [], ys: number[] = [], zs: number[] = [];
    for (let k = 0; k < 3; k++) { v.fromBufferAttribute(p, idx.getX(t + k)).applyMatrix4(m.matrixWorld); xs.push(v.x); ys.push(-v.z); zs.push(v.y); }
    out.push({ key: `${xs.map((x) => x.toFixed(4))}|${ys.map((y) => y.toFixed(4))}|${zs.map((z) => z.toFixed(4))}`, xs, ys, zs });
  }
  return out;
};

describe("W3 lift door cut on the real shell", () => {
  it("finds the slab, the steel leaves, the seam and the plaster face, and opens the doorway", () => {
    expect(built.bronze.length).toBeGreaterThan(0); expect(built.steel.length).toBeGreaterThan(0);
    const before = built.plaster.map(planTris);
    const d = cutLiftDoors(root);
    expect(d, "cutLiftDoors found the lift doors in the shell").not.toBeNull();
    const st = d!.stats;
    expect(st.left).toBeGreaterThan(0); expect(st.right).toBeGreaterThan(0); expect(st.frame).toBeGreaterThan(0);
    expect(st.steel).toBe(188); expect(st.pocket).toBe(12); expect(st.plaster).toBeGreaterThan(0);
    // every plaster triangle that was taken out lies on the lift block's court-facing face
    built.plaster.forEach((m, i) => {
      const after = new Set(planTris(m).map((t) => t.key));
      for (const t of before[i]!) if (!after.has(t.key)) {
        expect(t.ys.every((y) => Math.abs(y - LIFT_GEOM.blockY) < 0.005)).toBe(true);
        expect(t.xs.every((x) => x >= -6.0 && x <= -2.6)).toBe(true); expect(t.zs.every((z) => z >= -0.01 && z <= 3.06)).toBe(true);
      }
    });
    // the leaves are inside the door opening and 2.3 m tall; the call button's triangles stay in the source mesh
    const L = d!.group.children[0]!.children[0] as THREE.Mesh, R = d!.group.children[1]!.children[0] as THREE.Mesh;
    for (const m of [L, R]) m.geometry.computeBoundingBox();
    expect(L.geometry.boundingBox!.min.x).toBeGreaterThanOrEqual(LIFT_GEOM.x0 - 1e-6); expect(R.geometry.boundingBox!.max.x).toBeLessThanOrEqual(LIFT_GEOM.x1 + 1e-6);
    expect(Math.max(L.geometry.boundingBox!.max.y, R.geometry.boundingBox!.max.y)).toBeLessThanOrEqual(LIFT_GEOM.top + 1e-6);
    const buttons = built.bronze.flatMap(planTris).filter((t) => t.xs.every((x) => x > -3.7 && x < -3.5) && t.zs.every((z) => z > 1 && z < 1.35));
    expect(buttons.length).toBeGreaterThan(20);
    // with the leaves slid open, a ray from the court through each part of the doorway meets nothing for 2.4 m (the car's depth lies beyond: 10.25 .. 12.05)
    root.add(d!.group); d!.setOpen(1); root.updateMatrixWorld(true);
    const rc = new THREE.Raycaster();
    for (const x of [-4.6, -4.315, -4.0]) for (const z of [0.6, 1.2, 2.1]) {
      rc.set(new THREE.Vector3(x, z, -9.0), new THREE.Vector3(0, 0, -1));
      const hits = rc.intersectObject(root, true).filter((h) => h.distance > 0.9 && h.distance < 3.3);   // plan y 9.9 .. 12.3
      expect(hits.map((h) => `${(h.object as THREE.Mesh).name}@${(9 + h.distance).toFixed(2)}`), `ray x ${x} z ${z}`).toEqual([]);
    }
    // closed again, the leaves are in the doorway (a ray at x -4.6 meets one of them near y 10.06)
    d!.setOpen(0); root.updateMatrixWorld(true);
    rc.set(new THREE.Vector3(-4.6, 1.2, -9.0), new THREE.Vector3(0, 0, -1));
    const h0 = rc.intersectObject(root, true)[0]!; expect(9 + h0.distance).toBeCloseTo(10.06, 2);
  }, 60000);
});
