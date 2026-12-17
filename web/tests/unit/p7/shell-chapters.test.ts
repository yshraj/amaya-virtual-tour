import { describe, expect, it } from "vitest";
import { CHAPTERS, chapterIndex, segmentStates } from "@/components/shell/chapters";
import { p7Flags } from "@/lib/flags";

// P7-C1: the walkthrough progress line maps rooms to four chapters (06 section 3.1; grouping is open question O-4).
describe("progress chapters", () => {
  it("has the four proposed chapters in order", () => {
    expect(CHAPTERS.map((c) => c.label)).toEqual(["Arrive", "Living", "Kitchen and balcony", "Bedrooms"]);
  });

  it("maps a room to its chapter, and strips the position suffix of a repeated room", () => {
    expect(chapterIndex("Vestibule")).toBe(0);
    expect(chapterIndex("Living and dining")).toBe(1);
    expect(chapterIndex("Living room · Left")).toBe(1);
    expect(chapterIndex("Balcony")).toBe(2);
    expect(chapterIndex("Bedroom 1")).toBe(3);
    expect(chapterIndex("Unknown room")).toBe(-1);
    expect(chapterIndex(null)).toBe(-1);
  });

  it("marks past, current and future chapters", () => {
    expect(segmentStates("Kitchen")).toEqual(["past", "past", "current", "future"]);
    expect(segmentStates("Arrival court")).toEqual(["current", "future", "future", "future"]);
  });

  it("leaves every chapter in the future when the room is unknown or absent", () => {
    expect(segmentStates(null)).toEqual(["future", "future", "future", "future"]);
    expect(segmentStates("Not a room")).toEqual(["future", "future", "future", "future"]);
  });
});

describe("?p7ui flag (A1 module)", () => {
  it("is on with ?p7ui and off with ?p7=0 or without it", () => {
    expect(p7Flags("?p7ui").p7ui).toBe(true);
    expect(p7Flags("?p7ui=0").p7ui).toBe(false);
    expect(p7Flags("?p7ui&p7=0").p7ui).toBe(false);
    expect(p7Flags("").p7ui).toBe(false);
  });
});
