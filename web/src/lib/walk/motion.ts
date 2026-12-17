// P7-D4: scroll progress -> segment time. Pure functions and small state objects, no DOM.

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const clamp01 = (x: number) => clamp(x, 0, 1);

/** Progress of a sticky walk track: 0 at the track's top reaching the viewport top, 1 at its bottom leaving. */
export function progressFromScroll(scrollY: number, trackTop: number, trackHeight: number, viewportH: number): number {
  const span = trackHeight - viewportH;
  if (span <= 0) return 0;
  return clamp01((scrollY - trackTop) / span);
}

/** Segment-local progress (0..1) to clip time in seconds. */
export const progressToTime = (p: number, duration: number) => clamp01(p) * duration;

export interface SpringState { value: number; velocity: number }

/**
 * Critically damped smoothing (the standard smooth-damp form, no overshoot).
 * smoothTime is roughly the time to reach the target (0.12-0.18 s for scrub).
 * maxSpeed caps |velocity| in seconds of film per second (about 2 s/s for touch momentum).
 */
export function smoothDamp(s: SpringState, target: number, dt: number, smoothTime: number, maxSpeed = Infinity): SpringState {
  if (dt <= 0) return s;
  const st = Math.max(1e-4, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const maxChange = maxSpeed * st;
  let change = s.value - target;
  change = clamp(change, -maxChange, maxChange);
  const adjTarget = s.value - change;
  const temp = (s.velocity + omega * change) * dt;
  let velocity = (s.velocity - omega * temp) * exp;
  let value = adjTarget + (change + temp) * exp;
  // no overshoot past the target
  if ((target - s.value > 0) === (value > target)) {
    value = target;
    velocity = (value - target) / dt;
  }
  velocity = clamp(velocity, -maxSpeed, maxSpeed);
  return { value, velocity };
}

/** Beats (segment seconds, ascending) with 0 and duration as implicit stops. */
export function stopsOf(beats: number[], duration: number): number[] {
  const set = new Set<number>([0, duration, ...beats.filter((b) => b >= 0 && b <= duration)]);
  return [...set].sort((a, b) => a - b);
}

export function nearestStop(time: number, stops: number[]): number {
  let best = stops[0] ?? 0;
  for (const s of stops) if (Math.abs(s - time) < Math.abs(best - time)) best = s;
  return best;
}

/**
 * One beat per fling. While a fling is live (touch momentum: fast scroll events with a short idle gap), the
 * target may not pass the next stop beyond the fling's origin in its direction.
 */
export class FlingGate {
  private origin: number | null = null;
  private dir = 0;
  private lastFastMs = -Infinity;

  constructor(
    private readonly stops: number[],
    private readonly fastRate: number, // seconds of film per second of scroll that counts as a fling
    private readonly idleMs = 350,
  ) {}

  /** Call every frame with the raw target (seconds), the current time and the time-rate of the scroll input. */
  clamp(raw: number, current: number, rate: number, nowMs: number): number {
    if (Math.abs(rate) >= this.fastRate) {
      if (this.origin === null || nowMs - this.lastFastMs > this.idleMs) {
        this.origin = current;
        this.dir = Math.sign(rate) || Math.sign(raw - current);
      }
      this.lastFastMs = nowMs;
    }
    if (this.origin === null) return raw;
    if (nowMs - this.lastFastMs > this.idleMs) { this.origin = null; this.dir = 0; return raw; }
    if (this.dir === 0) return raw;
    const limit = this.dir > 0
      ? this.stops.find((s) => s > this.origin! + 1e-6)
      : [...this.stops].reverse().find((s) => s < this.origin! - 1e-6);
    if (limit === undefined) return raw;
    return this.dir > 0 ? Math.min(raw, limit) : Math.max(raw, limit);
  }
}

/**
 * Beat snapping: within `windowSec` of a stop, held for `dwellMs` while nearly still, the target eases to the stop.
 * Moving away (outside the window) releases the snap.
 */
export class BeatSnapper {
  private candidate: number | null = null;
  private since = 0;
  private snapped: number | null = null;

  constructor(private readonly stops: number[], private readonly windowSec: number, private readonly dwellMs = 300) {}

  /**
   * `raw` is the progress target in seconds (where the buyer's scroll points), `speed` the displayed time's speed.
   * Returns the stop to ease to, or null when not snapped. Release follows the raw target, not the eased time.
   */
  update(raw: number, speed: number, nowMs: number): number | null {
    if (this.snapped !== null) {
      if (Math.abs(raw - this.snapped) > this.windowSec) this.snapped = null;
      else return this.snapped;
    }
    const near = nearestStop(raw, this.stops);
    if (Math.abs(near - raw) <= this.windowSec && Math.abs(speed) < 0.2) {
      if (this.candidate !== near) { this.candidate = near; this.since = nowMs; }
      if (nowMs - this.since >= this.dwellMs) { this.snapped = near; return near; }
    } else {
      this.candidate = null;
    }
    return null;
  }

  reset() { this.candidate = null; this.snapped = null; }
}

/** Keyboard intents on walk progress. Returns the new progress, or null when the key is not ours. */
export function keyProgress(key: string, progress: number, stopsProgress: number[], step = 0.02): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return clamp01(progress + step);
    case "ArrowLeft":
    case "ArrowUp":
      return clamp01(progress - step);
    case "PageDown": return stopsProgress.find((s) => s > progress + 1e-4) ?? 1;
    case "PageUp": return [...stopsProgress].reverse().find((s) => s < progress - 1e-4) ?? 0;
    case "Home": return 0;
    case "End": return 1;
    default: return null;
  }
}
