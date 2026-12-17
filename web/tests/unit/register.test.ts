import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildIndex, type RawRegister } from "@/lib/data/register";
import { isSelectable, normaliseSelection, provenanceLabel, tourFor, unitTitle } from "@/lib/data/rules";
import { EMPTY_SELECTION, parseSelection, serializeSelection } from "@/lib/state/store";

// The real Phase 1 register (single source of truth). Expected figures below come from the register's own
// `counts` block, so the test checks internal consistency rather than restating numbers.
const raw = JSON.parse(readFileSync(new URL("../../public/data/amaya_units.json", import.meta.url), "utf8")) as RawRegister;
const idx = buildIndex(raw);

describe("register index (M2)", () => {
  it("matches the register's own counts", () => {
    expect(idx.units.length).toBe(raw.counts.total);
    const byType: Record<string, number> = {};
    const bySel: Record<string, number> = {};
    for (const u of idx.units) { byType[u.type] = (byType[u.type] ?? 0) + 1; bySel[u.selection] = (bySel[u.selection] ?? 0) + 1; }
    expect(byType).toEqual(raw.counts.by_type);
    expect(bySel).toEqual(raw.counts.by_selection);
  });

  it("has every level of the level map for every tower", () => {
    const n = Object.keys(raw.level_maps.plans).length;
    for (const t of idx.towers) expect(idx.floorsOf(t.id).length).toBe(n);
  });

  it("puts every home on each of its levels, and floors hold only homes of their level type", () => {
    for (const u of idx.units) for (const l of u.levels) expect(idx.floor(u.tower, l)?.unitIds).toContain(u.id);
    for (const t of idx.towers) for (const f of idx.floorsOf(t.id)) {
      expect(f.unitIds.length).toBeGreaterThan(0);
      for (const id of f.unitIds) {
        const u = idx.unitById.get(id)!;
        const expected = f.levelType.startsWith("DUPLEX") ? "DUPLEX" : f.levelType;
        expect(u.type).toBe(expected);
      }
    }
  });

  it("keys duplexes on their lower level and spans two consecutive levels", () => {
    for (const u of idx.units.filter((x) => x.type === "DUPLEX")) {
      expect(u.levels.length).toBe(2);
      expect(u.levels[1]).toBe(u.primaryLevel + 1);
      expect(raw.level_maps.plans[String(u.primaryLevel)]).toBe("DUPLEX_LOWER");
      expect(u.id).toMatch(new RegExp(`^${u.tower}-${String(u.primaryLevel).padStart(2, "0")}`));
    }
  });

  it("places Sky Villas on the Sky Villa level only", () => {
    const svLevels = Object.entries(raw.level_maps.plans).filter(([, v]) => v === "SKYVILLA").map(([k]) => Number(k));
    for (const u of idx.units.filter((x) => x.type === "SKYVILLA")) expect(svLevels).toContain(u.primaryLevel);
  });

  it("derives corner labels from the id scheme", () => {
    expect(idx.cornerByCode.size).toBeGreaterThanOrEqual(4);
    for (const u of idx.units) for (const c of u.corners) expect(c).not.toBe("?");
  });
});

describe("selection rules (M2)", () => {
  it("never lets an excluded home be selected; keeps tower and floor", () => {
    for (const u of idx.units.filter((x) => !isSelectable(x))) {
      const { selection, dropped } = normaliseSelection({ ...EMPTY_SELECTION, unit: u.id, view: "location" }, idx);
      expect(selection.unit).toBeNull();
      expect(selection.tower).toBe(u.tower);
      expect(selection.floor).toBe(u.primaryLevel);
      expect(dropped).toMatch(/confirmed/i);
    }
  });

  it("round-trips every selectable home through the URL", () => {
    for (const u of idx.units.filter(isSelectable)) {
      const n = normaliseSelection({ ...EMPTY_SELECTION, unit: u.id, view: "location", shot: "SGHWY" }, idx).selection;
      expect(n).toEqual({ ...EMPTY_SELECTION, tower: u.tower, floor: u.primaryLevel, unit: u.id, view: "location", shot: "SGHWY" });
      expect(parseSelection(serializeSelection(n))).toEqual(n);
    }
  });

  it("drops unknown ids and floors", () => {
    expect(normaliseSelection(parseSelection("unit=Z-9999"), idx).selection.unit).toBeNull();
    expect(normaliseSelection(parseSelection("tower=A&floor=99"), idx).selection.floor).toBeNull();
  });

  it("labels provenance honestly and titles every home", () => {
    for (const u of idx.units) {
      expect(provenanceLabel(u.conf).text.length).toBeGreaterThan(0);
      expect(unitTitle(u)).toMatch(/^Tower [ABC] · Floors? \d/);
    }
    expect(idx.units.filter((u) => provenanceLabel(u.conf).tone === "interpreted").length).toBeGreaterThan(0);
  });
});

describe("views over the images (N-A1, 15 §15.3)", () => {
  const simplex = idx.units.find((u) => isSelectable(u) && u.type === "3BHK")!;
  const duplex = idx.units.find((u) => isSelectable(u) && u.type === "DUPLEX");
  const villa = idx.units.find((u) => isSelectable(u) && u.type === "SKYVILLA");
  it("a plan or tour without a home falls back to the images", () => {
    expect(normaliseSelection(parseSelection("view=plan&tower=B&floor=12"), idx).selection.view).toBeNull();
    expect(normaliseSelection(parseSelection("view=tour"), idx).selection.view).toBeNull();
  });
  it("keeps plan and tour for a home that has them, with the room only on the tour", () => {
    const n = normaliseSelection(parseSelection(`view=tour&unit=${simplex.id}&room=kitchen&light=sunset`), idx).selection;
    expect(n).toMatchObject({ view: "tour", unit: simplex.id, room: "kitchen", light: "sunset" });
    expect(normaliseSelection(parseSelection(`view=plan&unit=${simplex.id}&room=kitchen`), idx).selection.room).toBeNull();
    if (duplex) expect(tourFor(duplex)).toBe("duplex");
    // a buyer build: the duplex walkthrough is hidden until it is approved (decision O-4); simplex is unaffected
    if (duplex) expect(tourFor(duplex, false)).toBeNull();
  });
  it("a Sky Villa has no walkthrough: the tour falls back to its plan, with a note", () => {
    if (!villa) return;
    const r = normaliseSelection(parseSelection(`view=tour&unit=${villa.id}`), idx);
    expect(r.selection.view).toBe("plan");
    expect(r.dropped).toMatch(/No walkthrough/);
  });
  it("outlook needs a home or a floor", () => {
    expect(normaliseSelection(parseSelection("view=outlook&tower=B"), idx).selection.view).toBeNull();
    expect(normaliseSelection(parseSelection("view=outlook&tower=B&floor=12"), idx).selection.view).toBe("outlook");
  });
  it("drops unknown light values and malformed rooms", () => {
    expect(parseSelection("light=noon").light).toBeNull();
    expect(parseSelection("view=tour&room=<x>").room).toBeNull();
    expect(parseSelection("view=tour&room=lower-double-height-living-room").room).toBe("lower-double-height-living-room");
  });
});
