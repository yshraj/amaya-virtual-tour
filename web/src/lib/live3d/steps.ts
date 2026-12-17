/*
 * Footstep logic for the live 3D walk. Pure functions, no audio and no DOM, so every rule can be tested.
 *
 * A step is driven by the distance the walker really moved in a frame (the position after collision), not by a key press or a timer:
 *  - pushing into a wall moves nothing, so there is no sound;
 *  - sliding along a wall moves a little, so it is quieter and slower, as it should be;
 *  - a teleport (a room button, a link) is a jump, not a walk: it is ignored and the counter restarts.
 * The stride, the gates and the jitter ranges are starting values to tune by ear (docs/amaya-next-phase-research-2026-12-10/IMPLEMENTATION_ROADMAP.md, S1).
 */

export type Surface = "stone" | "deck" | "rug";

/** Rooms whose floor is the rougher, 3 cm lower stone deck in the model (toilets, balconies). */
export const DECK_ROOMS: ReadonlySet<string> = new Set(["balcony-east", "balcony-south", "toilet", "toilet-2"]);

export interface RugRect { rect: [number, number, number, number] }

/** The floor under the walker. `room` is the (held) room id, `x`, `y` plan metres. Rugs win inside their outline. */
export function surfaceAt(room: string | null, x: number, y: number, rugs: readonly RugRect[]): Surface {
  if (room && DECK_ROOMS.has(room)) return "deck";
  for (const r of rugs) if (x >= r.rect[0] && x <= r.rect[2] && y >= r.rect[1] && y <= r.rect[3]) return "rug";
  return "stone";
}

export interface StepperOpts {
  /** metres of travel per footfall (0.7 m is an assumption for a calm walk; running gets longer strides) */
  stride?: number;
  /** below this speed (m/s) the walker is treated as standing or pressing on a wall: nothing accumulates */
  minSpeed?: number;
  /** a single frame that moves further than this (m) is a jump, not a step */
  maxJump?: number;
}
export interface StepEvent { foot: 0 | 1; /** m/s over the last frame */ speed: number; /** true when this is the first step after standing */ start: boolean }

export interface Stepper {
  /** Feed one frame. Returns the footfall that falls in this frame, or null. At most one per frame (a frame is 16 ms; the fastest cadence is about 3 per second). */
  frame(moved: number, dt: number): StepEvent | null;
  /** Forget the distance walked so far (teleport, hidden tab, sound switched on). */
  reset(): void;
  readonly distance: number;
}

export function createStepper(o: StepperOpts = {}): Stepper {
  const STRIDE = o.stride ?? 0.7, MIN = o.minSpeed ?? 0.15, JUMP = o.maxJump ?? 0.3;
  let acc = 0, foot: 0 | 1 = 0, standing = true, still = 0;
  return {
    frame(moved, dt) {
      if (!(dt > 0)) return null;
      if (moved > JUMP) { acc = 0; standing = true; still = 0; return null; }   // teleport or a very long frame: not a walk
      const speed = moved / dt;
      if (speed < MIN) {                                                       // standing, or leaning on a wall
        still += dt; if (still > 0.25) { standing = true; acc = 0; }
        return null;
      }
      still = 0;
      const start = standing; if (standing) { standing = false; acc = STRIDE * 0.5; }   // the first foot falls half a stride after the first movement: it never lags a whole stride
      acc += moved;
      const stride = STRIDE * (speed > 1.8 ? 1.25 : 1);                         // running: a longer stride, a quicker cadence
      if (acc >= stride) { acc -= stride; foot = foot === 0 ? 1 : 0; return { foot, speed, start }; }
      return null;
    },
    reset() { acc = 0; standing = true; still = 0; },
    get distance() { return acc; },
  };
}

/** Choose a slice index that is not among the last `avoid` ones used. `rnd` is a function returning [0, 1). Pure and deterministic given `rnd`. */
export function pickSlice(count: number, recent: number[], rnd: () => number = Math.random, avoid = 3): number {
  if (count <= 1) return 0;
  const n = Math.min(avoid, count - 1), banned = new Set(recent.slice(-n));
  const pool: number[] = []; for (let i = 0; i < count; i++) if (!banned.has(i)) pool.push(i);
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))]!;
}

/** Small random variation per footfall (suggested ranges, to be tuned by ear): playback rate +-4 percent, gain +-1.5 dB, and a level that follows speed. */
export function stepVariation(speed: number, rnd: () => number = Math.random): { rate: number; gain: number } {
  const rate = 1 + (rnd() - 0.5) * 0.08;
  const db = (rnd() - 0.5) * 3 + (speed > 1.8 ? 2.5 : speed < 0.6 ? -3 : 0);
  return { rate, gain: Math.pow(10, db / 20) };
}
