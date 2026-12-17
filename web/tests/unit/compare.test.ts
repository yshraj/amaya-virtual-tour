import { beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildIndex, type RawRegister } from "@/lib/data/register";
import { buildCompare, floorText, MAX_COMPARE, SAME_TYPE_LINE, SUN_LABEL } from "@/lib/data/compare";
import { addCompare, clearCompare, getCompareIds, getCompareNotice, removeCompare } from "@/lib/data/compareState";

const idx = buildIndex(JSON.parse(fs.readFileSync(path.join(__dirname, "../../public/data/amaya_units.json"), "utf8")) as RawRegister);
const U = (id: string) => idx.unitById.get(id)!;
const BANNED = /price|availab|sold|shortlist|favourite|favorite|\bsave|share|your view|carpet|per sq ?ft/i;

describe("rows builder (AC-B2, B4 to B9)", () => {
  it("emits only the verified or derived rows, in the fixed order", () => {
    const m = buildCompare([U("A-1203"), U("B-2201")]);
    expect(m.rows.map((r) => r.key)).toEqual(["tower", "floor", "type", "area", "facing", "side", "view", "sun"]);
    expect(m.rows.map((r) => r.label)).toEqual([
      "Tower", "Floor", "Home type", "Area (official, super built-up)", "Facing (derived from the plan)", "Living-room side (derived from the plan)",
      "View side and floor band (indicative)", "Sun direction (illustration, not a daylight study)",
    ]);
    expect(SUN_LABEL).toContain("illustration, not a daylight study");
  });
  it("uses only allowed words everywhere", () => {
    const m = buildCompare([U("A-1203"), U("B-2201"), U("C-0502")]);
    const all = [m.summary, ...m.rows.flatMap((r) => [r.label, r.short, ...r.values, r.sameNote ?? ""])].join(" | ");
    expect(all).not.toMatch(BANNED);
  });
  it("two 3 BHK homes of one type: the area row is the same, with the same-type line; the rest is flagged by what differs", () => {
    const m = buildCompare([U("A-1203"), U("A-2201")]);
    const area = m.rows.find((r) => r.key === "area")!;
    expect(area.differs).toBe(false);
    expect(area.values).toEqual(["2,627 sq ft, official, super built-up", "2,627 sq ft, official, super built-up"]);
    expect(area.sameNote).toBe(SAME_TYPE_LINE);
    expect(m.differing.map((r) => r.key)).toContain("floor");
    expect(m.same.map((r) => r.key)).toContain("area");
    expect(m.summary).toBe(`These homes differ in: ${m.differing.map((r) => r.short).join(", ")}.`);
  });
  it("the summary names exactly the differing rows (AC-B6)", () => {
    const a = U("A-1203"), mirror = idx.units.find((u) => u.tower === "A" && u.type === "3BHK" && u.levels[0] === a.levels[0] && u.id !== a.id && u.corners[0] !== a.corners[0])!;
    const m = buildCompare([a, mirror]);
    expect(m.differing.every((r) => r.differs)).toBe(true);
    expect(m.same.every((r) => !r.differs)).toBe(true);
    expect(m.differing.map((r) => r.key)).not.toContain("tower");
    expect(m.differing.map((r) => r.key)).not.toContain("floor");
    expect(m.differing.map((r) => r.key)).toContain("facing");
    expect(m.summary).toContain("facing");
    expect(m.summary).not.toContain("floor,");
  });
  it("two copies of the same home say they are the same (AC-B7)", () => {
    const m = buildCompare([U("A-1203"), U("A-1203")]);
    expect(m.differing).toHaveLength(0);
    expect(m.summary).toBe("Apart from the home number, these homes are the same in everything shown.");
  });
  it("duplex floors read 'Floors 16 and 17' and the area is the both-levels figure (AC-B9)", () => {
    const d = U("A-1601");
    expect(floorText(d)).toBe("Floors 16 and 17");
    expect(floorText(U("A-1203"))).toBe("Floor 12");
    const m = buildCompare([d, U("A-1203")]);
    expect(m.rows.find((r) => r.key === "area")!.values[0]).toBe("5,369 sq ft, both levels, official, super built-up");
    expect(m.rows.find((r) => r.key === "area")!.differs).toBe(true);
    expect(m.rows.find((r) => r.key === "type")!.values).toEqual(["Duplex", "3 BHK"]);
  });
  it("a Sky Villa has its official area, floor 30 and no invented fields", () => {
    const m = buildCompare([U("A-30S"), U("A-1203")]);
    expect(m.rows.find((r) => r.key === "area")!.values[0]).toBe("5,946 sq ft, official, super built-up");
    expect(m.rows.find((r) => r.key === "floor")!.values[0]).toBe("Floor 30");
    expect(m.rows.every((r) => r.values.every((v) => v.length > 0))).toBe(true);
  });
  it("mirror corners differ in facing and side, east and west", () => {
    const e = idx.units.find((u) => u.type === "3BHK" && u.corners[0] === "SE")!, w = idx.units.find((u) => u.type === "3BHK" && u.corners[0] === "SW")!;
    const m = buildCompare([e, w]);
    expect(m.rows.find((r) => r.key === "side")!.values).toEqual(["East (SG Highway side)", "West"]);
    expect(m.rows.find((r) => r.key === "view")!.values[0]).toMatch(/^Indicative view: /);
  });
  it("the view row is labelled indicative and names side and band", () => {
    const m = buildCompare([U("A-1203"), U("B-0502")]);
    const v = m.rows.find((r) => r.key === "view")!;
    expect(v.label).toContain("indicative");
    expect(v.values[0]).toMatch(/^Indicative view: [a-z]+( and [a-z]+)?, floors \d+ to \d+/);
  });
});

describe("compare tray state (AC-B1, B11)", () => {
  beforeEach(() => clearCompare());
  it("holds up to three, refuses a fourth with a message, refuses a repeat and an excluded home, and can remove and clear", () => {
    expect(MAX_COMPARE).toBe(3);
    expect(addCompare(U("A-1203")).ok).toBe(true);
    expect(addCompare(U("A-1204")).ok).toBe(true);
    expect(addCompare(U("A-1203"))).toMatchObject({ ok: false, reason: "duplicate" });
    expect(addCompare(U("B-1203")).ok).toBe(true);
    const full = addCompare(U("C-1203"));
    expect(full).toMatchObject({ ok: false, reason: "full" });
    expect(getCompareNotice()).toContain("up to 3");
    expect(getCompareIds()).toHaveLength(3);
    removeCompare("A-1204");
    expect(getCompareIds()).toEqual(["A-1203", "B-1203"]);
    expect(getCompareNotice()).toBeNull();
    const excluded = idx.units.find((u) => u.selection === "excluded")!;
    expect(addCompare(excluded)).toMatchObject({ ok: false, reason: "excluded" });
    expect(getCompareIds()).not.toContain(excluded.id);
    clearCompare();
    expect(getCompareIds()).toEqual([]);
  });
  it("uses no storage", () => {
    const src = fs.readFileSync(path.join(__dirname, "../../src/lib/data/compareState.ts"), "utf8");
    expect(src).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|history\.(push|replace)State/);
  });
});
