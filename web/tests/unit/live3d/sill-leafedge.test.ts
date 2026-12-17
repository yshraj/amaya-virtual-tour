import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TOILET2_SILL, relightSill } from "@/lib/live3d/sheetFix";
import { shareFaceLight } from "@/lib/live3d/leaves";

/** A flat floor quad at height y; uv1 = (x, z) / 100 + `tag`. */
function floor(x0: number, x1: number, z0: number, z1: number, y = 0, tag = 0): THREE.Mesh {
  const g = new THREE.BufferGeometry(), c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  g.setAttribute("position", new THREE.Float32BufferAttribute(c.flatMap(([x, z]) => [x!, y, z!]), 3));
  g.setAttribute("uv1", new THREE.Float32BufferAttribute(c.flatMap(([x, z]) => [x! / 100 + tag, z! / 100 + tag]), 2));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial());
}
const uv1 = (m: THREE.Mesh) => Array.from((m.geometry.attributes.uv1 as THREE.BufferAttribute).array);

describe("relightSill: the Toilet 2 doorway floor strips", () => {
  const [x0, x1] = TOILET2_SILL.x, [z0, z1] = TOILET2_SILL.z, mid = (z0 + z1) / 2;
  it("gives each strip the light of the floor on its own side, the topmost one, and leaves the big floors alone", () => {
    const bedStrip = floor(x0, x1, mid, z1, 0, 0.5), wcStrip = floor(x0, x1, z0, mid, 0, 0.5);
    const bed = floor(-9, -5, z1, -1), wc = floor(-9, -5, -6, z0, 0.0005), under = floor(-9, -5, -6, z0, 0.0001, 0.3);
    const root = new THREE.Group(); root.add(bedStrip, wcStrip, bed, wc, under);
    const before = [uv1(bed), uv1(wc)];
    expect(relightSill(root)).toBe(4);
    const zs = (m: THREE.Mesh) => uv1(m).filter((_, i) => i % 2 === 1);
    zs(bedStrip).forEach((v) => expect(v).toBeCloseTo(TOILET2_SILL.bedZ / 100, 5));
    zs(wcStrip).forEach((v) => expect(v).toBeCloseTo(TOILET2_SILL.wcZ / 100, 5));
    expect([uv1(bed), uv1(wc)]).toEqual(before);
  });
  it("changes nothing where there is no floor to copy from, or away from the doorway", () => {
    const strip = floor(x0, x1, mid, z1), elsewhere = floor(x0 + 3, x1 + 3, mid, z1);
    const root = new THREE.Group(); root.add(strip, elsewhere);
    const before = [uv1(strip), uv1(elsewhere)];
    expect(relightSill(root)).toBe(0);
    expect([uv1(strip), uv1(elsewhere)]).toEqual(before);
  });
});

describe("shareFaceLight: the edges of a flat-lit door leaf", () => {
  // two big faces (normals +x and -x) and one narrow edge (normal +z), as non-indexed triangles
  const tri = (pts: number[][], n: number[], uv: number[]) => ({ P: pts.flat(), N: [n, n, n].flat(), U: [uv, uv, uv].flat() });
  const parts = [
    tri([[0.02, 0, 0], [0.02, 2, 0], [0.02, 0, 1]], [1, 0, 0], [0.1, 0.1]),
    tri([[-0.02, 0, 0], [-0.02, 2, 0], [-0.02, 0, 1]], [-1, 0, 0], [0.2, 0.2]),
    tri([[-0.02, 0, 1], [0.02, 0, 1], [0.02, 2, 1]], [0, 0, 1], [0.9, 0.9]),
  ];
  const make = () => ({ P: new Float32Array(parts.flatMap((p) => p.P)), N: new Float32Array(parts.flatMap((p) => p.N)), U: new Float32Array(parts.flatMap((p) => p.U)) });
  it("the edge takes the light of the face away from the wall; the big faces keep theirs", () => {
    const { P, N, U } = make();
    shareFaceLight(P, N, U, [1, 0]);
    expect(U[0]).toBeCloseTo(0.1); expect(U[6]).toBeCloseTo(0.2); expect(U[12]).toBeCloseTo(0.2); expect(U[17]).toBeCloseTo(0.2);
  });
  it("without a wall side it takes one of the big faces", () => {
    const { P, N, U } = make();
    shareFaceLight(P, N, U);
    expect(U[12]).toBeCloseTo(0.1);
  });
});
