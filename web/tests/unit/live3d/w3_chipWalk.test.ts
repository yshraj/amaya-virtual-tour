import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { FACE_STANDOFF, WALK_R, buildGrid, clearance, buildWorld, faceStandoff, findPath, moveCircle, pathLength, roomAt, snapFree, type Nav, type Pt } from "../../../src/lib/live3d/collision";
import { DOORS, doorNear, leafHull, leafSweepStep, openHull, planDoorUse, type DoorDef } from "../../../src/lib/live3d/doors";
import { CHIP_POSES, chipVia, composeRoute } from "../../../src/lib/live3d/chipPoses";
import { createStall } from "../../../src/lib/live3d/stall";

// A headless copy of the viewer's walking loop (path following, collision, face stand-off, door swing with leafSweepStep, stall replan) on the real nav.json, to reproduce
// chip walks through the main door with the leaf starting closed or open and swinging either way.
const nav = JSON.parse(fs.readFileSync("public/live3d/nav.json", "utf8")) as Nav;
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

interface Sim { P: { x: number; y: number; yaw: number }; steps: number; arrived: boolean; replans: number; minFace: number; trace: Pt[]; rooms: Set<string>; nulls: number; dist: number; held: number }
function walk(from: Pt, yaw0: number, toNode: string, o: { doorStart: number; bed2Start?: number; swing?: number; maxSecs?: number; fromNode?: string } = { doorStart: 0 }): Sim {
  const world = buildWorld(nav), grid = buildGrid(world);
  const defs: DoorDef[] = DOORS.map((d) => (d.id === "door_entry" && o.swing !== undefined ? { ...d, open: o.swing } : d));
  const live = defs.filter((d) => openHull(nav, d.id));
  const doors = defs.map((def) => ({ def, baked: openHull(nav, def.id) ?? [], poly: world.polys.find((p) => p.n === def.id) ?? null, open: 0, target: 0, held: false, from: 0, goal: 0, t: 1 }));
  const setDoor = (d: (typeof doors)[number], v: number) => { d.open = v; if (d.poly && d.baked.length) { const h = leafHull(d.def, d.baked, v); d.poly.h = h; const xs = h.map((q) => q[0]), ys = h.map((q) => q[1]); d.poly.x0 = Math.min(...xs); d.poly.x1 = Math.max(...xs); d.poly.y0 = Math.min(...ys); d.poly.y1 = Math.max(...ys); } };
  for (const d of doors) { d.target = d.def.id === "door_entry" ? o.doorStart : d.def.id === "door_bed2" ? o.bed2Start ?? 0 : 0; setDoor(d, d.target); }
  const P = { x: from[0], y: from[1], yaw: yaw0, vf: 0, vs: 0, yawT: yaw0 };
  const pose = CHIP_POSES[toNode], node = nav.nodes.find((n) => n.id === toNode)!;
  const goal = pose ? snapFree(grid, pose.x, pose.y, 0.3) ?? snapFree(grid, node.xy[0], node.xy[1], 0.8)! : snapFree(grid, node.xy[0], node.xy[1], 0.8)!;
  const via = pose ? chipVia(o.fromNode ?? "S0", toNode) : null;
  let path = (via && via.length ? composeRoute((a, b) => findPath(grid, a, b), [P.x, P.y], via, goal) : null) ?? findPath(grid, [P.x, P.y], goal);
  if (!path) throw new Error("no route");
  let pathI = 1, replans = 0, arrived = false, minFace = 9, dist = 0, held = 0, nulls = 0; const rooms = new Set<string>();
  const stall = createStall(); stall.reset(P.x, P.y);
  const dt = 1 / 60, trace: Pt[] = []; let steps = 0;
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  for (; steps < (o.maxSecs ?? 40) * 60; steps++) {
    if (!path) { arrived = Math.hypot(goal[0] - P.x, goal[1] - P.y) < 0.4; break; }
    while (pathI < path.length - 1 && Math.hypot(path[pathI]![0] - P.x, path[pathI]![1] - P.y) < 0.3) pathI++;
    let cx = path[pathI]![0], cy = path[pathI]![1]; const rem = Math.hypot(cx - P.x, cy - P.y); let j = pathI, look = 1.0 - Math.min(1.0, rem);
    while (look > 0 && j < path.length - 1) { const nx = path[j + 1]!, seg = Math.hypot(nx[0] - cx, nx[1] - cy); const take = Math.min(look, seg); cx += ((nx[0] - cx) / (seg || 1)) * take; cy += ((nx[1] - cy) / (seg || 1)) * take; look -= take; if (take >= seg) j++; else break; }
    const left = Math.hypot(path[path.length - 1]![0] - P.x, path[path.length - 1]![1] - P.y), dx = cx - P.x, dy = cy - P.y;
    const yawGoal = -Math.atan2(dx, dy), diff = angDiff(P.yaw, yawGoal);
    P.yaw += Math.sign(diff) * Math.min(Math.abs(diff), 1.15 * (0.2 + 0.8 * Math.min(1, Math.abs(diff) / 0.6)) * dt);
    const ahead = Math.abs(angDiff(P.yaw, yawGoal)), wantF = ahead < 0.8 ? (1 - ahead / 0.8) * Math.min(1, 0.35 + left / 1.2) : 0;
    if (left < 0.12) { path = null; continue; }
    P.vf = lerp(P.vf, wantF * 1.3, 1 - Math.exp(-dt * 5));
    const fx = -Math.sin(P.yaw), fy = Math.cos(P.yaw), nx = P.x + fx * P.vf * dt, ny = P.y + fy * P.vf * dt;
    const [mx, my] = moveCircle(world, P.x, P.y, nx, ny); dist += Math.hypot(mx - P.x, my - P.y); P.x = mx; P.y = my;
    if (stall.step(P.x, P.y, wantF, dt)) { const np: Pt[] | null = replans < 3 ? findPath(grid, [P.x, P.y], goal) : null; replans++; if (np && np.length >= 2) { path = np; pathI = 1; } else path = null; }
    // doors
    const moving = true, ap = moving ? doorNear(live, P.x, P.y, P.yaw, 2.6, 1.25) : null; if (ap) { const a = doors.find((d) => d.def.id === ap.def.id)!; if (a.target < 0.5) a.target = 1; }
    for (const d of doors) if (d.open !== d.target) {
      if (d.goal !== d.target) { d.goal = d.target; d.from = d.open; d.t = 0; }
      const t1 = Math.min(1, d.t + dt / 1.0), e = 0.7 * (t1 * t1 * (3 - 2 * t1)) + 0.3 * (1 - (1 - t1) * (1 - t1)), nv = t1 >= 1 || Math.abs(d.target - d.open) < 0.01 ? d.target : d.from + (d.target - d.from) * e;
      if (d.baked.length) { const others = { ...world, polys: world.polys.filter((p) => p !== d.poly) }, r = leafSweepStep(others, d.def, d.baked, d.open, nv, [P.x, P.y]); if (r.held) { d.held = true; held++; continue; } if (r.pushed) { P.x = r.pos[0]; P.y = r.pos[1]; } }
      d.t = t1; d.held = false; setDoor(d, nv);
    }
    minFace = Math.min(minFace, clearance(world, P.x, P.y)); { const rm = roomAt(world, P.x, P.y); if (rm) rooms.add(rm); else nulls++; }
    if (steps % 6 === 0) trace.push([+P.x.toFixed(2), +P.y.toFixed(2), +doors[0]!.open.toFixed(2), +(doors[0]!.held ? 1 : 0), +P.yaw.toFixed(2)] as unknown as Pt);
  }
  return { P: { x: P.x, y: P.y, yaw: P.yaw }, steps, arrived, replans, minFace, trace, rooms, nulls, dist, held };
}

const start: Pt = [-4.3, 8.6], handoff: Pt = [-4.3, 9.5];   // the S0 node (a deep link) and the lift hand-off pose (viewer.ts: snapFree(S0.x, 9.5))
const OPEN = 90;                                             // the corrected main door swings inward (doors.ts); the walker must never be pushed into a wall by it
const pt = (to: string): Pt => { const pose = CHIP_POSES[to], node = nav.nodes.find((n) => n.id === to)!; return pose ? [pose.x, pose.y] : node.xy; };
describe("W3 / A1 chip walks through the inward main door and the bay door (headless copy of the viewer loop)", () => {
  for (const [label, from] of [["S0 node", start], ["lift hand-off", handoff]] as const) for (const to of ["S3", "S4", "S9", "S5", "S10", "S6", "S1", "S7", "S8"]) for (const doorStart of [0, 1]) for (const bed2Start of [0, 1]) {
    it(`${label} -> ${to}: main door starts ${doorStart ? "open" : "closed"}, Bedroom 2 door ${bed2Start ? "open" : "closed"}`, () => {
      const s = walk(from, Math.PI, to, { doorStart, bed2Start, swing: OPEN });
      const g = pt(to);
      expect(s.minFace, "never inside geometry").toBeGreaterThan(WALK_R - 0.03);
      expect(s.nulls, "never outside every room rectangle (roomAt)").toBe(0);
      expect(Math.hypot(s.P.x - g[0], s.P.y - g[1]), `ended at ${s.P.x.toFixed(2)}, ${s.P.y.toFixed(2)} after ${(s.steps / 60).toFixed(1)} s, ${s.replans} replans`).toBeLessThan(0.8);
      expect(s.replans, "no stall replan").toBe(0);
      if (to === "S7" || to === "S8") { expect(s.rooms.has("bedroom-2")).toBe(true); expect([...s.rooms].indexOf("vestibule"), "Bedroom 2 is reached through the vestibule").toBeGreaterThanOrEqual(0); }
    });
  }
});
describe("A1 Bedroom 2 from the vestibule bay, never from the arrival court", () => {
  const w0 = buildWorld(nav), g0 = buildGrid(w0), N = Object.fromEntries(nav.nodes.map((n) => [n.id, n.xy]));
  it("S1 -> S7 stays in the vestibule and Bedroom 2 and is far shorter than S1 -> S0 -> S7", () => {
    for (const doorStart of [0, 1]) for (const bed2Start of [0, 1]) {
      const s = walk(pt("S1"), Math.PI / 2, "S7", { doorStart, bed2Start, swing: OPEN, fromNode: "S1" });
      expect([...s.rooms].sort(), `door ${doorStart}/${bed2Start}`).toEqual(["bedroom-2", "vestibule"]);
      expect(s.rooms.has("arrival-court")).toBe(false); expect(s.nulls).toBe(0); expect(s.replans).toBe(0);
    }
    const d = (a: Pt, b: Pt) => pathLength(findPath(g0, a, b)!), s1s7 = d(N.S1!, N.S7!), via = d(N.S1!, N.S0!) + d(N.S0!, N.S7!);
    console.log(`A1 route lengths: S1->S7 ${s1s7.toFixed(1)} m, S1->S0->S7 ${via.toFixed(1)} m, S0->S7 ${d(N.S0!, N.S7!).toFixed(1)} m, S7->S8 ${d(N.S7!, N.S8!).toFixed(1)} m`);
    expect(s1s7).toBeLessThan(8); expect(s1s7).toBeLessThan(via - 6);
  });
  it("every way from the court into Bedroom 2 or Toilet 2 goes through the vestibule (flood fill from S0 with the vestibule closed)", () => {
    const seen = new Uint8Array(g0.nx * g0.ny), st: number[][] = [[Math.floor((N.S0![0] - g0.x0) / g0.cell), Math.floor((N.S0![1] - g0.y0) / g0.cell)]], reached = new Set<string>(); let cells = 0;
    while (st.length) {
      const [i, j] = st.pop()! as [number, number]; if (i < 0 || j < 0 || i >= g0.nx || j >= g0.ny || seen[j * g0.nx + i] || !g0.free[j * g0.nx + i]) continue;
      const x = g0.x0 + (i + 0.5) * g0.cell, y = g0.y0 + (j + 0.5) * g0.cell, rm = roomAt(w0, x, y);
      if (rm === "vestibule") continue;                                 // closed
      seen[j * g0.nx + i] = 1; cells++; if (rm) reached.add(rm);
      st.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    expect(cells).toBeGreaterThan(500);
    expect(reached.has("bedroom-2"), "the court must not lead into Bedroom 2").toBe(false); expect(reached.has("toilet-2")).toBe(false);
    expect(reached.has("bedroom-1")).toBe(false); expect(reached.has("living-dining")).toBe(false);
  });
  it("the Bedroom 2 doorway is in the bay's east wall, not the court's south wall: no free cell links the court and the bay", () => {
    let links = 0;
    for (let j = 1; j < g0.ny - 1; j++) for (let i = 1; i < g0.nx - 1; i++) {
      if (!g0.free[j * g0.nx + i]) continue;
      const a = roomAt(w0, g0.x0 + (i + 0.5) * g0.cell, g0.y0 + (j + 0.5) * g0.cell);
      for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
        if (!g0.free[(j + dj) * g0.nx + i + di]) continue;
        const b = roomAt(w0, g0.x0 + (i + di + 0.5) * g0.cell, g0.y0 + (j + dj + 0.5) * g0.cell);
        if ((a === "arrival-court" && (b === "bedroom-2" || b === "toilet-2")) || (b === "arrival-court" && (a === "bedroom-2" || a === "toilet-2"))) links++;
      }
    }
    expect(links).toBe(0);
  });
});
describe("W3 the way back and the face stand-off", () => {
  for (const from of ["S1", "S3", "S4", "S5", "S6", "S9", "S10", "S7"]) for (const doorStart of [0, 1]) for (const bed2Start of [0, 1]) {
    it(`${from} -> S0: main door starts ${doorStart ? "open" : "closed"}, Bedroom 2 door ${bed2Start ? "open" : "closed"}`, () => {
      const p = CHIP_POSES[from]!, s = walk([p.x, p.y], (p.yaw * Math.PI) / 180, "S0", { doorStart, bed2Start, swing: OPEN, fromNode: from });
      const n = pt("S0"); expect(Math.hypot(s.P.x - n[0], s.P.y - n[1]), `ended at ${s.P.x.toFixed(2)}, ${s.P.y.toFixed(2)}`).toBeLessThan(0.8);
      expect(s.minFace, "never inside geometry").toBeGreaterThan(WALK_R - 0.03); expect(s.nulls).toBe(0);
    });
  }
  it("a leaf dead ahead still holds the keyboard walker 0.45 m off; a leaf passed along its face does not", () => {
    const w = buildWorld({ eye_m: 1.5, rooms: [{ id: "r", rect: [-20, -20, 20, 20] }], nodes: [], aliases: {}, graph: [], obstacles: [] });
    const leaf: Pt[] = [[-0.5, 0], [0.5, 0], [0.5, 0.05], [-0.5, 0.05]];
    const head = faceStandoff(w, [leaf], 0, -0.3, 0, 1, undefined, undefined, [0]); expect(head[1]).toBeLessThan(-0.3);              // dead ahead, 0.3 m off: stepped back
    const along = faceStandoff(w, [leaf], 0.7, -0.3, -0.05, 1, undefined, undefined, [0]); expect(along).toEqual([0.7, -0.3]);       // walking past its end
    const grazing: Pt[] = [[0.3, -1], [0.35, -1], [0.35, 1], [0.3, 1]];
    expect(faceStandoff(w, [grazing], 0, 0, 0.3, 1, undefined, undefined, [0, 0.35, -0.35])).toEqual([0, 0]);                          // a leaf seen edge-on is not a face
  });
});
export { WALK_R, FACE_STANDOFF, planDoorUse };
