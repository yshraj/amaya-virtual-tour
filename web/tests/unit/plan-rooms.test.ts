import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SIMPLEX_AREAS } from "@/lib/data/planRooms";
import { TOUR_ROOM } from "@/components/plan/PlanDrawing";
import { getLastRoom, setLastRoom } from "@/lib/walk/lastRoom";
import { CHIP_POSES } from "@/lib/live3d/chipPoses";
import { trueBearing, wind } from "@/lib/data/bearing";

const plan = JSON.parse(fs.readFileSync(path.join(__dirname, "../../public/data/plans/simplex.json"), "utf8")) as { rooms: { name: string; at: [number, number]; size: string | null }[] };
const inside = (r: [number, number, number, number], p: [number, number]) => p[0] >= r[0] && p[0] <= r[0] + r[2] && p[1] >= r[1] && p[1] <= r[1] + r[3];

describe("simplex plan room areas (Sprint 1 B)", () => {
  it("every area belongs to a labelled room of the plan, and that label sits inside its area", () => {
    for (const a of SIMPLEX_AREAS) {
      const room = plan.rooms.find((r) => r.name === a.name && r.at[0] === a.at[0] && r.at[1] === a.at[1]);
      expect(room, `${a.name} @ ${a.at}`).toBeTruthy();
      expect(inside(a.rect, a.at), `${a.name}: label inside its area`).toBe(true);
    }
  });
  it("the walk stop of every area lies inside the area (the plan marker is in the room it names)", () => {
    // the two balcony strips are one walk stop (the east balcony); the south strip names it, the east strip holds it
    for (const a of SIMPLEX_AREAS) expect(SIMPLEX_AREAS.some((b) => b.node === a.node && inside(b.rect, a.start)), a.name).toBe(true);
  });
  it("the marker is where the walk really puts the buyer: the room's settled pose moved by the one fitted shift", () => {
    for (const a of SIMPLEX_AREAS) {
      const p = CHIP_POSES[a.node.toUpperCase()]!;
      expect(p, a.node).toBeTruthy();
      expect(a.start[0]).toBeCloseTo(p.x + 9.27, 1);
      expect(a.start[1]).toBeCloseTo(p.y - 15.93, 1);
    }
  });
  it("areas agree with the room buttons the plan already had (same room, same walk stop)", () => {
    for (const a of SIMPLEX_AREAS) expect(TOUR_ROOM.simplex![a.name]).toBe(a.node);
  });
  it("areas do not overlap each other (a click is never ambiguous), apart from the two balcony strips meeting at an edge", () => {
    for (let i = 0; i < SIMPLEX_AREAS.length; i++) for (let j = i + 1; j < SIMPLEX_AREAS.length; j++) {
      const [a, b] = [SIMPLEX_AREAS[i]!.rect, SIMPLEX_AREAS[j]!.rect];
      const ox = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]), oy = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
      expect(ox > 0.05 && oy > 0.05, `${SIMPLEX_AREAS[i]!.name} / ${SIMPLEX_AREAS[j]!.name}`).toBe(false);
    }
  });
  it("Toilet 2 stays look-in only", () => {
    expect(SIMPLEX_AREAS.find((a) => a.name === "Toilet 2")!.lookIn).toBe(true);
  });
});

describe("last room memory", () => {
  it("returns what was set", () => { setLastRoom("s9"); expect(getLastRoom()).toBe("s9"); });
});

describe("Sprint 2: the plan's view cones are the heading the walk really turns to", () => {
  it("each area's `look` is the compass heading of the pose the walk opens in (raw yaw runs anticlockwise from north)", () => {
    for (const a of SIMPLEX_AREAS) expect(a.look, `${a.name} (${a.node})`).toBe((360 - CHIP_POSES[a.node.toUpperCase()]!.yaw) % 360);
  });
  it("bearing words agree with the view page (east side = 104 degrees = east-south-east)", () => {
    expect(trueBearing(90)).toBe(104);
    expect(wind(104)).toBe("east-south-east");
    expect(wind(trueBearing(270))).toBe("west-north-west");
  });
});
