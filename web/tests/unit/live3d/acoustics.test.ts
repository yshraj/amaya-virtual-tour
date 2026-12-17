import { describe, expect, it } from "vitest";
import { CLASS_PARAMS, createRoomTracker, makeImpulse, outdoorness, roomClass } from "@/lib/live3d/acoustics";

describe("room tracker (audio-side hysteresis)", () => {
  it("holds the room through a doorway (null) and commits a new room only after the dwell", () => {
    const t = createRoomTracker(0.25);
    expect(t.update("vestibule", 0.016)).toBe("vestibule");
    expect(t.update(null, 0.016)).toBe("vestibule");                    // doorway: no room, no change
    expect(t.update("bedroom-2", 0.1)).toBe("vestibule");               // not yet
    expect(t.update("bedroom-2", 0.2)).toBe("bedroom-2");               // dwell reached
  });
  it("a flicker back and forth never commits", () => {
    const t = createRoomTracker(0.25); t.update("kitchen", 0.016);
    for (let i = 0; i < 40; i++) { t.update(i % 2 ? "living-dining" : "kitchen", 0.05); }
    expect(t.room).toBe("kitchen");
  });
  it("reset clears the room", () => { const t = createRoomTracker(); t.update("kitchen", 1); t.reset(); expect(t.room).toBeNull(); });
});

describe("room classes and outdoor mix", () => {
  it("sizes follow the plan", () => { expect(roomClass("living-dining")).toBe("large"); expect(roomClass("toilet-2")).toBe("small"); expect(roomClass("bedroom-1")).toBe("medium"); expect(roomClass(null)).toBe("medium"); });
  it("0 inside, a hint near the east glazing, 1 on the balcony", () => {
    expect(outdoorness("kitchen", 2, 8)).toBe(0);
    expect(outdoorness("living-dining", 1, 3)).toBe(0);
    const near = outdoorness("living-dining", 4.2, 3); expect(near).toBeGreaterThan(0); expect(near).toBeLessThan(0.2);
    expect(outdoorness("balcony-east", 5, 3)).toBe(1); expect(outdoorness("balcony-south", 2, -1)).toBe(1);
  });
});

describe("impulse responses", () => {
  const sr = 48000;
  it("are deterministic, finite and normalised to unit energy", () => {
    const [a, b] = makeImpulse("medium", sr, 2), [a2] = makeImpulse("medium", sr, 2);
    expect(Array.from(a.slice(0, 50))).toEqual(Array.from(a2.slice(0, 50)));
    let e = 0; for (let i = 0; i < a.length; i++) { expect(Number.isFinite(a[i]!)).toBe(true); e += a[i]! * a[i]! + b[i]! * b[i]!; }
    expect(e / 2).toBeCloseTo(1, 1);
  });
  it("larger rooms ring longer and the tail is quieter than the start", () => {
    const len = (c: "small" | "medium" | "large") => makeImpulse(c, sr)[0].length;
    expect(len("small")).toBeLessThan(len("medium")); expect(len("medium")).toBeLessThan(len("large"));
    const [l] = makeImpulse("large", sr), q = Math.floor(l.length / 4); let head = 0, tail = 0;
    for (let i = 0; i < q; i++) { head += l[i]! ** 2; tail += l[l.length - 1 - i]! ** 2; }
    expect(tail).toBeLessThan(head * 0.05);
  });
  it("wet levels stay low (-20 to -14 dB) and the lengths stay short (RT60 0.3 to 0.5 s)", () => {
    for (const c of ["small", "medium", "large"] as const) { expect(CLASS_PARAMS[c].wetDb).toBeLessThanOrEqual(-14); expect(CLASS_PARAMS[c].wetDb).toBeGreaterThanOrEqual(-20); expect(CLASS_PARAMS[c].rt60).toBeLessThanOrEqual(0.5); }
  });
});
