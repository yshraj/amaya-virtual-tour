import { describe, expect, it } from "vitest";
import {
  advanceBridge, bridgeEligibility, bridgeGone, cancelBridge, doorBadge, dissolveProgress, labelShown, pictureOpacity, pushProgress,
  startBridge, walkVisible, windowPushK, BRIDGE_PUSH_MAX,
} from "@/lib/walk/bridge";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildIndex, type RawRegister, type UnitInfo } from "@/lib/data/register";

const idx = buildIndex(JSON.parse(readFileSync(join(process.cwd(), "public", "data", "amaya_units.json"), "utf8")) as RawRegister);
const all: UnitInfo[] = [...idx.unitById.values()];
const unit = (id: string) => idx.unitById.get(id)!;

describe("bridge timeline (full motion)", () => {
  it("is in push until 900 ms, even when ready from the start", () => {
    const s0 = startBridge(1, 0, false, true);
    // a ready walkthrough at the start still waits for the push: the push ends at 900 ms
    expect(s0.phase).toBe("push");
    expect(advanceBridge(s0, 899, true).phase).toBe("push");
    const d = advanceBridge(s0, 900, true);
    expect(d.phase).toBe("dissolve");
    expect(advanceBridge(d, 1199, true).phase).toBe("dissolve");
    expect(advanceBridge(d, 1200, true).phase).toBe("settled");
  });

  it("the push uses the baked cubic ease (0 at start, 1 at 900 ms, exact midpoint 0.5)", () => {
    const s = startBridge(1, 0, false, false);
    expect(pushProgress(s, 0)).toBe(0);
    expect(pushProgress(s, 450)).toBeCloseTo(0.5, 6);
    expect(pushProgress(s, 900)).toBe(1);
    expect(pushProgress(s, 300)).toBeLessThan(0.5);   // slow start
  });

  it("the picture is fully opaque through the push and dissolves down to 0 at settle; the walkthrough is hidden until the dissolve", () => {
    const s = startBridge(1, 0, false, true);
    expect(pictureOpacity(s, 500)).toBe(1);
    expect(walkVisible(s)).toBe(false);
    const d = advanceBridge(s, 900, true);
    expect(walkVisible(d)).toBe(true);
    expect(pictureOpacity(d, 1050)).toBeCloseTo(0.5, 6);
    expect(dissolveProgress(d, 1050)).toBeCloseTo(0.5, 6);
    const done = advanceBridge(d, 1200, true);
    expect(pictureOpacity(done, 1200)).toBe(0);
    expect(dissolveProgress(done, 1200)).toBe(1);
  });
});

describe("bridge timeline (late media)", () => {
  it("holds the frame when the walkthrough is not ready at 900 ms, labels it after 300 ms, then dissolves when ready", () => {
    const s0 = startBridge(1, 0, false, false);
    const h = advanceBridge(s0, 900, false);
    expect(h.phase).toBe("hold");
    expect(labelShown(h, 1100)).toBe(false);
    expect(labelShown(h, 1200)).toBe(true);
    expect(advanceBridge(h, 2000, false).phase).toBe("hold");
    const d = advanceBridge(h, 2000, true);
    expect(d.phase).toBe("dissolve");
    expect(d.phaseAt).toBe(2000);
    expect(advanceBridge(d, 2300, true).phase).toBe("settled");
  });

  it("the label never shows during the push or the dissolve", () => {
    const s = startBridge(1, 0, false, true);
    expect(labelShown(s, 800)).toBe(false);
    expect(labelShown(advanceBridge(s, 900, true), 1000)).toBe(false);
  });
});

describe("bridge timeline (reduced motion)", () => {
  it("no push: progress is 1 at once, dissolve is 250 ms", () => {
    const s = startBridge(1, 0, true, true);
    expect(pushProgress(s, 0)).toBe(1);
    expect(s.phase).toBe("dissolve");
    expect(advanceBridge(s, 249, true).phase).toBe("dissolve");
    expect(advanceBridge(s, 250, true).phase).toBe("settled");
  });

  it("when not ready it holds without a push, then dissolves when ready", () => {
    const s = startBridge(1, 0, true, false);
    expect(s.phase).toBe("hold");
    expect(advanceBridge(s, 5000, true).phase).toBe("dissolve");
  });
});

describe("interruption (latest intent wins)", () => {
  it("cancelling mid-push fades the picture out over 200 ms and never shows the walkthrough", () => {
    const s = startBridge(1, 0, false, true);
    const c = cancelBridge(s, 400);
    expect(c.phase).toBe("cancelled");
    expect(pictureOpacity(c, 400)).toBe(1);
    expect(pictureOpacity(c, 500)).toBeCloseTo(0.5, 6);
    expect(pictureOpacity(c, 600)).toBe(0);
    expect(walkVisible(c)).toBe(false);
    expect(bridgeGone(c, 599)).toBe(false);
    expect(bridgeGone(c, 600)).toBe(true);
  });

  it("cancelling during the dissolve also cancels cleanly", () => {
    const d = advanceBridge(startBridge(1, 0, false, true), 900, true);
    const c = cancelBridge(d, 1000);
    expect(c.phase).toBe("cancelled");
    expect(walkVisible(c)).toBe(false);
  });

  it("a settled bridge is not cancelled into a fade (nothing to undo)", () => {
    const s = advanceBridge(startBridge(1, 0, false, true), 1200, true);
    expect(s.phase).toBe("settled");
    expect(cancelBridge(s, 1300)).toBe(s);
  });

  it("a new intent is a new bridge: the id changes and the timeline restarts from its own start", () => {
    const first = startBridge(1, 0, false, true);
    const second = startBridge(2, 1000, false, true);
    expect(second.id).toBe(2);
    expect(second.t0).toBe(1000);
    expect(second.phase).toBe("push");
    expect(first.id).toBe(1);
  });
});

describe("eligibility and data", () => {
  it("excluded homes (floors 18 and 20) never enter (DR-U2)", () => {
    expect(bridgeEligibility(unit("A-1801"))).toEqual({ enter: false, guided: false });
    expect(bridgeEligibility(unit("B-2004"))).toEqual({ enter: false, guided: false });
  });

  it("the pilot simplex (3 BHK) enters the guided journey; a sky villa has no walkthrough", () => {
    expect(bridgeEligibility(unit("B-1201"))).toEqual({ enter: true, guided: true });
    const sky = all.find((u) => u.type === "SKYVILLA" && u.selection !== "excluded");
    if (sky) expect(bridgeEligibility(sky).enter).toBe(false);
  });

  it("a duplex enters the existing tour with the same bridge, not the guided route", () => {
    const dup = all.find((u) => u.type === "DUPLEX" && u.selection !== "excluded");
    if (dup) expect(bridgeEligibility(dup)).toEqual({ enter: true, guided: false });
  });

  it("the door badge is data only and says the carpet area is not published", () => {
    const b = doorBadge(unit("B-1201"));
    expect(b.home).toBe("B-1201");
    expect(b.type).toBe("3 BHK");
    expect(b.area).toBe("Carpet area not yet published");
  });

  it("window push: fills about 70 % of the height, floor band minimum 1.5, capped at the limit", () => {
    expect(windowPushK({ h: 1000 }, { x0: 0, x1: 1, y0: 0, y1: 300 })).toBeCloseTo(2.333, 2);
    expect(windowPushK({ h: 1000 }, { x0: 0, x1: 1, y0: 0, y1: 600 })).toBe(1.5);
    expect(windowPushK({ h: 1000 }, { x0: 0, x1: 1, y0: 0, y1: 10 })).toBe(BRIDGE_PUSH_MAX);
    expect(windowPushK({ h: 1000 }, { x0: 0, x1: 1, y0: 5, y1: 5 })).toBe(1);
  });
});
