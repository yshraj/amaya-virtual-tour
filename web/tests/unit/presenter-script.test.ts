import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildIndex, type RawRegister } from "@/lib/data/register";
import { isSelectable } from "@/lib/data/rules";
import { FACING } from "@/lib/data/bearing";
import { buildPresenterScript, PRESENTER_SCRIPT, PRESENTER_TOWERS, presenterHome, presenterTotalMs } from "@/lib/presenter/script";
import { requestWalk, takeWalkRequest } from "@/lib/presenter/walkRequest";

const idx = buildIndex(JSON.parse(fs.readFileSync(path.join(__dirname, "../../public/data/amaya_units.json"), "utf8")) as RawRegister);

describe("presenter script per tower", () => {
  it("the home of every tower exists in the register and is selectable", () => {
    for (const t of PRESENTER_TOWERS) { const u = idx.unitById.get(presenterHome(t)); expect(u, t).toBeTruthy(); expect(isSelectable(u!)).toBe(true); expect(u!.tower).toBe(t); }
  });
  it("same steps and timing for every tower; the tower letter, home and facing come from the register", () => {
    for (const t of PRESENTER_TOWERS) {
      const u = idx.unitById.get(presenterHome(t))!, s = buildPresenterScript(t, u.corners);
      expect(s.map((x) => x.id)).toEqual(PRESENTER_SCRIPT.map((x) => x.id)); expect(presenterTotalMs(s)).toBe(presenterTotalMs(PRESENTER_SCRIPT));
      expect(s.find((x) => x.id === "home")!.caption).toContain(`${t}-1201`); expect(s.find((x) => x.id === "home")!.caption).toContain(FACING[u.corners[0]!]!);
      for (const k of ["plan", "walk", "balcony", "view"]) expect(s.find((x) => x.id === k)!.patch.unit).toBe(`${t}-1201`);
      expect(s.find((x) => x.id === "floor")!.patch.tower).toBe(t);
    }
  });
  it("leaves the facing out when the corner is unknown, never guesses", () => {
    expect(buildPresenterScript("A", []).find((x) => x.id === "home")!.caption).toBe("A-1201, floor 12.");
  });
  it("the default script is the one built before: tower B, B-1201, 90 seconds", () => {
    expect(PRESENTER_SCRIPT.find((x) => x.id === "home")!.caption).toContain("B-1201"); expect(presenterTotalMs()).toBe(90000);
  });
});

describe("walk request kept for a walk that is not up yet", () => {
  it("is taken once, and expires", () => {
    requestWalk("S6"); expect(takeWalkRequest()).toBe("S6"); expect(takeWalkRequest()).toBeNull();
    requestWalk("S6"); expect(takeWalkRequest(-1)).toBeNull();
    requestWalk("S6"); requestWalk(null); expect(takeWalkRequest()).toBeNull();
  });
});
