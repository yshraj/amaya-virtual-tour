import { describe, expect, it } from "vitest";
import { placeName } from "@/lib/hero/placeName";

describe("placeName (status line destination)", () => {
  it("names a side the way the dock does", () => {
    expect(placeName({ id: "OL3", role: "orbit", side: "south", label: "From the south" })).toBe("the south side");
    expect(placeName({ id: "OL1", role: "orbit", side: "north-east", label: "From the north-east" })).toBe("the north-east side");
    expect(placeName({ id: "H1d", role: "hero", side: "east", label: "Highway view" })).toBe("the east side");
  });
  it("reads gallery views as plain phrases", () => {
    expect(placeName({ id: "TOP", role: "secondary", label: "From above" })).toBe("the view from above");
    expect(placeName({ id: "SGHWY", role: "secondary", label: "From SG Highway" })).toBe("the view from SG Highway");
    expect(placeName({ id: "LOOKUP", role: "secondary", label: "Looking up" })).toBe("the view looking up");
    expect(placeName({ id: "NBHD", role: "secondary", label: "Neighbourhood" })).toBe("the neighbourhood view");
    expect(placeName({ id: "BALC", role: "secondary", label: "Balconies" })).toBe("the balconies view");
    expect(placeName({ id: "TOPA", role: "closeup", label: "Tower A from above" })).toBe("Tower A from above");
  });
  it("never produces 'Going to From …'", () => {
    for (const label of ["From the south", "From above", "From SG Highway"]) expect(placeName({ id: "x", role: "secondary", label })).not.toMatch(/^From/);
  });
  it("is null without a label", () => { expect(placeName(null)).toBeNull(); expect(placeName({ id: "x" })).toBeNull(); });
});
