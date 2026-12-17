import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { dropCoveredTriangles, trimCoveredByLater } from "@/lib/live3d/dedupe";

/** quads on the plane z = 0, facing +z, as one indexed mesh */
function quads(...q: [number, number, number, number, number?][]): THREE.Mesh {
  const p: number[] = [], idx: number[] = [];
  for (const [x0, y0, x1, y1, z = 0] of q) {
    const s = p.length / 3;
    p.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z);
    idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  return new THREE.Mesh(g);
}

describe("dropCoveredTriangles", () => {
  it("drops a small face lying on a larger one", () => {
    const m = quads([0, 0, 2, 3], [1.8, 0, 2, 3]);
    expect(dropCoveredTriangles(m)).toBe(2);
    expect(m.geometry.index!.count).toBe(6);
  });
  it("keeps one of two identical faces", () => {
    const m = quads([0, 0, 2, 3], [0, 0, 2, 3]);
    expect(dropCoveredTriangles(m)).toBe(2);
    expect(m.geometry.index!.count).toBe(6);
  });
  it("keeps a face that fills a narrow gap between two larger ones", () => {
    const m = quads([0, 0, 2, 3], [2.01, 0, 4, 3], [1.5, 0, 2.5, 3]);   // 1 cm gap at x = 2 .. 2.01
    expect(dropCoveredTriangles(m)).toBe(0);
  });
  it("drops a face covered by two larger ones together", () => {
    const m = quads([0, 0, 2, 3], [2, 0, 4, 3], [1.5, 0, 2.5, 3]);
    expect(dropCoveredTriangles(m)).toBe(2);
  });
  it("touches only triangles inside the given box", () => {
    const m = quads([0, 0, 2, 3], [1.8, 0, 2, 3], [5, 0, 7, 3], [6.8, 0, 7, 3]);
    expect(dropCoveredTriangles(m, [new THREE.Box3(new THREE.Vector3(1.7, -0.1, -0.1), new THREE.Vector3(2.1, 3.1, 0.1))])).toBe(2);
    expect(m.geometry.index!.count).toBe(18);
  });
  it("keeps faces that only partly overlap or sit on another plane", () => {
    const m = quads([0, 0, 2, 3], [1.5, 0, 2.5, 3], [0, 0, 1, 1, 0.1]);
    expect(dropCoveredTriangles(m)).toBe(0);
  });
});
describe("trimCoveredByLater (flicker 2026-12-15: copies of one wall on one plane)", () => {
  /** quads on the plane z = 0 facing +z, each with a uv1 = (x / 10, y / 10) light-map uv */
  const quadsUv = (...q: [number, number, number, number][]) => {
    const m = quads(...q.map(([a, b, c, d]) => [a, b, c, d] as [number, number, number, number]));
    const p = m.geometry.attributes.position as THREE.BufferAttribute, uv1: number[] = [];
    for (let i = 0; i < p.count; i++) uv1.push(p.getX(i) / 10, p.getY(i) / 10);
    m.geometry.setAttribute("uv1", new THREE.Float32BufferAttribute(uv1, 2));
    return m;
  };
  const area = (m: THREE.Mesh, first = 0) => { const g = m.geometry, p = g.attributes.position as THREE.BufferAttribute, ix = g.index!; let s = 0; for (let t = first; t < ix.count; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, ix.getX(t + k))); s += new THREE.Vector3().subVectors(b!, a!).cross(new THREE.Vector3().subVectors(c!, a!)).length() / 2; } return s; };
  it("an earlier face partly under a later one keeps only the part outside it; the later face is untouched", () => {
    const m = quadsUv([0, 0, 2, 3], [1, 0, 4, 3]);   // first quad drawn first; the second covers its x 1..2
    const r = trimCoveredByLater(m);
    expect(r.trimmed).toBe(2); expect(r.dropped).toBe(0);
    expect(area(m)).toBeCloseTo(3 + 9, 3);           // 1 x 3 left of the first, 3 x 3 of the second: no overlap, no hole
    const g = m.geometry, p = g.attributes.position as THREE.BufferAttribute, u1 = g.attributes.uv1 as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { expect(u1.getX(i)).toBeCloseTo(p.getX(i) / 10, 5); expect(u1.getY(i)).toBeCloseTo(p.getY(i) / 10, 5); }   // attributes interpolated
    // the later quad's two triangles are still the first two left in the index (indices 4..7)
    expect(Array.from(g.index!.array).slice(0, 6)).toEqual([4, 5, 6, 4, 6, 7]);
  });
  it("an earlier face wholly under later ones goes; a later face under an earlier one stays (the later copy is what the depth test shows)", () => {
    const m = quadsUv([0, 0, 1, 3], [0, 0, 2, 3]);
    expect(trimCoveredByLater(m)).toEqual({ dropped: 2, trimmed: 0, pieces: 0 });
    expect(area(m)).toBeCloseTo(6, 4);
    const m2 = quadsUv([0, 0, 2, 3], [0, 0, 1, 3]);  // the small one is later: the big one keeps x 1..2 only
    const r2 = trimCoveredByLater(m2);
    expect(r2.dropped + r2.trimmed).toBeGreaterThan(0);
    expect(area(m2)).toBeCloseTo(6, 3);
  });
  it("a copy nearer the side the plane faces (0.3 mm proud) is the one shown, so it stays whole even when drawn first", () => {
    const m = quadsUv([0, 0, 2, 3], [1, 0, 4, 3]);
    const p = m.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < 4; i++) p.setZ(i, 0.0003);   // the first quad sits 0.3 mm in front (faces +z): it wins the depth test where they overlap
    const r = trimCoveredByLater(m);
    expect(r.trimmed).toBe(2);                         // the second quad is cut back to x 2..4
    expect(area(m)).toBeCloseTo(6 + 6, 3);
    expect(Array.from(m.geometry.index!.array).slice(0, 6)).toEqual([0, 1, 2, 0, 2, 3]);   // the first quad is untouched
  });
  it("keeps the facing, and leaves faces on other planes or facing the other way alone", () => {
    const m = quadsUv([0, 0, 2, 3], [1, 0, 4, 3]);
    trimCoveredByLater(m);
    const g = m.geometry, p = g.attributes.position as THREE.BufferAttribute, ix = g.index!;
    for (let t = 0; t < ix.count; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, ix.getX(t + k))); expect(new THREE.Vector3().subVectors(b!, a!).cross(new THREE.Vector3().subVectors(c!, a!)).z).toBeGreaterThan(0); }
    const off = quadsUv([0, 0, 2, 3], [1, 0, 4, 3]);
    (off.geometry.attributes.position as THREE.BufferAttribute).setZ(4, 0.01); (off.geometry.attributes.position as THREE.BufferAttribute).setZ(5, 0.01); (off.geometry.attributes.position as THREE.BufferAttribute).setZ(6, 0.01); (off.geometry.attributes.position as THREE.BufferAttribute).setZ(7, 0.01);
    expect(trimCoveredByLater(off)).toEqual({ dropped: 0, trimmed: 0, pieces: 0 });
  });
});
