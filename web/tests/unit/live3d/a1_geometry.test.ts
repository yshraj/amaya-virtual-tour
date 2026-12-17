import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { WALK_R, buildGrid, buildWorld, clearance, findPath, pathLength, roomAt, type Nav, type Pt } from "../../../src/lib/live3d/collision";
import { DOORS, doorNear, leafHull, leafSweepStep, openHull, planDoorUse, type DoorUseState } from "../../../src/lib/live3d/doors";

// A1 (2026-12-10): application data against the corrected model geometry (B2 + G1 + G2): public/live3d/nav.json is the staged G2 nav (326 obstacles, graph S1-S7).
const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav;
const w = buildWorld(nav), g = buildGrid(w), N = Object.fromEntries(nav.nodes.map((n) => [n.id, n.xy])) as Record<string, Pt>;
const yawTo = (x: number, y: number, tx: number, ty: number) => Math.atan2(-(tx - x), ty - y);   // raw viewer yaw (forward = (-sin, cos))

describe("A1 data", () => {
  it("is the G2 staged nav plus the balcony column: 327 obstacles, 11 nodes, no injected passage room, graph S1-S7 and no S0-S7", () => {
    expect(nav.obstacles.length).toBe(327); expect(nav.nodes.length).toBe(11);
    expect(nav.rooms.some((r) => r.id === "passage")).toBe(false);
    const edges = nav.graph.map((e) => e.join("-")); expect(edges).toContain("S1-S7"); expect(edges).not.toContain("S0-S7");
    expect(nav.rooms.filter((r) => r.id === "bedroom-2").length).toBe(2);
    expect(nav.obstacles.map((o) => o.n)).not.toContain("door_powder"); expect(nav.obstacles.map((o) => o.n)).not.toContain("v_bench");
  });
  it("the lift's obstacles are exactly what liftLeaves.ts / liftCab.ts assume (door x -4.84..-3.79 at y 10.08, seam -4.32..-4.30, block y 10.25..12.5)", () => {
    const o = (n: string) => nav.obstacles.find((q) => q.n === n)!, xs = (n: string) => o(n).hull.map((p) => p[0]!), ys = (n: string) => o(n).hull.map((p) => p[1]!);
    expect([Math.min(...xs("lift_door")), Math.max(...xs("lift_door")), Math.min(...ys("lift_door"))]).toEqual([-4.84, -3.79, 10.08]);
    expect([Math.min(...xs("lift_door_gap")), Math.max(...xs("lift_door_gap"))]).toEqual([-4.32, -4.3]);
    expect([Math.min(...ys("lift_block")), Math.max(...ys("lift_block")), Math.min(...xs("lift_block")), Math.max(...xs("lift_block"))]).toEqual([10.25, 12.5, -5.98, -2.64]);
  });
});

describe("A1 room detection", () => {
  it("every free floor cell connected to the nodes (the whole home, court and lift lobby included) maps to a room: no 'nowhere' on the floor", () => {
    const seen = new Uint8Array(g.nx * g.ny), st: [number, number][] = nav.nodes.map((n) => [Math.floor((n.xy[0] - g.x0) / g.cell), Math.floor((n.xy[1] - g.y0) / g.cell)]);
    let cells = 0; const nulls: string[] = [], rooms = new Set<string>();
    while (st.length) {
      const [i, j] = st.pop()!; if (i < 0 || j < 0 || i >= g.nx || j >= g.ny || seen[j * g.nx + i] || !g.free[j * g.nx + i]) continue;
      seen[j * g.nx + i] = 1; cells++;
      const x = g.x0 + (i + 0.5) * g.cell, y = g.y0 + (j + 0.5) * g.cell, r = roomAt(w, x, y); if (r) rooms.add(r); else nulls.push(`${x.toFixed(2)},${y.toFixed(2)}`);
      st.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    expect(cells).toBeGreaterThan(15000); expect(nulls.slice(0, 5)).toEqual([]);
    for (const r of ["vestibule", "bedroom-2", "living-dining", "arrival-court", "toilet-2", "bedroom-1", "bedroom-3", "kitchen", "balcony-east"]) expect(rooms.has(r), r).toBe(true);
  });
  it("the bay, the doorway strip, the door pocket and the dining-to-Bedroom 3 corridor have a room", () => {
    expect(roomAt(w, -3.3, 3.13)).toBe("bedroom-2"); expect(roomAt(w, -2.66, 3.13)).toBe("bedroom-2"); expect(roomAt(w, -2.0, 3.13)).toBe("vestibule");
    expect(roomAt(w, -2.0, 4.8)).toBe("vestibule"); expect(roomAt(w, 0.4, 7.5)).toBe("living-dining");
    expect(roomAt(w, -6.97, 3.65), "the Toilet 2 doorway strip (wall thickness)").not.toBeNull(); expect(roomAt(w, 4.3, 1.5), "the glazing line").not.toBeNull();
    expect(roomAt(w, 50, 50)).toBeNull(); expect(roomAt(w, -3.3, 4.2), "the court is not the bay").toBe("arrival-court");
  });
});

describe("A1 collision and widths", () => {
  // Widths from a grid inflated by half the width (5 cm cells, so +-0.05 m): the narrowest route of the home is S4-S10 at 0.51 (identical in the old nav), the tool's figure for it is 0.53.
  it("all 11 nodes are reachable from each other for a 0.50 m wide walker (the narrowest route, S4-S10, is pre-existing and unchanged)", () => {
    const wide = buildGrid(w, 0.25), fails: string[] = [];
    for (const a of Object.keys(N)) for (const b of Object.keys(N)) if (a < b && !findPath(wide, N[a]!, N[b]!)) fails.push(`${a}-${b}`);
    expect(fails).toEqual([]);
  });
  it("S1 -> S7 (shoe-cabinet corner, Bedroom 2 doorway) is passable for a 0.76 m wide walker, S1 -> S9 (Bedroom 1 doorway after G1 shortened the wardrobe) for 0.76 m, S0 -> S1 (main door) for 1.0 m", () => {
    expect(findPath(buildGrid(w, 0.38), N.S1!, N.S7!)).not.toBeNull();
    expect(findPath(buildGrid(w, 0.38), N.S1!, N.S9!)).not.toBeNull();              // 0.55 m before G1
    expect(findPath(buildGrid(w, 0.5), N.S0!, N.S1!)).not.toBeNull();
    expect(findPath(buildGrid(w, 0.38), N.S0!, N.S7!)).not.toBeNull();             // S0 -> S7 now goes through the vestibule
  });
  it("the S1 -> S7 route is the short one through the bay and never enters the court", () => {
    const p = findPath(g, N.S1!, N.S7!)!, rooms = new Set<string>();
    for (let i = 1; i < p.length; i++) { const n = Math.ceil(Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]) / 0.05); for (let k = 0; k <= n; k++) rooms.add(String(roomAt(w, p[i - 1]![0] + ((p[i]![0] - p[i - 1]![0]) * k) / n, p[i - 1]![1] + ((p[i]![1] - p[i - 1]![1]) * k) / n))); }
    expect([...rooms].sort()).toEqual(["bedroom-2", "vestibule"]);
    expect(pathLength(p)).toBeLessThan(8);
    expect(pathLength(findPath(g, N.S1!, N.S0!)!) + pathLength(findPath(g, N.S0!, N.S7!)!)).toBeGreaterThan(pathLength(p) + 6);
  });
});

describe("A1 doors: E-key (planDoorUse) and the leaf sweep with the corrected defs", () => {
  const state = (open: number): DoorUseState[] => DOORS.map((d) => ({ id: d.id, open, target: open, baked: openHull(nav, d.id) ?? [] }));
  const def = (id: string) => DOORS.find((d) => d.id === id)!;
  it("the main door opens from the court side and from the vestibule side; the Bedroom 2 door from the vestibule and from the bay", () => {
    for (const [id, x, y, tx, ty] of [["door_entry", -3.3, 4.3, -2.65, 4.2], ["door_entry", -2.0, 4.1, -2.65, 4.2], ["door_bed2", -2.0, 3.13, -2.65, 3.13], ["door_bed2", -3.3, 3.13, -2.65, 3.13]] as const) {
      const r = planDoorUse(DOORS, state(0), x, y, yawTo(x, y, tx, ty)); expect(r, `${id} from ${x},${y}`).toMatchObject({ ok: true, reason: "opening", doorId: id, target: 1 });
    }
  });
  it("standing 1.8 m off the vestibule's two doors and facing each, E picks the one faced (they are 1.07 m apart)", () => {
    for (const [id, ty] of [["door_entry", 4.2], ["door_bed2", 3.13]] as const) {
      const x = -1.5, y = 3.66, n = doorNear(DOORS, x, y, yawTo(x, y, -2.65, ty), 2.6, 1.25); expect(n?.def.id).toBe(id);
    }
  });
  it("closing is refused while the walker stands where the closed leaf would be (the doorway), allowed one step back", () => {
    expect(planDoorUse(DOORS, state(1), -2.7, 4.3, Math.PI / 2, "door_entry")).toMatchObject({ ok: false, reason: "blocked_by_walker" });
    expect(planDoorUse(DOORS, state(1), -2.7, 3.13, Math.PI / 2, "door_bed2")).toMatchObject({ ok: false, reason: "blocked_by_walker" });
    expect(planDoorUse(DOORS, state(1), -2.0, 4.1, Math.PI / 2, "door_entry")).toMatchObject({ ok: true, reason: "closing", target: 0 });
    expect(planDoorUse(DOORS, state(1), -3.3, 3.13, -Math.PI / 2, "door_bed2")).toMatchObject({ ok: true, reason: "closing", target: 0 });
  });
  it("the closed main door lies along the wall x -2.70 (y 3.75..4.88) and the closed Bedroom 2 door along it too (y 2.70..3.58)", () => {
    const box = (h: Pt[]) => [Math.min(...h.map((p) => p[0])), Math.max(...h.map((p) => p[0])), Math.min(...h.map((p) => p[1])), Math.max(...h.map((p) => p[1]))];
    const e = box(leafHull(def("door_entry"), openHull(nav, "door_entry")!, 0)), b = box(leafHull(def("door_bed2"), openHull(nav, "door_bed2")!, 0));
    expect(e[0]).toBeGreaterThan(-2.78); expect(e[1]).toBeLessThan(-2.62); expect(e[2]).toBeCloseTo(3.75, 1); expect(e[3]).toBeCloseTo(4.88, 1);
    expect(b[0]).toBeGreaterThan(-2.78); expect(b[1]).toBeLessThan(-2.62); expect(b[2]).toBeCloseTo(2.70, 1); expect(b[3]).toBeCloseTo(3.58, 1);
  });
  for (const [id, region, dir] of [["door_entry", [-3.4, 4.8, -2.0, 4.9], "open"], ["door_entry", [-2.6, 3.2, -0.2, 4.7], "open"], ["door_bed2", [-4.0, 2.7, -2.7, 3.6], "open"], ["door_bed2", [-2.6, 2.7, -0.2, 4.0], "open"], ["door_entry", [-2.6, 3.2, -0.2, 4.7], "close"], ["door_bed2", [-4.0, 2.7, -2.7, 3.6], "close"]] as const) {
    it(`${id} ${dir === "open" ? "opening" : "closing"} onto a walker anywhere in x ${region[0]}..${region[2]}, y ${region[1]}..${region[3]} never leaves them in geometry or in another room`, () => {
      const d = def(id), baked = openHull(nav, id)!, poly = w.polys.find((p) => p.n === id)!, others = { ...w, polys: w.polys.filter((p) => p !== poly) };
      let tested = 0, held = 0, pushed = 0, out = 0;
      for (let x = region[0]; x <= region[2]; x += 0.1) for (let y = region[1]; y <= region[3]; y += 0.1) {
        if (clearance(others, x, y) < WALK_R) continue;
        if (dir === "close" && !planDoorUse(DOORS, [{ id, open: 1, target: 1, baked }], x, y, 0, id, { reach: 9 }).ok) continue;   // E refuses to close a door onto a walker standing in the doorway
        let p: Pt = [x, y], isHeld = false;
        const a = dir === "open" ? 0 : 1, b = dir === "open" ? 1 : 0, start = roomAt(w, x, y);
        for (let k = 1; k <= 60 && !isHeld; k++) {
          const from = a + ((b - a) * (k - 1)) / 60, to = a + ((b - a) * k) / 60, r = leafSweepStep(others, d, baked, from, to, p); if (r.held) isHeld = true; else { if (r.pushed) pushed++; p = r.pos; }
        }
        tested++; if (isHeld) held++;
        expect(clearance(others, p[0], p[1]), `from ${x.toFixed(1)},${y.toFixed(1)}`).toBeGreaterThanOrEqual(WALK_R - 0.02);
        // opening never throws the walker across a wall. Closing can shove a walker standing close to the doorway INTO it (the main door: x -2.78..-2.62) or, for the Bedroom 2 door, out through it
        // (0.5 m, into the vestibule), and the main door can shove a walker standing within about 0.6 m of the closed leaf out into the court (counted, printed); the leaf then waits (held) until they step aside.
        // Pre-existing leafSweepStep behaviour (it only guarantees no geometry); reported as a risk, not changed here.
        if (dir === "open") expect(roomAt(w, p[0], p[1]), `from ${x.toFixed(1)},${y.toFixed(1)} ended at ${p[0].toFixed(2)},${p[1].toFixed(2)}`).toBe(start);
        else if (id === "door_bed2") expect(["bedroom-2", "vestibule"]).toContain(roomAt(w, p[0], p[1]));
        else { if (p[0] < -2.8) out++; expect(["vestibule", "arrival-court"]).toContain(roomAt(w, p[0], p[1])); }
      }
      expect(tested).toBeGreaterThan(5); console.log(`A1 leaf sweep ${id} ${dir}: ${tested} start points, ${held} held (door waits), ${pushed} pushes, ${out} shoved out through the doorway`);
    });
  }
});
