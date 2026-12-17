import { describe, expect, it } from "vitest";
import { nextStop, planTo, planToLocation, reverseClip, route, skyView, turnClip, zoomForMpp } from "@/lib/hero/orbit";
import { orbitStops, resolveShot, type Shot } from "@/lib/data/useAmaya";

const mk = (id: string, o: "landscape" | "portrait", stop: number | undefined, role: Shot["role"], pair: string | null): Shot =>
  ({ id, label: id, role, orientation: o, pair, render: "x", beauty: "final", stop, orbitSet: o === "landscape" ? "L" : "P" });
const shots: Shot[] = [
  mk("H1d", "landscape", 0, "hero", "PH2"), mk("PH2", "portrait", 0, "hero", "H1d"),
  mk("OL1", "landscape", 1, "orbit", "OP1"), mk("OP1", "portrait", 1, "orbit", "OL1"),
  mk("OL2", "landscape", 2, "orbit", "OP2"), mk("OP2", "portrait", 2, "orbit", "OL2"),
  mk("OL3", "landscape", 3, "orbit", "OP3"), mk("OP3", "portrait", 3, "orbit", "OL3"),
  mk("SGHWY", "landscape", undefined, "secondary", null),
];

describe("four-view rotation", () => {
  it("lists the four stops of an orientation in order", () => {
    expect(orbitStops(shots, "landscape").map((s) => s.id)).toEqual(["H1d", "OL1", "OL2", "OL3"]);
    expect(orbitStops(shots, "portrait").map((s) => s.id)).toEqual(["PH2", "OP1", "OP2", "OP3"]);
  });
  it("moves exactly one stop per turn, with wraparound both ways", () => {
    const L = orbitStops(shots, "landscape");
    expect(nextStop(L, L[0]!, 1).id).toBe("OL1");
    expect(nextStop(L, L[0]!, -1).id).toBe("OL3");
    expect(nextStop(L, L[3]!, 1).id).toBe("H1d");
  });
  it("picks the clip of the segment being crossed, forwards or reversed", () => {
    expect(turnClip("L", 0, 1)).toBe("/media/orbit/L0_fwd.mp4");
    expect(turnClip("L", 0, -1)).toBe("/media/orbit/L3_rev.mp4");
    expect(turnClip("P", 2, -1)).toBe("/media/orbit/P1_rev.mp4");
    expect(turnClip("P", 3, 1)).toBe("/media/orbit/P3_fwd.mp4");
  });
  it("takes the shortest way round", () => {
    expect(route(4, 0, 3)).toEqual({ dir: -1, steps: 1 });
    expect(route(4, 0, 2)).toEqual({ dir: 1, steps: 2 });
    expect(route(4, 3, 1)).toEqual({ dir: 1, steps: 2 });   // a tie goes right
    expect(route(4, 1, 0)).toEqual({ dir: -1, steps: 1 });
  });
  it("keeps the side when the screen turns (orbit stops swap to their pair)", () => {
    expect(resolveShot(shots, "OL2", "portrait")?.id).toBe("OP2");
    expect(resolveShot(shots, "OP1", "landscape")?.id).toBe("OL1");
    expect(resolveShot(shots, "SGHWY", "portrait")?.id).toBe("SGHWY");
  });
});

describe("camera moves between views (transitions)", () => {
  const g = (id: string, hub: number, o: "landscape" | "portrait" = "landscape"): Shot => ({ ...mk(id, o, undefined, "secondary", null), hub });
  const all = [...shots, g("BALC", 0), g("NBHD", 3), g("LOOKUP", 3), g("NBHD_P", 3, "portrait")];
  const L = orbitStops(all, "landscape"), by = (id: string) => all.find((s) => s.id === id)!;
  const path = (a: string, b: string) => planTo(L, by(a), by(b)).map((s) => `${s.url.replace(/^\/media\/(orbit|fly)\//, "")}>${s.to}`);
  it("goes out from the hub side in one move", () => {
    expect(path("H1d", "BALC")).toEqual(["L_BALC_fwd.mp4>BALC"]);
  });
  it("turns round to the hub side first (shortest way), then out", () => {
    expect(path("H1d", "NBHD")).toEqual(["L3_rev.mp4>OL3", "L_NBHD_fwd.mp4>NBHD"]);
    expect(path("OL1", "NBHD")).toEqual(["L1_fwd.mp4>OL2", "L2_fwd.mp4>OL3", "L_NBHD_fwd.mp4>NBHD"]);
  });
  it("between gallery views goes back to the side, round, and out again", () => {
    expect(path("NBHD", "LOOKUP")).toEqual(["L_NBHD_rev.mp4>OL3", "L_LOOKUP_fwd.mp4>LOOKUP"]);
    expect(path("BALC", "NBHD")).toEqual(["L_BALC_rev.mp4>H1d", "L3_rev.mp4>OL3", "L_NBHD_fwd.mp4>NBHD"]);
  });
  it("returns to the side of the four (overview)", () => {
    expect(path("NBHD", "OL3")).toEqual(["L_NBHD_rev.mp4>OL3"]);
    expect(path("NBHD", "H1d")).toEqual(["L_NBHD_rev.mp4>OL3", "L3_fwd.mp4>H1d"]);
  });
  it("never mixes the landscape and portrait sets", () => {
    expect(planTo(L, by("H1d"), by("NBHD_P"))).toEqual([]);
  });
  it("pulls up to Location from the current side, via the hub from a gallery view", () => {
    expect(planToLocation(L, by("OL2")).map((s) => s.url)).toEqual(["/media/fly/L_loc2_fwd.mp4"]);
    expect(planToLocation(L, by("NBHD")).map((s) => s.to)).toEqual(["OL3", "location"]);
  });
  it("hands over to the map at the scale of the pull-up's last frame", () => {
    const v = skyView("L", 1600)!;
    expect(v.mpp).toBeCloseTo(3120 / 1600, 6);
    expect(v.northM).toBeCloseTo(22.69, 1);
    // 1.95 m per pixel at 23.1 deg N is close to web-map zoom 15
    expect(zoomForMpp(v.mpp, 23.1117)).toBeGreaterThan(14.9);
    expect(zoomForMpp(v.mpp, 23.1117)).toBeLessThan(15.2);
  });
});

describe("reversing a move", () => {
  it("names the same move played backwards for every kind of clip", () => {
    expect(reverseClip("/media/orbit/L0_fwd.mp4")).toBe("/media/orbit/L0_rev.mp4");
    expect(reverseClip("/media/orbit/P3_rev.mp4")).toBe("/media/orbit/P3_fwd.mp4");
    expect(reverseClip("/media/fly/L_BALC_fwd.mp4")).toBe("/media/fly/L_BALC_rev.mp4");
    expect(reverseClip("/media/fly/P_loc2_rev.mp4")).toBe("/media/fly/P_loc2_fwd.mp4");
    expect(reverseClip(reverseClip("/media/fly/P_TOP_P_fwd.mp4"))).toBe("/media/fly/P_TOP_P_fwd.mp4");
  });
});
