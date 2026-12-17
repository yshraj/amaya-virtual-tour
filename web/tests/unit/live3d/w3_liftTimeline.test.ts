import { describe, expect, it } from "vitest";
import { LIFT_T, advanceLift, floorOfHome, liftCamera, newLift, pressLift, setLiftReady, shouldPlayLift, skipLift, snapLift, waitLine, type LiftState } from "../../../src/lib/live3d/liftTimeline";
import { CAB_POSE } from "../../../src/lib/live3d/liftCab";

const run = (s: LiftState, secs: number, step = 1 / 60) => { for (let t = 0; t < secs - 1e-9; t += step) s = advanceLift(s, step); return s; };
const base = (o: Partial<{ floor: number | null; reduced: boolean; ready: boolean }> = {}) => newLift({ floor: 22, reduced: false, ready: true, ...o });

describe("W3 lift timeline", () => {
  it("plays intro, cab (auto call), called, ride, arrive, open, walk, done in order with the documented durations", () => {
    let s = base(); const seen: string[] = [s.stage];
    for (let t = 0; t < 20 && s.stage !== "done"; t += 1 / 60) { const n = advanceLift(s, 1 / 60); if (n.stage !== s.stage) seen.push(n.stage); s = n; }
    expect(seen).toEqual(["intro", "cab", "called", "ride", "arrive", "open", "walk", "done"]);
    const total = LIFT_T.intro + LIFT_T.cabAuto + LIFT_T.called + LIFT_T.ride + LIFT_T.arrive + LIFT_T.open + LIFT_T.walk;
    expect(total).toBeGreaterThan(14); expect(total).toBeLessThan(15.5);
  });
  it("a press in the cab starts the ride sooner than the automatic call", () => {
    let s = run(base(), LIFT_T.intro + 0.1); expect(s.stage).toBe("cab"); expect(snapLift(s).canPress).toBe(true);
    s = pressLift(s); expect(snapLift(s).lit).toBe(true);
    s = run(s, LIFT_T.cabMin + 0.05); expect(s.stage).toBe("called");
    expect(pressLift(s)).toBe(s);                                  // not pressable twice
  });
  it("the display counts from the first floor to the home's floor with ease in and out, and holds the number on arrival", () => {
    let s = run(base(), LIFT_T.intro + LIFT_T.cabAuto + LIFT_T.called + 0.01); expect(s.stage).toBe("ride");
    expect(snapLift(s).display).toBe("1"); expect(snapLift(s).arrow).toBe(1);
    const at = (p: number) => { const x = advanceLift({ ...s, t: 0 }, LIFT_T.ride * p); return snapLift(x).floorValue; };
    expect(at(0.1)).toBeLessThan(1 + 21 * 0.1);                    // slower than linear at the start
    expect(at(0.5)).toBeCloseTo(11.5, 1);
    expect(at(0.9)).toBeGreaterThan(1 + 21 * 0.9);                 // and at the end
    s = run(s, LIFT_T.ride + 0.05); expect(s.stage).toBe("arrive"); expect(snapLift(s).display).toBe("22"); expect(snapLift(s).arrow).toBe(0);
    let last = 0; for (let p = 0; p <= 1; p += 0.05) { const v = at(p); expect(v).toBeGreaterThanOrEqual(last); last = v; }
  });
  it("never opens the doors before the scene is ready; the honest wait line shows until it is", () => {
    let s = base({ ready: false }); s = run(s, LIFT_T.intro + LIFT_T.cabAuto + LIFT_T.called + LIFT_T.ride + LIFT_T.arrive + 3);
    expect(s.stage).toBe("waiting"); expect(snapLift(s).door).toBe(0); expect(snapLift(s).caption).toBe("waiting");
    s = advanceLift(setLiftReady(s, true), 0.016); expect(s.stage).toBe("open");
  });
  it("opens the doors with an ease and ends the walk-out exactly on the start pose", () => {
    let s = run(base(), LIFT_T.intro + LIFT_T.cabAuto + LIFT_T.called + LIFT_T.ride + LIFT_T.arrive + 0.01); expect(s.stage).toBe("open");
    const d1 = snapLift(advanceLift(s, 0.2)).door, d2 = snapLift(advanceLift(s, LIFT_T.open / 2)).door, d3 = snapLift(advanceLift(s, LIFT_T.open - 0.05)).door;
    expect(d1).toBeLessThan(0.1); expect(d2).toBeCloseTo(0.5, 1); expect(d3).toBeGreaterThan(0.97);
    const start = { x: -4.3, y: 9.5, yaw: -2.95, pitch: 0, fov: 68 };
    s = run(s, LIFT_T.open); expect(s.stage).toBe("walk");
    const c0 = liftCamera(snapLift(s), CAB_POSE, start); expect(c0.x).toBeCloseTo(CAB_POSE.x, 3); expect(c0.y).toBeCloseTo(CAB_POSE.y, 3);
    s = run(s, LIFT_T.walk); expect(s.stage).toBe("done");
    const end = liftCamera(snapLift(s), CAB_POSE, start); expect(end).toEqual(start);
    // walking pace: the camera covers the distance at most about 1.6 m/s even at the peak of the ease
    const dist = Math.hypot(start.x - CAB_POSE.x, start.y - CAB_POSE.y); expect(dist / LIFT_T.walk * 1.5).toBeLessThan(1.7);
  });
  it("the walk-out turns the short way round to the start heading", () => {
    const start = { x: -4.3, y: 9.5, yaw: -2.95, pitch: 0, fov: 68 }, mid = liftCamera({ walk: 0.5, turn: 0.5 }, CAB_POSE, start);
    expect(mid.yaw).toBeGreaterThan(Math.PI); expect(mid.yaw).toBeLessThan(Math.PI + 0.3);   // pi -> pi + 0.19 (= -2.95 + 2pi), not the long way through zero
  });
  it("skip before the doors dissolves (waiting for ready), jumps to the start pose under the veil, then hands off", () => {
    let s = skipLift(run(base({ ready: false }), 2)); expect(s.stage).toBe("dissolve");
    s = run(s, 5); expect(s.stage).toBe("dissolve"); expect(snapLift(s).veil).toBe(0); expect(snapLift(s).caption).toBe("waiting");   // not ready: nothing happens
    s = setLiftReady(s, true); s = run(s, LIFT_T.veilUp + 0.05);
    expect(s.jumped).toBe(true); expect(snapLift(s).walk).toBe(1); s = run(s, LIFT_T.veilDown + 0.1); expect(s.stage).toBe("done");
    const mid = advanceLift(setLiftReady(skipLift(base()), true), LIFT_T.veilUp - 0.01); expect(snapLift(mid).veil).toBeGreaterThan(0.9); expect(snapLift(mid).walk).toBe(0);   // the veil is up before the jump
  });
  it("skip during the doors or the walk finishes at once, and Skip is not offered then", () => {
    const s = run(base(), LIFT_T.intro + LIFT_T.cabAuto + LIFT_T.called + LIFT_T.ride + LIFT_T.arrive + 0.5);
    expect(s.stage).toBe("open"); expect(snapLift(s).canSkip).toBe(false); expect(skipLift(s).stage).toBe("done");
  });
  it("reduced motion: skipped from the first frame, no zoom and no vibration", () => {
    const s = base({ reduced: true }); expect(s.stage).toBe("dissolve"); expect(snapLift(s).intro).toBe(1); expect(snapLift(s).vib).toBe(0);
    const r = run(s, 2); expect(r.stage).toBe("done");
    const ride = run(base(), LIFT_T.intro + LIFT_T.cabAuto + LIFT_T.called + 3); expect(snapLift(ride).vib).toBeGreaterThan(0); expect(snapLift(ride).vib).toBeLessThan(0.002);
  });
  it("an unknown floor shows no number and does not invent one", () => {
    const s = run(base({ floor: null }), LIFT_T.intro + LIFT_T.cabAuto + LIFT_T.called + 3); expect(snapLift(s).display).toBe("");
  });
  it("a long frame crosses several stages without skipping the gate", () => {
    let s = base({ ready: false }); s = advanceLift(s, 30); expect(s.stage).toBe("waiting");
  });
});

describe("W3 lift entry decision", () => {
  const e = { search: "?view=tour", room: null as string | null, requested: true, playedThisSession: false };
  it("plays only for the buyer's own Step inside press, with no room, once per session", () => {
    expect(shouldPlayLift(e)).toBe(true);
    expect(shouldPlayLift({ ...e, requested: false })).toBe(false);          // a deep link or a refresh
    expect(shouldPlayLift({ ...e, room: "s0" })).toBe(false);               // room=s0 and every other room deep link
    expect(shouldPlayLift({ ...e, playedThisSession: true })).toBe(false);
  });
  it("lift=0 never, lift=1 always", () => {
    expect(shouldPlayLift({ ...e, search: "?view=tour&lift=0" })).toBe(false);
    expect(shouldPlayLift({ ...e, requested: false, room: "s3", playedThisSession: true, search: "?lift=1" })).toBe(true);
  });
  it("reads the floor from the home's sub line", () => {
    expect(floorOfHome("3 BHK · Floor 22")).toBe(22); expect(floorOfHome("Duplex · Floors 16–17")).toBeNull(); expect(floorOfHome(undefined)).toBeNull();
  });
  it("names the real loading stage while waiting", () => {
    expect(waitLine("lighting", 0)).toBe("Finishing the lighting…"); expect(waitLine("furniture", 0)).toMatch(/furniture/); expect(waitLine("lighting", 1)).toMatch(/2 of 3/);
  });
});

import { CAB, CAB_DISPLAY } from "../../../src/lib/live3d/liftCab";
import { layoutPanel } from "../../../src/lib/live3d/liftPanel";

/** Screen position (px from the top) of a point in the cab for the cab camera, pinhole maths: vertical fov, pitch up, aspect. Also the horizontal angle off the view axis. */
function project(w: number, h: number, px: number, py: number, pz: number) {
  const cam = CAB_POSE, ex = cam.x, ez = -cam.y, dx = px - ex, dz = pz - ez;                       // camera looks along +z (yaw pi); right = -x
  const fwd = dz, side = -dx, up = py - 1.5, cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const zc = fwd * cp + up * sp, yc = up * cp - fwd * sp, tv = Math.tan((cam.fov * Math.PI) / 360), th = tv * (w / h);
  return { x: (0.5 + (side / zc) / (2 * th)) * w, y: (0.5 - (yc / zc) / (2 * tv)) * h, ok: zc > 0 };
}

describe("W3 cab camera framing", () => {
  const sizes: [number, number][] = [[1440, 900], [1366, 768]];
  it("the floor display is below the site header (140 px) at 1440x900 and 1366x768", () => {
    for (const [w, h] of sizes) {
      const top = project(w, h, CAB.cx, CAB_DISPLAY.y + CAB_DISPLAY.h / 2, -CAB.front), mid = project(w, h, CAB.cx, CAB_DISPLAY.y, -CAB.front);
      expect(mid.y, `${w}x${h} centre`).toBeGreaterThan(140); expect(top.y, `${w}x${h} top edge`).toBeGreaterThan(125);
      expect(mid.y).toBeLessThan(h * 0.4);
    }
  });
  it("the whole floor panel and its plate are inside the frame", () => {
    const XL = CAB.cx - CAB.w / 2 + 0.012, zc = -(CAB.front + CAB.panel.fromFront);
    for (const [w, h] of sizes) for (const dz of [-CAB.panel.w / 2, CAB.panel.w / 2]) for (const dy of [-CAB.panel.h / 2, CAB.panel.h / 2]) {
      const p = project(w, h, XL, CAB.panel.cy + dy, zc + dz);
      expect(p.ok).toBe(true); expect(p.x).toBeGreaterThan(8); expect(p.x).toBeLessThan(w - 8); expect(p.y).toBeGreaterThan(140); expect(p.y).toBeLessThan(h - 8);
    }
  });
  it("the ceiling edge is in frame (a depth cue) and the panel draws the register's floors only", () => {
    const p = project(1440, 900, CAB.cx, CAB.h, -CAB.front); expect(p.y).toBeGreaterThan(0);
    expect(layoutPanel([20, 21, 22], 22).buttons.filter((b) => b.kind === "floor").map((b) => b.n)).toEqual([22, 21, 20]);
  });
});
