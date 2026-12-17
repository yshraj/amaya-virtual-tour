import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { mediaFor, preparingLine, readTypeMedia, safeAssetPath } from "@/lib/data/mediaByType";
import { buildIndex, type RawRegister } from "@/lib/data/register";

const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/data/amaya_units.json"), "utf8")) as RawRegister;

describe("Sky Villa media (data only, nothing invented)", () => {
  it("the real register declares the Sky Villa official sheet and leaves plan and interior empty", () => {
    const idx = buildIndex(raw);
    const m = mediaFor(idx.media, "SKYVILLA");
    expect(m.official_sheet).toBe("/story/plan_skyvilla.webp");
    expect(m.plan).toBeNull();
    expect(m.interior).toBeNull();
    expect(m.walkthrough).toBeNull();
    expect(preparingLine(m)).toBe("Measured plan and interiors for the Sky Villas are being prepared.");
  });

  it("a type with no declaration gets empty media and no preparing line", () => {
    const m = mediaFor(readTypeMedia(undefined), "3BHK");
    expect(m).toMatchObject({ official_sheet: null, plan: null, preparing: [] });
    expect(preparingLine(m)).toBeNull();
  });

  it("a slot that now has an asset is no longer named as being prepared", () => {
    const m = mediaFor(readTypeMedia({ SKYVILLA: { label_plural: "Sky Villas", plan: "/plans/skyvilla.svg", interior: null, preparing: ["plan", "interior"] } }), "SKYVILLA");
    expect(preparingLine(m)).toBe("Interiors for the Sky Villas are being prepared.");
  });

  it("rejects unsafe asset paths and unknown preparing slots", () => {
    expect(safeAssetPath("https://example.com/x.webp")).toBeNull();
    expect(safeAssetPath("/a/../secret.json")).toBeNull();
    expect(safeAssetPath("/story/plan_skyvilla.webp")).toBe("/story/plan_skyvilla.webp");
    const m = mediaFor(readTypeMedia({ X: { label_plural: "Xs", preparing: ["plan", "bogus"], plan: "https://x" } }), "X");
    expect(m.plan).toBeNull();
    expect(m.preparing).toEqual(["plan"]);
  });

  it("grammar follows the named items: one singular item takes is; a plural item or several take are", () => {
    const planOnly = mediaFor(readTypeMedia({ X: { label_plural: "Xs", interior: "/i.webp", preparing: ["plan", "interior"] } }), "X");
    expect(preparingLine(planOnly)).toBe("Measured plan for the Xs is being prepared.");
    const both = mediaFor(readTypeMedia({ X: { label_plural: "Xs", preparing: ["plan", "interior"] } }), "X");
    expect(preparingLine(both)).toBe("Measured plan and interiors for the Xs are being prepared.");
  });

  it("names no slot without a label", () => {
    expect(preparingLine(mediaFor(readTypeMedia({ X: { preparing: ["plan"] } }), "X"))).toBeNull();
  });
});
