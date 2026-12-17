import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ENSUITE_GAP, MARKED_STRIP, closeWallGap, relightStrip } from "@/lib/live3d/sheetFix";
import { MIRRORS, MIRROR_RANGE, mirrorNear } from "@/lib/live3d/mirrors";

/** A flat wall quad from x0 to x1, y 0 to h, at z, facing +z (dir 1) or -z (dir -1). uv1 = (x, y) / 10, uv = (x, y). */
function wall(x0: number, x1: number, z: number, dir: 1 | -1, h = 3.05): THREE.Mesh {
  const g = new THREE.BufferGeometry(), c = [[x0, 0], [x1, 0], [x1, h], [x0, h]];
  g.setAttribute("position", new THREE.Float32BufferAttribute(c.flatMap(([x, y]) => [x!, y!, z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(c.flatMap(([x, y]) => [x!, y!]), 2));
  g.setAttribute("uv1", new THREE.Float32BufferAttribute(c.flatMap(([x, y]) => [x! / 10, y! / 10]), 2));
  g.setIndex(dir === 1 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial());
}
const xs = (m: THREE.Mesh, name: string, k = 0) => { const a = m.geometry.attributes[name] as THREE.BufferAttribute; return Array.from({ length: a.count }, (_, i) => a.getComponent(i, k)); };

describe("closeWallGap: the en-suite wall the sales sheet draws continuous", () => {
  const [f0, f1] = ENSUITE_GAP.from, [t0, t1] = ENSUITE_GAP.to;
  it("stretches the neighbouring piece across the opening, keeping its light-map texels and the tile scale", () => {
    const patch = closeWallGap(wall(f0, f1, ENSUITE_GAP.z, -1))!;
    expect(Math.min(...xs(patch, "position"))).toBeCloseTo(t0, 5);
    expect(Math.max(...xs(patch, "position"))).toBeCloseTo(t1, 5);
    expect(Math.min(...xs(patch, "uv1"))).toBeCloseTo(f0 / 10, 5);
    expect(Math.max(...xs(patch, "uv1"))).toBeCloseTo(f1 / 10, 5);
    expect(Math.min(...xs(patch, "uv"))).toBeCloseTo(t0, 5);   // uv = x on this wall, so the patch carries its own x
  });
  it("stops under the lintel already standing over the opening, so the two never share a depth (z-fighting above the wardrobe)", () => {
    const piece = wall(f0, f1, ENSUITE_GAP.z, -1), lintel = wall(t0, t1, ENSUITE_GAP.z, -1);
    const lp = lintel.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < lp.count; i++) lp.setY(i, lp.getY(i) === 0 ? 2.4 : lp.getY(i));   // the face above the door head: y 2.4 to 3.05
    const both = new THREE.Mesh(mergeGeometries([piece.geometry, lintel.geometry]), piece.material);
    const patch = closeWallGap(both)!;
    expect(Math.max(...xs(patch, "position", 1))).toBeCloseTo(2.4, 5);
    expect(Math.min(...xs(patch, "position", 1))).toBeCloseTo(0, 5);
    expect(Math.min(...xs(patch, "position"))).toBeCloseTo(t0, 5);
    expect(Math.max(...xs(patch, "position"))).toBeCloseTo(t1, 5);
    // the light map is cut with it: the top of the patch samples the copied piece at 2.4 m, not at the ceiling
    expect(Math.max(...xs(patch, "uv1", 1))).toBeCloseTo(0.24, 5);
  });
  it("leaves every other wall alone: another plane, another stretch, the back face", () => {
    expect(closeWallGap(wall(f0, f1, ENSUITE_GAP.z + 0.15, -1))).toBeNull();
    expect(closeWallGap(wall(f0 + 1, f1 + 1, ENSUITE_GAP.z, -1))).toBeNull();
    expect(closeWallGap(wall(f0, f1, ENSUITE_GAP.z, 1))).toBeNull();
  });
});

describe("relightStrip: the marked strip beside the Toilet 2 door", () => {
  const [x0, x1] = MARKED_STRIP.x;
  it("takes its light-map coordinates from the wall beside it", () => {
    const patch = relightStrip(wall(-9, -7.43, MARKED_STRIP.z, 1))!;
    expect(Math.min(...xs(patch, "position"))).toBeCloseTo(x0, 5);
    expect(Math.max(...xs(patch, "position"))).toBeCloseTo(x1, 5);
    expect(Math.min(...xs(patch, "uv1"))).toBeCloseTo((x0 + MARKED_STRIP.from) / 10, 4);
    expect(Math.max(...xs(patch, "uv1"))).toBeCloseTo((x1 + MARKED_STRIP.from) / 10, 4);
    expect(Math.max(...xs(patch, "position", 2))).toBeGreaterThan(MARKED_STRIP.z);   // in front of the wall
  });
  it("is not made when there is no wall to copy from", () => {
    expect(relightStrip(wall(x0, x1, MARKED_STRIP.z, 1))).toBeNull();
    expect(relightStrip(wall(-9, -7.43, MARKED_STRIP.z - 0.5, 1))).toBeNull();
  });
});

describe("mirrors", () => {
  it("are given a reflection only from in front and within range", () => {
    for (const m of MIRRORS) {
      const at = (d: number) => mirrorNear(m, m.at[0] + m.out[0] * d, m.at[1] + m.out[1] * d);
      expect(at(1), m.id).toBe(true);
      expect(at(-1), m.id).toBe(false);
      expect(at(MIRROR_RANGE + 0.5), m.id).toBe(false);
    }
  });
});
