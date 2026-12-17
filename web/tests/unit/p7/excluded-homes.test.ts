import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isSelectable, selectionNote } from "@/lib/data/rules";
import type { UnitInfo } from "@/lib/data/register";

/*
 * P7-B3 (DR-U2): the 24 excluded homes (floors 18 and 20) must never be shown as available. Experience.styleOf and outlineOf
 * return no hover affordance for an unselectable home; this test pins the data rule they rely on, from the real register.
 */
const units = JSON.parse(readFileSync(join(process.cwd(), "public", "data", "amaya_units.json"), "utf8")) as { units?: UnitInfo[] } | UnitInfo[];
const list: UnitInfo[] = Array.isArray(units) ? units : (units.units ?? []);

describe("excluded homes (DR-U2)", () => {
  const excluded = list.filter((u) => u.selection === "excluded");
  it("the register holds the 24 excluded homes on floors 18 and 20", () => {
    expect(excluded.length).toBe(24);
    for (const u of excluded) expect(u.levels.some((l: number) => l === 18 || l === 20)).toBe(true);
  });
  it("every excluded home is non-selectable and uses the neutral wording", () => {
    for (const u of excluded) {
      expect(isSelectable(u)).toBe(false);
      expect(selectionNote(u)).toBe("Configuration being confirmed: this home can’t be selected yet.");
    }
  });
  it("no selectable home is excluded by mistake", () => {
    for (const u of list.filter((x) => x.selection !== "excluded")) expect(isSelectable(u)).toBe(true);
  });
});
