import { describe, expect, it } from "vitest";
import { liveWalkOffered, liveWalkWanted } from "../../src/lib/live3d/support";

const desk = { coarse: false, width: 1440 }, phone = { coarse: true, width: 390 };
describe("liveWalkWanted (owner decision 2026-12-08: live 3D is the desktop default, phones keep the panorama)", () => {
  it("a desktop-class device opens live 3D for the simplex home by default", () => {
    expect(liveWalkWanted("simplex", "", desk)).toBe(true);
    expect(liveWalkWanted("simplex", "?view=tour&tower=A", desk)).toBe(true);
  });
  it("phones, coarse pointers and narrow windows keep the panorama by default", () => {
    expect(liveWalkWanted("simplex", "", phone)).toBe(false);
    expect(liveWalkWanted("simplex", "", { coarse: true, width: 1280 })).toBe(false);   // a touch tablet
    expect(liveWalkWanted("simplex", "", { coarse: false, width: 700 })).toBe(false);
  });
  it("the buyer's photo-walkthrough choice (?walk=pano) keeps the panorama on desktop", () => {
    expect(liveWalkWanted("simplex", "?walk=pano", desk)).toBe(false);
  });
  it("?walk=live selects live 3D for the simplex home (the explicit choice, also forced on a touch device for testing)", () => {
    expect(liveWalkWanted("simplex", "?walk=live")).toBe(true);
    expect(liveWalkWanted("simplex", "?tower=A&walk=live")).toBe(true);
  });
  it("duplex and Sky Villa (null) never use it: the panorama stays", () => {
    expect(liveWalkWanted("duplex", "?walk=live")).toBe(false);
    expect(liveWalkWanted(null, "?walk=live")).toBe(false);
    expect(liveWalkWanted("duplex", "", desk)).toBe(false);
  });
  it("?walk=pano and the legacy flags win over ?walk=live", () => {
    expect(liveWalkWanted("simplex", "?walk=pano&walk=live")).toBe(false);
    expect(liveWalkWanted("simplex", "?p7=0&walk=live")).toBe(false);
    expect(liveWalkWanted("simplex", "?p7walk=0&walk=live")).toBe(false);
    expect(liveWalkWanted("simplex", "?p7walk=1&p7ui=1&walk=live")).toBe(false);
    expect(liveWalkWanted("simplex", "?p7walk=0", desk)).toBe(false);
  });
});

describe("liveWalkOffered with the entry switched off (NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON=0)", () => {
  it("is never shown, but ?walk=live still selects live 3D by address", () => {
    expect(liveWalkOffered("simplex", "", desk, false)).toBe(false);
    expect(liveWalkWanted("simplex", "?walk=live")).toBe(true);
  });
});

describe("liveWalkOffered (is the 'Walk in 3D (prototype)' entry shown?)", () => {
  it("only for the simplex home on a desktop-class device", () => {
    expect(liveWalkOffered("simplex", "", desk)).toBe(true);
    expect(liveWalkOffered("duplex", "", desk)).toBe(false);
    expect(liveWalkOffered(null, "", desk)).toBe(false);
  });
  it("not on phones, coarse pointers or narrow windows (they keep the panorama)", () => {
    expect(liveWalkOffered("simplex", "", phone)).toBe(false);
    expect(liveWalkOffered("simplex", "", { coarse: false, width: 700 })).toBe(false);
  });
  it("not when the address asks for a legacy walkthrough; ?walk=pano still offers the way back to the prototype", () => {
    expect(liveWalkOffered("simplex", "?walk=pano", desk)).toBe(true);
    expect(liveWalkOffered("simplex", "?p7=0", desk)).toBe(false);
    expect(liveWalkOffered("simplex", "?p7walk=0", desk)).toBe(false);
  });
});
