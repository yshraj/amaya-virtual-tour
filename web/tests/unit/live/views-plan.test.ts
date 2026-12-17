import { describe, expect, it } from "vitest";
import { ViewGraph, BACK_MAX, boundedMove, durationFor, displayKeys, MAX_CARRY, type Move, type ViewsManifest } from "../../../src/live/views/plan";
import { sampleMove } from "../../../src/live/motion/maths";

/** The shipped shape (2026-12-02): a 360-frame ring, four rises of 109 frames that all end on TOP, the hero view at ring 30. */
function manifest(): ViewsManifest {
  const rise = (id: string, fromRing: number) => ({ id, kind: "spoke" as const, fromRing, toView: "TOP", frames: Array.from({ length: 109 }, (_, i) => `${id}/${i}.jpg`), weights: Array(108).fill(1.6) });
  return {
    schema: "amaya.views/1",
    frameSize: [1920, 1080],
    strips: [
      { id: "ring", kind: "ring", frames: Array.from({ length: 360 }, (_, i) => `r/${i}.jpg`), weights: Array(360).fill(1) },
      rise("spokeE", 0),
      rise("spokeNE", 70),
      rise("spokeW", 180),
      rise("spokeS", 290),
    ],
    views: [
      { id: "HERO", label: "Front", strip: "ring", index: 30, still: "hero.webp" },
      { id: "E", label: "Highway", strip: "ring", index: 0, still: "E.webp" },
      { id: "NE", label: "North-east", strip: "ring", index: 70, still: "NE.webp" },
      { id: "W", label: "West", strip: "ring", index: 180, still: "W.webp" },
      { id: "S", label: "South", strip: "ring", index: 290, still: "S.webp" },
      { id: "TOP", label: "Above", strip: "spokeE", index: 108, still: "TOP.webp" },
    ],
  };
}

const g = new ViewGraph(manifest());
const at = (v: string) => { const d = g.views.get(v)!; return { strip: d.strip, x: d.index }; };
const SIDES = ["E", "NE", "W", "S"];

describe("views plan: direct routes", () => {
  it("E -> W is one ring leg of 180 frames, no detour, no stop", () => {
    const m = g.plan(at("E"), "W");
    expect(m.legs).toHaveLength(1);
    expect(m.legs[0]!.idx).toHaveLength(181);
    expect(m.detour).toBe(false);
    expect(m.L).toBe(180);
  });

  it("takes the shorter way round: NE -> S goes backwards through E (140) not forwards (220)", () => {
    const m = g.plan(at("NE"), "S");
    expect(m.L).toBe(140);
    expect(m.legs[0]!.idx[1]).toBe(69);
  });

  it("E -> Above rides the Highway rise only; Above -> E comes straight down it", () => {
    expect(g.plan(at("E"), "TOP").legs.map((l) => l.strip)).toEqual(["spokeE"]);
    expect(g.plan(at("TOP"), "E").legs.map((l) => l.strip)).toEqual(["spokeE"]);
  });

  it("Above -> West, South and North-east each go straight down that side's own rise (D18: the tops are joined)", () => {
    expect(g.plan(at("TOP"), "W").legs.map((l) => l.strip)).toEqual(["spokeW"]);
    expect(g.plan(at("TOP"), "S").legs.map((l) => l.strip)).toEqual(["spokeS"]);
    expect(g.plan(at("TOP"), "NE").legs.map((l) => l.strip)).toEqual(["spokeNE"]);
    for (const s of SIDES) expect(g.plan(at("TOP"), s).detour).toBe(false);
  });

  it("the route from Above to West is the West rise: about 174 units, not the East rise and the ring (about 354)", () => {
    const m = g.plan(at("TOP"), "W");
    expect(m.L).toBeCloseTo(108 * 1.6, 6);
  });

  it("each side goes up its own rise, no detour", () => {
    for (const s of SIDES) {
      const up = g.plan(at(s), "TOP");
      expect(up.detour, s).toBe(false);
      expect(up.legs.map((l) => l.strip), s).toEqual([`spoke${s}`]);
      expect(up.legs[0]!.idx).toHaveLength(109);
    }
  });

  it("a view that is not at a rise foot rides the ring to the nearest rise and is flagged as a detour", () => {
    const m = g.plan(at("HERO"), "TOP");
    expect(m.legs.map((l) => l.strip)).toEqual(["ring", "spokeE"]); // ring 30 -> 0 (30 units) beats ring 30 -> 70 (40 units)
    expect(m.detour).toBe(true);
  });

  it("Front (ring 30) -> South goes the short way round the ring, through East (100 units, not 260)", () => {
    const m = g.plan(at("HERO"), "S");
    expect(m.L).toBe(100);
    expect(m.legs[0]!.idx[1]).toBe(29);
  });

  it("the hero view and the four sides are all reachable from each other", () => {
    const all = ["HERO", "E", "NE", "W", "S", "TOP"];
    for (const a of all) for (const b of all) if (a !== b) expect(() => g.plan(at(a), b), `${a}->${b}`).not.toThrow();
  });

  it("every consecutive frame along a path is adjacent (never a jump)", () => {
    const all = ["HERO", "E", "NE", "W", "S", "TOP"];
    for (const a of all) for (const b of all) {
      if (a === b) continue;
      const m = g.plan(at(a), b);
      for (const l of m.legs) for (let k = 1; k < l.idx.length; k++) {
        const d = Math.abs(l.idx[k]! - l.idx[k - 1]!);
        expect(d === 1 || d === 359, `${a}->${b}`).toBe(true);
      }
    }
  });

  it("a rise's foot is the ring frame it is declared at (the joins used by the planner)", () => {
    expect(g.viewAt({ strip: "spokeW", x: 0 })?.id).toBe("W");
    expect(g.viewAt({ strip: "spokeNE", x: 0 })?.id).toBe("NE");
    expect(g.viewAt({ strip: "spokeE", x: 108 })?.id).toBe("TOP");
    expect(g.viewAt({ strip: "spokeS", x: 108 })?.id).toBe("TOP");
  });

  it("the prefetch plan lists every frame once, coarse frames first", () => {
    const p = g.prefetchPlan("ring");
    expect(new Set([...p.coarse, ...p.rest]).size).toBe(p.coarse.length + p.rest.length);
    expect(p.coarse.length).toBe(45 + 4 * 28); // ring every 8th (45) and every 4th of each rise (28 each)
    expect(p.coarse[0]).toBe("r/0.jpg");
  });
});

describe("views plan: timing and continuity", () => {
  it("duration grows with distance but stays cinematic", () => {
    expect(durationFor(70)).toBeGreaterThan(1.8);
    expect(durationFor(180)).toBeLessThan(3.0);
    expect(durationFor(180)).toBeGreaterThan(durationFor(70));
  });

  it("position is monotone from start to end and lands exactly on the view", () => {
    const m = g.plan(at("E"), "W");
    let prev = -1;
    for (let t = 0; t <= m.T + 0.05; t += 1 / 60) {
      const s = g.sample(m, t);
      expect(s.u).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = s.u;
    }
    const end = g.sample(m, m.T + 1);
    expect(end.done).toBe(true);
    expect(end.a === "ring:180" || end.b === "ring:180").toBe(true);
  });

  it("a retarget mid-move starts where the camera is (no jump) and carries the velocity", () => {
    const m = g.plan(at("E"), "W");
    const s = g.sample(m, m.T * 0.4);
    const loc = g.locate(m, s.u);
    const m2 = g.plan({ strip: loc.strip, x: loc.x }, "NE", Math.abs(s.vel));
    const s2 = g.sample(m2, 0);
    const l2 = g.locate(m2, s2.u);
    expect(Math.abs(l2.x - loc.x)).toBeLessThan(0.01);
  });

  it("the schedule lists every frame the move displays, in first-need order", () => {
    const m = g.plan(at("E"), "NE");
    const sch = g.schedule(m, 60);
    const ts = sch.map((x) => x.t);
    for (let k = 1; k < ts.length; k++) expect(ts[k]!).toBeGreaterThanOrEqual(ts[k - 1]!);
    expect(sch[0]!.key).toBe("ring:0");
    expect(sch.some((x) => x.key === "ring:70")).toBe(true);
  });

  it("frames further apart than the blend limit are never blended", () => {
    expect(displayKeys({ u: 0, vel: 0, done: false, a: "r:1", b: "r:2", w: 0.5, framesPerSec: 1, span: 3 }, 60)).toEqual(["r:2"]);
  });

  it("the schedule lists EVERY frame the move passes, however the live clock lands (no skipped frames at peak speed)", () => {
    const m = g.plan(at("E"), "W");
    const keys = new Set(g.schedule(m, 60).map((x) => x.key));
    for (let i = 0; i <= 180; i++) expect(keys.has(`ring:${i}`), `ring:${i}`).toBe(true);
    for (let t = 0; t <= m.T; t += 0.0073) {
      const s = g.sample(m, t);
      for (const k of displayKeys(s, 1 / 0.0173)) expect(keys.has(k), `t=${t.toFixed(3)} ${k}`).toBe(true);
    }
  });

  it("fast phases show one frame, slow phases blend two neighbours", () => {
    expect(displayKeys({ u: 0, vel: 0, done: false, a: "r:1", b: "r:2", w: 0.5, framesPerSec: 120, span: 1 }, 60)).toEqual(["r:2"]);
    expect(displayKeys({ u: 0, vel: 0, done: false, a: "r:1", b: "r:2", w: 0.5, framesPerSec: 10, span: 1 }, 60)).toEqual(["r:1", "r:2"]);
  });
});

/** Seconds during which the camera is within half a frame of the end (the picture holds on the target frame). */
function holdShare(m: Move, path: (t: number) => number): number {
  const n = 2000;
  let held = 0;
  for (let k = 0; k <= n; k++) if (path(m.T * (k / n)) >= m.L - 0.5) held++;
  return held / (n + 1);
}

/** The share of the move (0 to 1) at which the camera first gets within half a frame of the end. */
function reachShare(m: Move, path: (t: number) => number): number {
  const n = 2000;
  for (let k = 0; k <= n; k++) if (path(m.T * (k / n)) >= m.L - 0.5) return k / n;
  return 1;
}

describe("views plan: retarget never overshoots or freezes (D1)", () => {
  // the case from the audit: E -> W, then a click on North-east part way through
  for (const frac of [0.2, 0.3, 0.35, 0.5, 0.65, 0.8]) {
    it(`E -> W retargeted to North-east at ${Math.round(frac * 100)}%: no overshoot, and the hold on the target is short`, () => {
      const m = g.plan(at("E"), "W");
      const s = g.sample(m, m.T * frac);
      const loc = g.locate(m, s.u);
      const m2 = g.plan({ strip: loc.strip, x: loc.x }, "NE", Math.abs(s.vel));
      const max = Math.max(...Array.from({ length: 401 }, (_, k) => sampleMove(m2.u0, m2.v0, m2.L, m2.T, (k / 400) * m2.T).pos));
      expect(max).toBeLessThanOrEqual(m2.L + 1e-3); // a thousandth of a frame
      expect(Math.abs(m2.v0) * m2.T).toBeLessThanOrEqual(MAX_CARRY * m2.L + 1e-6);
      // the picture reaches the target early enough and then holds it no longer than the ease-out of a plain move (7 to 9%), with
      // room for a brake: the audit's freeze reached the target at 14% of the move and held it for 69% to 83%
      const share = holdShare(m2, (t) => sampleMove(m2.u0, m2.v0, m2.L, m2.T, t).pos);
      expect(share).toBeLessThan(0.35);
      expect(reachShare(m2, (t) => sampleMove(m2.u0, m2.v0, m2.L, m2.T, t).pos)).toBeGreaterThan(0.6);
    });
  }

  it("a braking retarget on the ring may run back a while (the ring has frames behind) and never beyond BACK_MAX", () => {
    const m = g.plan(at("E"), "W");
    const s = g.sample(m, m.T * 0.5);
    const loc = g.locate(m, s.u);
    const m2 = g.plan({ strip: loc.strip, x: loc.x }, "E", Math.abs(s.vel));
    const back = Math.min(...Array.from({ length: 401 }, (_, k) => sampleMove(m2.u0, m2.v0, m2.L, m2.T, (k / 400) * m2.T).pos));
    expect(back).toBeGreaterThanOrEqual(-BACK_MAX - 1e-6);
    expect(Math.abs(m2.v0) * m2.T).toBeLessThanOrEqual(MAX_CARRY * m2.L + 1e-6);
  });

  it("a brake on a rise never runs back past the rise's foot (the frames that exist behind the start)", () => {
    // on the Highway rise, 5 frames above the foot, the camera is coming DOWN and the click goes UP to the top
    const m2 = g.plan({ strip: "spokeE", x: 5 }, "TOP", -100);
    const back = Math.min(...Array.from({ length: 401 }, (_, k) => sampleMove(m2.u0, m2.v0, m2.L, m2.T, (k / 400) * m2.T).pos));
    expect(back).toBeGreaterThanOrEqual(-5 - 1e-6);
  });
});

describe("boundedMove", () => {
  it("leaves a move with no carried speed as it was", () => {
    expect(boundedMove(100, 0, 2, 3)).toEqual({ T: 2, v0: 0 });
  });

  it("shortens the duration when the carried speed would overshoot, within the bound", () => {
    const b = boundedMove(30, 200, 1.5, 3);
    expect(Math.abs(b.v0) * b.T).toBeLessThanOrEqual(MAX_CARRY * 30 + 1e-6);
    expect(b.T).toBeLessThan(1.5);
  });

  it("caps the speed when even the shortest move cannot hold it, and always keeps the path inside [-back, L]", () => {
    for (let k = 0; k < 200; k++) {
      const L = 5 + ((k * 37) % 180);
      const v0 = ((k * 13) % 400) - 200;
      const T0 = durationFor(L);
      const back = k % 3 === 0 ? 0 : 3; // a rise's foot (0 or a few frames) or the ring (BACK_MAX)
      const b = boundedMove(L, v0, T0, back);
      expect(Math.abs(b.v0) * b.T, `L=${L} v0=${v0}`).toBeLessThanOrEqual(MAX_CARRY * L + 1e-6);
      for (let i = 0; i <= 100; i++) {
        const p = sampleMove(0, b.v0, L, b.T, (i / 100) * b.T).pos;
        expect(p, `L=${L} v0=${v0} s=${i}`).toBeLessThanOrEqual(L + 1e-6);
        expect(p, `L=${L} v0=${v0} s=${i}`).toBeGreaterThanOrEqual(-back - 1e-6);
      }
    }
  });
});
