import fs from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { fan, polygonArea, splitByPlanes, splitPolygon, type Vtx } from "../../../src/lib/live3d/liftClip";
import { LIFT_GEOM, cutLiftDoors } from "../../../src/lib/live3d/liftLeaves";
import { CAB_POSE, CAB } from "../../../src/lib/live3d/liftCab";
import { layoutPanel, panelFloors } from "../../../src/lib/live3d/liftPanel";
import { doorFeedbackFor } from "../../../src/lib/live3d/liftUse";
import type { Nav } from "../../../src/lib/live3d/collision";

const v = (x: number, y: number, z: number, u = 0, w = 0): Vtx => [x, y, z, 0, 0, 1, u, w, u, w];

describe("W3 polygon splitting", () => {
  it("splits a triangle by planes without losing area and interpolates the light-map uv", () => {
    const tri = [v(0, 0, 0, 0, 0), v(4, 0, 0, 1, 0), v(0, 4, 0, 0, 1)], area = polygonArea(tri);
    const parts = splitByPlanes(tri, [{ axis: 0, c: 1 }, { axis: 0, c: 2 }, { axis: 1, c: 1 }]);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.reduce((s, p) => s + polygonArea(p), 0)).toBeCloseTo(area, 6);
    for (const p of parts) for (const q of p) { expect(q[8]).toBeCloseTo(q[0]! / 4, 6); expect(q[9]).toBeCloseTo(q[1]! / 4, 6); }
  });
  it("a plane that misses the polygon returns it whole", () => {
    const [lo, hi] = splitPolygon([v(0, 0, 0), v(1, 0, 0), v(0, 1, 0)], { axis: 0, c: 5 }); expect(lo.length).toBe(3); expect(hi.length).toBe(0);
    expect(fan([v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)]).length).toBe(2);
  });
});

/** A synthetic shell: a bronze slab (front and back faces as two big triangle pairs, as in the real mesh), the call button, a steel leaf, the seam and the lift block's plaster face. */
function fakeShell() {
  const S = LIFT_GEOM.slab, root = new THREE.Group();
  const quad = (p: number[][]): number[] => [...p[0]!, ...p[1]!, ...p[2]!, ...p[0]!, ...p[2]!, ...p[3]!];
  const mk = (matName: string, pts: number[], uv1 = true) => {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts), 3));
    const n = pts.length / 3; g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [0, 0, 1]).flat()), 3));
    if (uv1) g.setAttribute("uv1", new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, (_, i) => [pts[i * 3]! * 0.1, pts[i * 3 + 1]! * 0.1]).flat()), 2));
    g.setIndex(Array.from({ length: n }, (_, i) => i));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: matName })); root.add(m); return m;
  };
  // three coords: x east, y up, z = -plan y. Front face at plan y 10.06 (z -10.06), back face at 10.14. Both span the whole slab.
  const face = (py: number) => quad([[S.x0 + 0.01, 0.005, -py], [S.x1 - 0.01, 0.005, -py], [S.x1 - 0.01, 2.345, -py], [S.x0 + 0.01, 2.345, -py]]);
  const bronze = mk("bronze", [...face(10.06), ...face(10.14), ...quad([[-3.62, 1.05, -10.06], [-3.56, 1.05, -10.06], [-3.56, 1.3, -10.06], [-3.62, 1.3, -10.06]])]);   // + the call button
  const steel = mk("steel", quad([[-4.84, 0, -10.08], [-3.79, 0, -10.08], [-3.79, 2.3, -10.08], [-4.84, 2.3, -10.08]]));
  const pocket = mk("pocket", quad([[-4.32, 0.02, -10.075], [-4.30, 0.02, -10.075], [-4.30, 2.28, -10.075], [-4.32, 2.28, -10.075]]));
  const plaster = mk("plaster", [...quad([[-5.98, 0, -10.25], [-2.64, 0, -10.25], [-2.64, 3.05, -10.25], [-5.98, 3.05, -10.25]]), ...quad([[-5.98, 0, -12.5], [-2.64, 0, -12.5], [-2.64, 3.05, -12.5], [-5.98, 3.05, -12.5]])]);
  return { root, bronze, steel, pocket, plaster };
}
const triCount = (m: THREE.Mesh) => (m.geometry.index?.count ?? 0) / 3;
const meshArea = (m: THREE.Mesh) => { const p = m.geometry.attributes.position as THREE.BufferAttribute, idx = m.geometry.index; let a = 0; const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(); const n = idx ? idx.count : p.count; for (let t = 0; t < n; t += 3) { const g = (k: number) => (idx ? idx.getX(t + k) : t + k); A.fromBufferAttribute(p, g(0)); B.fromBufferAttribute(p, g(1)); C.fromBufferAttribute(p, g(2)); a += B.sub(A).cross(C.sub(A)).length() / 2; } return a; };

describe("W3 lift door cut (synthetic shell)", () => {
  it("splits the bronze faces into two leaves and a frame, takes out the steel, the seam and the court-facing plaster, and leaves the call button", () => {
    const sh = fakeShell(), before = meshArea(sh.bronze);
    const d = cutLiftDoors(sh.root)!; expect(d).not.toBeNull();
    expect(d.stats.left).toBeGreaterThan(0); expect(d.stats.right).toBeGreaterThan(0); expect(d.stats.frame).toBeGreaterThan(0);
    expect(d.stats.steel).toBe(2); expect(d.stats.pocket).toBe(2); expect(d.stats.plaster).toBe(2);
    expect(triCount(sh.steel)).toBe(0); expect(triCount(sh.pocket)).toBe(0); expect(triCount(sh.plaster)).toBe(2);   // the back face stays
    expect(triCount(sh.bronze)).toBe(2);                                    // only the call button is left in the source mesh
    const parts = [...d.group.children[0]!.children, ...d.group.children[1]!.children, ...d.group.children.slice(2)] as THREE.Mesh[];
    const total = parts.reduce((s, m) => s + meshArea(m), 0) + meshArea(sh.bronze);
    expect(total).toBeCloseTo(before, 4);                                   // nothing lost, nothing added
    const L = d.group.children[0]!.children[0] as THREE.Mesh, R = d.group.children[1]!.children[0] as THREE.Mesh;
    L.geometry.computeBoundingBox(); R.geometry.computeBoundingBox();
    expect(L.geometry.boundingBox!.min.x).toBeCloseTo(LIFT_GEOM.x0, 6); expect(L.geometry.boundingBox!.max.x).toBeCloseTo(LIFT_GEOM.xm, 6);
    expect(R.geometry.boundingBox!.min.x).toBeCloseTo(LIFT_GEOM.xm, 6); expect(R.geometry.boundingBox!.max.x).toBeCloseTo(LIFT_GEOM.x1, 6);
    expect(L.geometry.boundingBox!.max.y).toBeCloseTo(LIFT_GEOM.top, 6);
    expect(L.material).toBe(sh.bronze.material);                           // the same material: the baked light applies as before
  });
  it("slides the leaves apart behind the wall face and back", () => {
    const sh = fakeShell(), d = cutLiftDoors(sh.root)!, gL = d.group.children[0]!, gR = d.group.children[1]!;
    d.setOpen(0); expect(gL.position.x).toBeCloseTo(0, 9); expect(gL.position.z).toBeCloseTo(0, 9);
    d.setOpen(1); expect(gL.position.x).toBeCloseTo(-LIFT_GEOM.travel, 6); expect(gR.position.x).toBeCloseTo(LIFT_GEOM.travel, 6);
    expect(-gL.position.z).toBeCloseTo(LIFT_GEOM.push, 6);                 // moved back 5 cm: the 10.06 front face ends at 10.11, behind the wall face at 10.1, and the back face (10.19) clears the car doors (10.2)
    expect(LIFT_GEOM.travel).toBeGreaterThanOrEqual(LIFT_GEOM.xm - LIFT_GEOM.x0 - 0.02);   // clears the opening
  });
  it("changes nothing when the slab is not there", () => {
    const sh = fakeShell(); sh.root.remove(sh.bronze);
    expect(cutLiftDoors(sh.root)).toBeNull(); expect(triCount(sh.steel)).toBe(2); expect(triCount(sh.plaster)).toBe(4);
  });
});

describe("W3 lift geometry against the plan data", () => {
  const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav;
  const block = nav.obstacles.find((o) => o.n === "lift_block")!;
  it("the car lies inside the lift_block volume and the buyer's standing point is inside the car", () => {
    const xs = block.hull.map((p) => p[0]), ys = block.hull.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    expect(CAB.cx - CAB.w / 2).toBeGreaterThanOrEqual(x0); expect(CAB.cx + CAB.w / 2).toBeLessThanOrEqual(x1);
    expect(CAB.front).toBeGreaterThanOrEqual(y0); expect(CAB.back).toBeLessThanOrEqual(y1); expect(CAB.h).toBeLessThanOrEqual(block.z1);
    expect(CAB_POSE.y).toBeGreaterThan(CAB.front + 1.2); expect(CAB_POSE.y).toBeLessThan(CAB.back - 0.25);   // eye in the car, 1.2 m from the doors, 0.25 m clear of the back wall
    expect(Math.abs(CAB_POSE.x - (LIFT_GEOM.x0 + LIFT_GEOM.x1) / 2)).toBeLessThan(0.02);                       // centred on the doors
  });
  it("the opening matches the lift_door obstacle", () => {
    const d = nav.obstacles.find((o) => o.n === "lift_door")!, xs = d.hull.map((p) => p[0]);
    expect(Math.min(...xs)).toBeCloseTo(LIFT_GEOM.x0, 2); expect(Math.max(...xs)).toBeCloseTo(LIFT_GEOM.x1, 2); expect(d.z1).toBeCloseTo(LIFT_GEOM.top, 2);
  });
  it("the walk-out ends at the viewer's start pose: the court side of the doors, on the court floor", () => {
    const court = nav.rooms.find((r) => r.id === "arrival-court")!; expect(9.5).toBeLessThan(court.rect[3]); expect(9.5).toBeGreaterThan(court.rect[1]);
  });
});

describe("W3 floor panel", () => {
  it("draws only the home's own button when the page passes no floors", () => {
    const l = layoutPanel(undefined, 22); expect(l.buttons.filter((b) => b.kind === "floor").length).toBe(1); expect(l.live?.n).toBe(22);
  });
  it("draws the register's floors (live one marked) and invents none", () => {
    const levels = Array.from({ length: 30 }, (_, i) => i + 1), l = layoutPanel(levels, 12);
    expect(l.buttons.filter((b) => b.kind === "floor").map((b) => b.n).sort((a, b) => a! - b!)).toEqual(levels);
    expect(l.buttons.filter((b) => b.live).map((b) => b.n)).toEqual([12]);
    expect(panelFloors([3, 5], 5)).toEqual([5, 3]); expect(panelFloors([3, 5], 9)).toEqual([9, 5, 3]);    // the home's floor is always there
    expect(panelFloors(Array.from({ length: 45 }, (_, i) => i + 1), 40).includes(40)).toBe(true);
    expect(panelFloors(Array.from({ length: 45 }, (_, i) => i + 1), 40).length).toBe(30);
  });
  it("no floor at all: no number buttons", () => { expect(layoutPanel(undefined, null).buttons.filter((b) => b.kind === "floor").length).toBe(0); });
});

describe("W3 door feedback mapping", () => {
  const r = (reason: "opening" | "closing" | "too_far" | "blocked_by_walker" | "no_door", ok = false) => ({ ok, reason, doorId: "d" }) as const;
  it("says what to do for each refusal", () => {
    expect(doorFeedbackFor(r("too_far"), { named: true, inFront: false })).toBe("far");
    expect(doorFeedbackFor(r("blocked_by_walker"), { named: false, inFront: false })).toBe("aside");
    expect(doorFeedbackFor(r("no_door"), { named: true, inFront: false })).toBe("nodoor");
  });
  it("E with no door in front is silent (it is the turn key); only a door in front earns 'move closer'", () => {
    expect(doorFeedbackFor(r("too_far"), { named: false, inFront: false })).toBeNull();
    expect(doorFeedbackFor(r("too_far"), { named: false, inFront: true })).toBe("far");
    expect(doorFeedbackFor(r("no_door"), { named: false, inFront: false })).toBeNull();
  });
  it("a success has its own feedback", () => { expect(doorFeedbackFor(r("opening", true), { named: true, inFront: true })).toBeNull(); });
});
