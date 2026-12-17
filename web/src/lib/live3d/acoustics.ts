/*
 * Room acoustics for the live 3D walk. Pure maths, no Web Audio objects, so it can be tested without a browser.
 *  - RoomTracker: the audio side of "which room am I in". The model's roomAt() returns null in doorways and has no hysteresis, so the tracker holds the
 *    last room and commits a new one only after a short dwell: a walker crossing a threshold does not flip the acoustics back and forth.
 *  - roomClass: a size class per room (small, medium, large) that picks one of three short impulse responses.
 *  - makeImpulse: an algorithmic impulse response (exponentially decaying noise with a darkening tail and a few early reflections). Not a measured room:
 *    the values are starting points to tune by ear and the wet level is kept low (-20 to -14 dB) so it reads as air, not as an echo.
 *  - outdoorness: 0 inside, 1 on the balcony, with a short ramp at the east glazing, which is where the model has its only opening to the outside.
 */

export type RoomClass = "small" | "medium" | "large";

/** RT60 (seconds) and wet level (dB) per class. Starting values, assumption. */
export const CLASS_PARAMS: Record<RoomClass, { rt60: number; wetDb: number; predelayMs: number }> = {
  small: { rt60: 0.3, wetDb: -20, predelayMs: 4 },
  medium: { rt60: 0.4, wetDb: -17, predelayMs: 7 },
  large: { rt60: 0.5, wetDb: -14, predelayMs: 11 },
};

/** Room id (nav.json) to size class. The balconies are open air and get the smallest wet level through their class and the outdoor mix. */
const CLASS_OF: Record<string, RoomClass> = {
  "living-dining": "large", "arrival-court": "large", "bedroom-3": "large", "bedroom-2": "medium", "bedroom-1": "medium", kitchen: "medium",
  vestibule: "medium", passage: "small", powder: "small", duct: "small", toilet: "small", "toilet-2": "small", store: "small", wash: "small",
  "private-lift": "small", "balcony-east": "small", "balcony-south": "small",
};
export function roomClass(room: string | null): RoomClass { return (room && CLASS_OF[room]) || "medium"; }

/** Holds the last known room; a different room is committed only after the walker has been in it for `dwell` seconds. null (a doorway) never clears the room. */
export function createRoomTracker(dwell = 0.25) {
  let cur: string | null = null, cand: string | null = null, t = 0;
  return {
    update(room: string | null, dt: number): string | null {
      if (cur === null) { if (room) cur = room; return cur; }
      if (!room || room === cur) { cand = null; t = 0; return cur; }
      if (room !== cand) { cand = room; t = 0; }
      t += dt; if (t >= dwell) { cur = room; cand = null; t = 0; }
      return cur;
    },
    reset(room: string | null = null) { cur = room; cand = null; t = 0; },
    get room() { return cur; },
  };
}

/** Outdoor mix 0..1 from the plan position and the held room. The east glazing is at plan x about 4.23 to 4.33 (nav.json balcony-east starts at 4.32). */
export function outdoorness(room: string | null, x: number, y: number): number {
  if (room === "balcony-east" || room === "balcony-south") return 1;
  // a hint of the city through the glass as the walker nears it from the living room (not a doorway: the glazing is closed), none elsewhere
  if (room === "living-dining" && y > -0.05 && y < 6.13) { const k = Math.max(0, Math.min(1, (x - 3.2) / 1.0)); return 0.18 * k * k * (3 - 2 * k); }
  return 0;
}

/** A small deterministic generator, so an impulse response is the same on every run and in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Stereo impulse response: `rt60` seconds to -60 dB, a short pre-delay, a handful of early reflections, and a tail that darkens over time (one-pole lowpass
 * whose cutoff falls). Returned as two Float32Arrays (left, right) normalised to unit energy so the wet level is set only by the wet gain.
 */
export function makeImpulse(cls: RoomClass, sampleRate: number, seed = 1): [Float32Array, Float32Array] {
  const p = CLASS_PARAMS[cls], len = Math.max(64, Math.floor(sampleRate * Math.min(1.2, p.rt60 * 1.15))), pre = Math.floor((p.predelayMs / 1000) * sampleRate);
  const out: Float32Array[] = [new Float32Array(len), new Float32Array(len)];
  const decay = Math.log(1000) / (p.rt60 * sampleRate);         // amplitude falls by 60 dB (x 0.001) over rt60
  for (let ch = 0; ch < 2; ch++) {
    const rnd = mulberry32(seed * 7919 + ch * 104729), d = out[ch]!;
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const tt = (i - pre) / sampleRate, a = Math.exp(-decay * (i - pre));
      const cutoff = 0.9 - 0.7 * Math.min(1, tt / p.rt60);        // the tail loses its highs: a one-pole smoothing factor from 0.9 (bright) to 0.2 (dark)
      lp += cutoff * ((rnd() * 2 - 1) - lp);
      d[i] = lp * a;
    }
    // early reflections: a few sparse taps in the first 25 ms
    for (let k = 0; k < 5; k++) { const at = pre + Math.floor((0.003 + (k + rnd()) * 0.0045) * sampleRate); if (at < len) d[at] = d[at]! + (rnd() < 0.5 ? -1 : 1) * (0.55 - k * 0.08); }
  }
  let e = 0; for (const d of out) for (let i = 0; i < d.length; i++) e += d[i]! * d[i]!;
  const g = 1 / Math.sqrt(e / 2 || 1);
  for (const d of out) for (let i = 0; i < d.length; i++) d[i] = d[i]! * g;
  return [out[0]!, out[1]!];
}

export const dbToGain = (db: number) => Math.pow(10, db / 20);
