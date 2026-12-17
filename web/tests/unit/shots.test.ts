import { describe, expect, it } from "vitest";
import { heroFor, resolveShot, type Shot } from "@/lib/data/useAmaya";
import { parseSelection } from "@/lib/state/store";

const S = (id: string, role: Shot["role"], orientation: Shot["orientation"], pair: string | null = null): Shot =>
  ({ id, label: id, role, orientation, pair, render: "x", beauty: "final" });
const SHOTS = [S("H1d", "hero", "landscape", "PH2"), S("PH2", "hero", "portrait", "H1d"), S("SGHWY", "secondary", "landscape"), S("AERIAL", "secondary", "landscape")];

describe("shot resolution (shots.json from the camera registry)", () => {
  it("picks the hero for the screen orientation", () => {
    expect(heroFor(SHOTS, "landscape")?.id).toBe("H1d");
    expect(heroFor(SHOTS, "portrait")?.id).toBe("PH2");
  });
  it("no or unknown shot -> hero", () => {
    expect(resolveShot(SHOTS, null, "portrait")?.id).toBe("PH2");
    expect(resolveShot(SHOTS, "NOPE", "landscape")?.id).toBe("H1d");
  });
  it("a hero link opened on the other orientation swaps to its pair", () => {
    expect(resolveShot(SHOTS, "H1d", "portrait")?.id).toBe("PH2");
    expect(resolveShot(SHOTS, "PH2", "landscape")?.id).toBe("H1d");
  });
  it("secondary shots are kept on any orientation", () => {
    expect(resolveShot(SHOTS, "AERIAL", "portrait")?.id).toBe("AERIAL");
  });
  it("URL accepts mixed-case camera ids and the location view", () => {
    expect(parseSelection("shot=H1d&view=location")).toMatchObject({ shot: "H1d", view: "location" });
    expect(parseSelection("shot=H1d%3Cx").shot).toBeNull();
  });
});
