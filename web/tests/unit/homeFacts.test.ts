import { describe, expect, it } from "vitest";
import { SUN_BY_CORNER, TYPE_AREA } from "@/lib/data/homeFacts";

// AC-B14: moving the constants into one module did not change the copy (these are the strings CompareTypes, the story page and the plan sheet showed before).
describe("shared home facts keep their copy", () => {
  it("official super built-up areas", () => {
    expect(TYPE_AREA).toEqual({ simplex: "2,627 sq ft", duplex: "5,369 sq ft", skyvilla: "5,946 sq ft" });
    expect(`${TYPE_AREA.simplex} super built-up area`).toBe("2,627 sq ft super built-up area");
    expect(`${TYPE_AREA.duplex} super built-up area, on two levels`).toBe("5,369 sq ft super built-up area, on two levels");
    expect(`${TYPE_AREA.skyvilla} super built-up area, on the 30th floor`).toBe("5,946 sq ft super built-up area, on the 30th floor");
  });
  it("sun sentences per corner", () => {
    expect(SUN_BY_CORNER).toEqual({
      SE: "Morning sun on the highway side; the south side has sun through the middle of the day for most of the year.",
      NE: "Morning sun on the highway side; the north side has little direct sun.",
      SW: "Afternoon and evening sun on the west side; the south side has sun through the middle of the day for most of the year.",
      NW: "Afternoon and evening sun on the west side; the north side has little direct sun.",
    });
  });
});
