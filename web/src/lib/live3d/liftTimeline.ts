/*
 * W3: the private-lift journey as a pure state machine (no three.js, no DOM, no clock of its own: the viewer feeds it dt). The approved mock-up
 * (docs/amaya-audit-2026-12-10/B_walkthrough/lift_mockup) had 8 beats over 16 s; here the ride is compressed to 7 s.
 *
 *   intro    0.9 s   the cab emerges inside the building push (zoom-through, doors closed)
 *   cab      <=2.0 s the buyer can press the one live floor button; if they do not, it is pressed for them
 *   called   0.5 s   the button is lit, the doors are already closed
 *   ride     7.0 s   the display counts 1 -> the home's floor with ease in/out; a very faint vibration (none under reduced motion)
 *   arrive   0.6 s   the arrow goes out, the number holds (no chime: no approved sound)
 *   waiting  (open)  held here until the viewer is READY (final light map in): the doors never open onto an unfinished scene
 *   open     1.7 s   the two leaves slide apart, the court light spills in
 *   walk     2.2 s   the camera walks out and turns to face the entrance door, ending exactly on the viewer's start pose
 *   done             hand-off to the live walk
 *
 * Skip (Enter / Esc / the button) before the doors: `dissolve` (waits for ready, then a short veil up, the camera jumps to the start pose, the veil down).
 * Skip during the doors or the walk-out finishes at once. Reduced motion: skipped from the first frame (no zoom, no vibration, no walk-out).
 */
export type LiftStage = "intro" | "cab" | "called" | "ride" | "arrive" | "waiting" | "open" | "walk" | "dissolve" | "done";

export const LIFT_T = { intro: 0.9, cabAuto: 2.0, cabMin: 0.4, called: 0.5, ride: 7.0, arrive: 0.6, open: 1.7, walk: 2.2, veilUp: 0.28, veilDown: 0.45 } as const;

export interface LiftState {
  stage: LiftStage;
  /** seconds spent in this stage */
  t: number;
  pressed: boolean;
  ready: boolean;
  /** the camera has been moved to the start pose by a skip (dissolve) */
  jumped: boolean;
  reduced: boolean;
  /** the home's own floor (null: unknown, so the display shows only the arrow) */
  floor: number | null;
  /** the lowest floor the display starts from (the register's first level) */
  from: number;
}

export function newLift(o: { floor: number | null; reduced: boolean; from?: number; ready?: boolean }): LiftState {
  const s: LiftState = { stage: "intro", t: 0, pressed: false, ready: !!o.ready, jumped: false, reduced: o.reduced, floor: o.floor, from: o.from ?? 1 };
  return o.reduced ? skipLift(s) : s;
}

const go = (s: LiftState, stage: LiftStage): LiftState => ({ ...s, stage, t: 0 });

/** The buyer pressed the floor button (ignored once it is pressed or the ride has started). */
export function pressLift(s: LiftState): LiftState {
  return !s.pressed && (s.stage === "intro" || s.stage === "cab") ? { ...s, pressed: true } : s;
}

/** Enter, Esc or the button. */
export function skipLift(s: LiftState): LiftState {
  switch (s.stage) {
    case "intro": case "cab": case "called": case "ride": case "arrive": case "waiting": return go({ ...s, pressed: true }, "dissolve");
    case "open": case "walk": return go(s, "done");
    default: return s;
  }
}

export function setLiftReady(s: LiftState, ready: boolean): LiftState { return s.ready === ready ? s : { ...s, ready }; }

/** Advance by dt seconds (a long frame may cross more than one stage boundary). */
export function advanceLift(s0: LiftState, dt: number): LiftState {
  let s: LiftState = { ...s0, t: s0.t + Math.max(0, dt) };
  for (let guard = 0; guard < 8; guard++) {
    const T = LIFT_T;
    let next: LiftStage | null = null, carry = 0;
    switch (s.stage) {
      case "intro": if (s.t >= T.intro) { next = "cab"; carry = s.t - T.intro; } break;
      case "cab": if ((s.pressed && s.t >= T.cabMin) || s.t >= T.cabAuto) { next = "called"; carry = s.t >= T.cabAuto ? s.t - T.cabAuto : 0; } break;
      case "called": if (s.t >= T.called) { next = "ride"; carry = s.t - T.called; } break;
      case "ride": if (s.t >= T.ride) { next = "arrive"; carry = s.t - T.ride; } break;
      case "arrive": if (s.t >= T.arrive) { next = s.ready ? "open" : "waiting"; carry = s.t - T.arrive; } break;
      case "waiting": if (s.ready) { next = "open"; carry = 0; } break;
      case "open": if (s.t >= T.open) { next = "walk"; carry = s.t - T.open; } break;
      case "walk": if (s.t >= T.walk) { next = "done"; carry = 0; } break;
      case "dissolve": {
        if (!s.ready) { s = { ...s, t: 0 }; break; }                                       // waiting for the scene: the veil does not start
        if (!s.jumped && s.t >= T.veilUp) { s = { ...s, jumped: true, t: s.t - T.veilUp }; continue; }
        if (s.jumped && s.t >= T.veilDown) { next = "done"; carry = 0; }
        break;
      }
      case "done": break;
    }
    if (!next) break;
    s = { ...s, stage: next, t: carry, pressed: s.pressed || next === "called" };
  }
  return s;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const smooth = (p: number) => { const x = clamp01(p); return x * x * (3 - 2 * x); };
export const easeInOutCubic = (p: number) => { const x = clamp01(p); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const shortest = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export interface LiftSnap {
  stage: LiftStage;
  /** the zoom-in: 0 (start) .. 1 (settled); 1 under reduced motion */
  intro: number;
  /** the floor display text ("" when the home's floor is not known) and the arrow: 1 up (moving), 0 none */
  display: string; arrow: 0 | 1;
  /** the display value as a float (for tests): from .. floor */
  floorValue: number;
  /** the live button is lit */
  lit: boolean;
  /** the buyer can press the button now */
  canPress: boolean;
  /** Skip is offered (hidden once the doors are opening) */
  canSkip: boolean;
  /** the lift doors: 0 closed .. 1 open */
  door: number;
  /** the camera is at the start pose (a skip jumped it) or walking out: 0 in the cab .. 1 at the start pose */
  walk: number; turn: number;
  /** camera shake amplitude, metres (0 when reduced) */
  vib: number;
  /** a dark veil over the view for a skip: 0 .. 1 */
  veil: number;
  /** the caption (the floor in the cab, the honest wait) or null */
  caption: "arrival" | "waiting" | "hint" | null;
}

export function snapLift(s: LiftState): LiftSnap {
  const T = LIFT_T, f = s.floor;
  const upTo = f ?? s.from, span = Math.max(0, upTo - s.from);
  let floorValue = s.from, arrow: 0 | 1 = 0;
  const arrived = ["arrive", "waiting", "open", "walk", "done"].includes(s.stage) || (s.stage === "dissolve");
  if (s.stage === "ride") { floorValue = s.from + span * easeInOutCubic(s.t / T.ride); arrow = 1; }
  else if (arrived) floorValue = upTo;
  const display = f === null ? "" : String(Math.min(upTo, Math.max(s.from, Math.round(floorValue))));
  const skipDone = s.stage === "dissolve" && s.jumped;
  const door = s.stage === "open" ? easeInOutCubic(s.t / T.open) : s.stage === "walk" || s.stage === "done" || skipDone ? 1 : 0;
  const k = s.stage === "walk" ? easeInOutCubic(s.t / T.walk) : s.stage === "done" || skipDone ? 1 : 0;
  const turn = s.stage === "walk" ? smooth((s.t / T.walk - 0.1) / 0.9) : k;
  const ride = s.stage === "ride" ? Math.sin(Math.PI * clamp01(s.t / T.ride)) : 0;
  const veil = s.stage === "dissolve" ? (s.jumped ? 1 - clamp01(s.t / T.veilDown) : s.ready ? clamp01(s.t / T.veilUp) : 0) : 0;
  const intro = s.reduced ? 1 : s.stage === "intro" ? clamp01(s.t / T.intro) : 1;
  return {
    stage: s.stage, intro, display, arrow, floorValue,
    lit: s.pressed,
    canPress: !s.pressed && (s.stage === "intro" || s.stage === "cab"),
    canSkip: s.stage !== "open" && s.stage !== "walk" && s.stage !== "done",
    door, walk: k, turn,
    vib: s.reduced ? 0 : 0.0011 * ride,
    veil,
    caption: s.stage === "waiting" || (s.stage === "dissolve" && !s.ready) ? "waiting" : s.stage === "intro" || s.stage === "cab" || s.stage === "called" ? "arrival" : s.stage === "walk" && s.t > T.walk * 0.55 ? "hint" : null,
  };
}

export interface CabPose { x: number; y: number; yaw: number; /** radians, up positive (viewer convention: P.pitch) */ pitch?: number; /** vertical field of view, degrees */ fov?: number }
/** The camera's plan position and raw yaw (radians, viewer convention: forward = (-sin yaw, cos yaw)). `cab` is where the buyer stands in the lift, `start` the live walk's start pose. */
export function liftCamera(snap: Pick<LiftSnap, "walk" | "turn">, cab: CabPose, start: CabPose): Required<CabPose> {
  const c = { pitch: 0, fov: 68, ...cab }, s = { pitch: 0, fov: 68, ...start };
  if (snap.walk <= 0) return { ...c };
  if (snap.walk >= 1 && snap.turn >= 1) return { ...s };
  const dyaw = shortest(c.yaw, s.yaw), k = snap.turn;
  return { x: c.x + (s.x - c.x) * snap.walk, y: c.y + (s.y - c.y) * snap.walk, yaw: c.yaw + dyaw * k, pitch: c.pitch + (s.pitch - c.pitch) * k, fov: c.fov + (s.fov - c.fov) * k };
}

// ------------------------------------------------------------------------------------------------------------------------------ entry decision
/** The floor number written in the home's sub line ("3 BHK · Floor 12"); null when it is not a single floor. */
export function floorOfHome(sub: string | undefined | null): number | null {
  const m = /\bFloor (\d{1,3})\b/.exec(sub ?? ""); if (!m) return null;
  const n = parseInt(m[1]!, 10); return n >= 1 ? n : null;
}

export interface LiftEntry { search: string; room: string | null; requested: boolean; playedThisSession: boolean }
/**
 * Does this mount play the lift? `lift=0` never, `lift=1` always (testing). Otherwise only the buyer's own "Step inside" press (requested), with no room named
 * in the address (a deep link, a refresh, a plan room and the presenter all name one), and once per session.
 */
export function shouldPlayLift(e: LiftEntry): boolean {
  const q = new URLSearchParams(e.search);
  if (q.get("lift") === "0") return false;
  if (q.get("lift") === "1") return true;
  return e.requested && !e.room && !e.playedThisSession;
}

/** The ready line shown while the ride waits for the scene (the viewer's real stage). */
export function waitLine(stage: string | undefined, retry: number | undefined): string {
  if (stage === "furniture") return "Setting out the furniture…";
  if (stage === "lighting") return retry ? `Finishing the lighting, trying again (${retry + 1} of 3)…` : "Finishing the lighting…";
  return "Getting your home ready…";
}
