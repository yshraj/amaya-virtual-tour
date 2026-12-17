import { describe, expect, it } from "vitest";
import { homeActions, HOME_ACTION_LABEL } from "@/lib/data/homeActions";

const ids = (a: ReturnType<typeof homeActions>) => a.map((x) => x.id);
const primaries = (a: ReturnType<typeof homeActions>) => a.filter((x) => x.tone === "primary").map((x) => x.id);

describe("home card actions", () => {
  it("a home with a plan leads with the plan; Back names its floor last", () => {
    const a = homeActions({ hasPlan: true, hasOutlook: true, sheetHref: null, backLevel: 21 });
    expect(ids(a)).toEqual(["plan", "outlook", "back"]);   // Enquire lives in the header on every screen
    expect(a[0]).toMatchObject({ label: "Open the floor plan", tone: "primary" });
    expect(a[a.length - 1]).toMatchObject({ label: "Back to floor 21", tone: "tertiary" });
  });

  it("a Sky Villa (no plan sheet) never offers the plan; its primary action is the view from the home", () => {
    const a = homeActions({ hasPlan: false, hasOutlook: true, sheetHref: "/story/plan_skyvilla.webp", backLevel: 30 });
    expect(ids(a)).toEqual(["outlook", "sheet", "back"]);
    expect(a.some((x) => x.label === HOME_ACTION_LABEL.plan)).toBe(false);
    expect(primaries(a)).toEqual(["outlook"]);
    expect(a.find((x) => x.id === "sheet")).toMatchObject({ href: "/story/plan_skyvilla.webp", tone: "secondary" });
  });

  it("with neither a plan nor a view, enquiry is the single primary action", () => {
    const a = homeActions({ hasPlan: false, hasOutlook: false, sheetHref: null, backLevel: null });
    expect(ids(a)).toEqual(["enquire"]);
    expect(primaries(a)).toEqual(["enquire"]);
  });

  it("exactly one primary action at most, and every label is verb + object or Back to <place>", () => {
    for (const hasPlan of [true, false]) for (const hasOutlook of [true, false]) for (const sheetHref of [null, "/s.webp"]) {
      const a = homeActions({ hasPlan, hasOutlook, sheetHref, backLevel: 12 });
      expect(primaries(a).length).toBeLessThanOrEqual(1);
      for (const x of a) expect(x.label).toMatch(/^(Open|View|Enquire|Back to floor \d+)/);
    }
  });
});
