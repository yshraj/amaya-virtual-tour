import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fitLine, partitions, type PlanData, LABEL_EM } from "../../src/components/plan/PlanDrawing";

const plan = JSON.parse(readFileSync(join(__dirname, "../../public/data/plans/simplex.json"), "utf8")) as PlanData;
const SE = { sx: 1, sy: 1 };
const walls = partitions(plan, SE.sx, SE.sy);
const room = (name: string) => plan.rooms.find((r) => r.name === name)!;
const at = (name: string) => { const r = room(name); return [SE.sx * r.at[0], -SE.sy * r.at[1]] as const; };

describe("plan label fitting (WP-X1)", () => {
  it("moves the Store name so it does not cross the partition at x=11.34 (simplex, 390 finding)", () => {
    const [X, Y] = at("Store");
    const nameY = Y - 0.08;
    const f = fitLine(X, nameY - 0.28, nameY + 0.08, "Store", LABEL_EM.name, 0.34, walls);
    const half = (5 * LABEL_EM.name * 0.34) / 2;
    const right = f.x + half;
    expect(right).toBeLessThan(11.34);
    expect(f.len).toBeUndefined();
  });

  it("shrinks the printed size of Store when even the centred line would not fit the room", () => {
    const [X, Y] = at("Store");
    const sizeY = Y + 0.36;
    const f = fitLine(X, sizeY - 0.2, sizeY + 0.08, "4′0″ × 4′9″", LABEL_EM.size, 0.24, walls);
    expect(f.len).toBeDefined();
    expect(f.len!).toBeLessThan(11 * LABEL_EM.size * 0.24);
    expect(f.x - f.len! / 2).toBeGreaterThanOrEqual(10.169);
  });

  it("leaves a label unchanged when it already sits clear of every partition", () => {
    const [X, Y] = at("Living & dining");
    expect(fitLine(X, Y - 0.28, Y + 0.08, "Living & dining", LABEL_EM.name, 0.34, walls)).toEqual({ x: X });
  });

  it("keeps the partition list to tall thin walls only", () => {
    expect(walls.length).toBeGreaterThan(0);
    for (const w of walls) expect(w.x1 - w.x0).toBeLessThanOrEqual(0.25);
  });
});
