import { describe, expect, it } from "vitest";
import { floorOf, isFlagged, isSelectable, parseUnitId, statusCopy, typeLabel } from "@/live/proxy/register";
import { INITIAL, formatUrl, parseUrl, reduce, levelOf } from "@/live/selection/state";

const KNOWN = new Set(["A-0101", "B-1204", "C-30N", "A-1801", "B-30S"]);

describe("unit register", () => {
  it("parses floor and plan position", () => {
    expect(parseUnitId("A-0101")).toEqual({ tower: "A", level: 1, position: "01", skyVilla: false });
    expect(parseUnitId("B-1204")).toMatchObject({ tower: "B", level: 12, position: "04" });
  });
  it("parses sky villas with S and N suffixes", () => {
    expect(parseUnitId("C-30N")).toMatchObject({ tower: "C", level: 30, position: "N", skyVilla: true });
    expect(parseUnitId("B-30S")).toMatchObject({ level: 30, position: "S", skyVilla: true });
    expect(floorOf("B-30S")).toBe(30);
  });
  it("rejects anything outside the id scheme", () => {
    expect(parseUnitId("D-0101")).toBeNull();
    expect(parseUnitId("A-101")).toBeNull();
  });
  it("selection rule: excluded is not selectable, provisional is flagged", () => {
    expect(isSelectable("excluded")).toBe(false);
    expect(isSelectable("provisional")).toBe(true);
    expect(isFlagged("provisional")).toBe(true);
    expect(statusCopy("provisional")).toMatch(/confirmed/);
  });
  it("type labels never invent a type", () => {
    expect(typeLabel("3BHK")).toBe("3 bedroom");
    expect(typeLabel(undefined)).toMatch(/not in the register/);
  });
});

describe("selection state", () => {
  it("selecting a home sets tower and floor from its id", () => {
    const s = reduce(INITIAL, { type: "home", id: "B-1204", tower: "B", floor: 12, status: "confirmed" });
    expect(s).toMatchObject({ tower: "B", floor: 12, home: "B-1204" });
    expect(levelOf(s)).toBe("home");
  });
  it("excluded homes cannot be selected", () => {
    const s = reduce(INITIAL, { type: "home", id: "A-1801", tower: "A", floor: 18, status: "excluded" });
    expect(s.home).toBeNull();
  });
  it("back steps one level at a time", () => {
    let s = reduce(INITIAL, { type: "home", id: "B-1204", tower: "B", floor: 12, status: "confirmed" });
    s = reduce(s, { type: "back" });
    expect(levelOf(s)).toBe("floor");
    s = reduce(s, { type: "back" });
    expect(levelOf(s)).toBe("tower");
    s = reduce(s, { type: "back" });
    expect(levelOf(s)).toBe("building");
  });
});

describe("URL state", () => {
  it("parses look, tower, floor and home", () => {
    const s = parseUrl("?look=evening&t=B&f=12&h=B-1204", KNOWN);
    expect(s).toMatchObject({ look: "evening", tower: "B", floor: 12, home: "B-1204" });
  });
  it("drops invalid values instead of failing", () => {
    const s = parseUrl("?look=sunrise&t=Z&f=99&h=ZZ-9", KNOWN);
    expect(s).toMatchObject({ look: "day", tower: null, floor: null, home: null });
  });
  it("a home id not in the register is dropped", () => {
    expect(parseUrl("?h=A-9999", KNOWN).home).toBeNull();
  });
  it("formats and parses round-trip", () => {
    const s = parseUrl("?look=night&t=C&f=7", KNOWN);
    const q = formatUrl(s);
    expect(parseUrl(q, KNOWN)).toMatchObject({ look: "night", tower: "C", floor: 7 });
  });
  it("the default look is not written to the URL", () => {
    expect(formatUrl(INITIAL)).toBe("");
  });
});
