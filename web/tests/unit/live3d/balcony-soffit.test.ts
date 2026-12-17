// 2026-12-14: the balcony ceiling's outer edge showed a sawtooth because the two balcony soffits, the roof slab and the slab edge all lay at 3.05 m.
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { describe, expect, it } from "vitest";

describe("balcony ceiling", () => {
  it("has nothing lying in the same plane as the balcony soffits", async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
    const root = (await io.read("public/live3d/simplex_v2_shell_ktx2.glb")).getRoot();
    // downward faces over the balcony (plan x -0.35..5.66, y -1.62..0), by height
    const heights: number[] = [];
    for (const node of root.listNodes()) {
      const mesh = node.getMesh(); if (!mesh) continue;
      const W = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const idx = prim.getIndices()!, pos = prim.getAttribute("POSITION")!;
        for (let i = 0; i < idx.getCount(); i += 3) {
          const verts = [0, 1, 2].map((k) => {
            const raw = pos.getElement(idx.getScalar(i + k), [0, 0, 0]) as [number, number, number];
            const [x, y, z] = raw;
            return [W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]] as const;
          });
          const [a, b, c] = verts as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
          const h = [a[1]!, b[1]!, c[1]!];
          if (Math.max(...h) - Math.min(...h) > 0.0005 || h[0]! < 3.03 || h[0]! > 3.06) continue;
          const ux = b[0]! - a[0]!, uz = b[2]! - a[2]!, vx = c[0]! - a[0]!, vz = c[2]! - a[2]!;
          const down = uz * vx - ux * vz < 0;
          const area = Math.abs(ux * vz - uz * vx) / 2;
          const px = (a[0]! + b[0]! + c[0]!) / 3, py = -(a[2]! + b[2]! + c[2]!) / 3;
          if (down && area > 0.05 && px > -0.35 && px < 5.66 && py > -1.62 && py < 0) heights.push(h[0]!);
        }
      }
    }
    const soffit = heights.filter((h) => h < 3.047), others = heights.filter((h) => h >= 3.047);
    expect(soffit.length).toBeGreaterThan(0);                                   // the soffit is there, lowered
    expect(others.length).toBeGreaterThan(0);                                   // and so are the slab and slab edge above it
    expect(Math.min(...others) - Math.max(...soffit)).toBeGreaterThan(0.004);
  });
});
