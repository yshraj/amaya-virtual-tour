import { describe, expect, it } from "vitest";
import { floorRailEdges } from "@/components/panel/floorRail";

describe("phone floor rail edges", () => {
  it("at the start, floors are hidden only past the right edge", () => {
    expect(floorRailEdges(0, 600, 390)).toEqual({ start: false, end: true });
  });
  it("at the end, floors are hidden only past the left edge", () => {
    expect(floorRailEdges(210, 600, 390)).toEqual({ start: true, end: false });
  });
  it("in the middle, both edges hide floors; a rail that fits shows no fade", () => {
    expect(floorRailEdges(100, 600, 390)).toEqual({ start: true, end: true });
    expect(floorRailEdges(0, 300, 390)).toEqual({ start: false, end: false });
  });
  it("sub-pixel rounding does not count as hidden floors", () => {
    expect(floorRailEdges(1, 600, 390)).toEqual({ start: false, end: true });
  });
});
