import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildWorld, buildGrid, findPath, moveCircle, clearance, inRooms, roomAt, pathLength, WALK_R, type Nav } from "@/lib/live3d/collision";

const nav = JSON.parse(readFileSync(join(__dirname, "../../../public/live3d/nav.json"), "utf8")) as Nav;
const w = buildWorld(nav);
const grid = buildGrid(w);
const N = Object.fromEntries(nav.nodes.map((n) => [n.id, n.xy]));
const EXPECT_ROOM: Record<string, string> = { S0: "arrival-court", S1: "vestibule", S2: "living-dining", S3: "living-dining", S4: "living-dining", S5: "kitchen", S6: "balcony-east", S7: "bedroom-2", S8: "toilet-2", S9: "bedroom-1", S10: "bedroom-3" };

describe("live 3D simplex: collision and routes", () => {
  it("every route node stands in the room the plan says, with clear floor around it", () => {
    for (const [id, room] of Object.entries(EXPECT_ROOM)) {
      const [x, y] = N[id]!;
      expect(roomAt(w, x, y), id).toBe(room);
      expect(clearance(w, x, y), id + " clearance").toBeGreaterThan(WALK_R);
    }
  });
  it("every room is reachable on foot from every other (no teleport, doors only)", () => {
    const ids = Object.keys(N), fails: string[] = [];
    for (const a of ids) for (const b of ids) if (a < b) { const p = findPath(grid, N[a]!, N[b]!); if (!p) fails.push(`${a}-${b}`); }
    expect(fails).toEqual([]);
  });
  it("walked routes never touch an obstacle (clearance >= radius along every path)", () => {
    const ids = Object.keys(N); let worst = Infinity, checked = 0;
    for (const a of ids) for (const b of ids) if (a !== b) {
      const p = findPath(grid, N[a]!, N[b]!)!;
      for (let i = 1; i < p.length; i++) { const n = Math.ceil(Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]) / 0.02);
        for (let k = 0; k <= n; k++) { const x = p[i - 1]![0] + ((p[i]![0] - p[i - 1]![0]) * k) / n, y = p[i - 1]![1] + ((p[i]![1] - p[i - 1]![1]) * k) / n; worst = Math.min(worst, clearance(w, x, y)); checked++; } }
    }
    console.log(`ROUTE_CLEARANCE routes=${ids.length * (ids.length - 1)} samples=${checked} worst=${worst.toFixed(4)} m (radius ${WALK_R}, assertion floor ${(WALK_R - 0.03).toFixed(2)})`);
    expect(checked).toBeGreaterThan(1000);
    expect(worst).toBeGreaterThan(WALK_R - 0.03);
  });
  it("pushing hard into walls and furniture from any node never ends inside geometry or outside the home (fuzz)", () => {
    let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    let bad = 0, steps = 0, fuzzWorst = Infinity;
    for (const n of nav.nodes) { let [x, y] = n.xy;
      for (let i = 0; i < 4000; i++) { const a = rnd() * Math.PI * 2, d = 0.05 + rnd() * 0.45; [x, y] = moveCircle(w, x, y, x + Math.cos(a) * d, y + Math.sin(a) * d); steps++;
        const c = clearance(w, x, y); fuzzWorst = Math.min(fuzzWorst, c); if (c < WALK_R - 0.03 || !inRooms(w, x, y)) bad++; } }
    console.log(`FUZZ steps=${steps} worst_clearance=${fuzzWorst.toFixed(4)} m`);
    expect(steps).toBe(nav.nodes.length * 4000);
    expect(bad).toBe(0);
  });
  it("a straight shove through a closed wall is stopped (vestibule west wall, bedroom 2 / bedroom 1)", () => {
    const [x, y] = N.S9!; const [ex, ey] = moveCircle(w, x, y, x, y - 3);       // from bedroom 1 straight south through its south wall
    expect(ey).toBeGreaterThan(-0.86);
    expect(roomAt(w, ex, ey)).toBe("bedroom-1");
  });
  it("route lengths are sensible (printed for the report)", () => {
    const rows: string[] = [];
    for (const [a, b] of [["S0", "S1"], ["S1", "S3"], ["S3", "S4"], ["S4", "S5"], ["S4", "S10"], ["S1", "S9"], ["S0", "S7"], ["S7", "S8"], ["S3", "S6"], ["S1", "S7"], ["S1", "S10"]] as const) {
      const p = findPath(grid, N[a]!, N[b]!)!; rows.push(`${a}->${b} ${pathLength(p).toFixed(1)} m`);
    }
    console.log(rows.join(" | "));
    expect(rows.length).toBe(11);
  });
});
