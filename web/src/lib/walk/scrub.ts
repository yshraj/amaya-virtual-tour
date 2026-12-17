// P7-D4: framework-free scrub controller. Scroll progress (0..1 over a sticky track) -> segment time.
// No wheel or touch interception: the caller feeds progress from native scroll, the controller only smooths it.
import { BeatSnapper, FlingGate, nearestStop, progressToTime, smoothDamp, stopsOf, type SpringState } from "./motion";

export interface ScrubOptions {
  /** Segment length in seconds. */
  duration: number;
  /** Beat times in seconds (stops). 0 and duration are always stops. */
  beats?: number[];
  /** Critically damped smoothing time in seconds (brief: 0.12-0.18 s). */
  smoothTime?: number;
  /** Max speed in seconds of film per second of scroll (touch momentum cap, about 2). The cap is lifted only when the
   *  displayed time lags by more than maxRate * convergeSec, so a long catch-up after a stop still ends in convergeSec. */
  maxRate?: number;
  /** Catch-up bound (P7-SF): the displayed time reaches the scroll target within about this many seconds after it stops. */
  convergeSec?: number;
  /** Scroll rate (s/s) that counts as a fling. */
  flingRate?: number;
  /** prefers-reduced-motion: no scrubbing, the time only jumps between stops. */
  reduced?: boolean;
  /** Snap window as a fraction of duration (brief: ±1.5 %). */
  snapFrac?: number;
}

export interface ScrubTick {
  /** Segment time to show (seconds). */
  time: number;
  /** Raw progress from scroll, 0..1. */
  progress: number;
  /** True while the displayed time is still moving. */
  moving: boolean;
  /** Stop time when settled on a beat, else null. */
  atStop: number | null;
  /** Direction of the displayed time: -1 backward, 0 still, 1 forward. */
  direction: -1 | 0 | 1;
}

export class ScrubController {
  private opts: Required<Omit<ScrubOptions, "beats">> & { beats: number[] };
  private stops: number[];
  private progress = 0;
  private spring: SpringState = { value: 0, velocity: 0 };
  private lastRaw = 0;
  private lastMs: number | null = null;
  private fling: FlingGate;
  private snap: BeatSnapper;
  private speedCap: number;

  constructor(options: ScrubOptions) {
    this.opts = {
      duration: options.duration,
      beats: options.beats ?? [],
      smoothTime: options.smoothTime ?? 0.15,
      maxRate: options.maxRate ?? 2,
      convergeSec: options.convergeSec ?? 0.8,
      flingRate: options.flingRate ?? 4,
      reduced: options.reduced ?? false,
      snapFrac: options.snapFrac ?? 0.015,
    };
    this.stops = stopsOf(this.opts.beats, this.opts.duration);
    this.fling = new FlingGate(this.stops, this.opts.flingRate);
    this.snap = new BeatSnapper(this.stops, this.opts.snapFrac * this.opts.duration);
    this.speedCap = this.opts.maxRate;
  }

  /** Stop times in seconds (includes 0 and duration). */
  get stopTimes(): readonly number[] { return this.stops; }

  /** Jump to a new segment (or re-run with new options). Keeps no state from the old segment. */
  reset(options: ScrubOptions, startProgress = 0): void {
    const reduced = this.opts.reduced;
    this.opts = { ...this.opts, ...options, beats: options.beats ?? [], smoothTime: options.smoothTime ?? 0.15, maxRate: options.maxRate ?? 2, convergeSec: options.convergeSec ?? 0.8,
      flingRate: options.flingRate ?? 4, reduced: options.reduced ?? reduced, snapFrac: options.snapFrac ?? 0.015 };
    this.stops = stopsOf(this.opts.beats, this.opts.duration);
    this.fling = new FlingGate(this.stops, this.opts.flingRate);
    this.snap = new BeatSnapper(this.stops, this.opts.snapFrac * this.opts.duration);
    this.progress = Math.min(1, Math.max(0, startProgress));
    const t = progressToTime(this.progress, this.opts.duration);
    this.spring = { value: t, velocity: 0 };
    this.lastRaw = t;
    this.lastMs = null;
    this.speedCap = this.opts.maxRate;
  }

  /** Raw progress from the scroll position. */
  setProgress(p: number): void {
    this.progress = Math.min(1, Math.max(0, p));
  }

  get currentProgress(): number { return this.progress; }

  /** Advance one animation frame. `nowMs` is the rAF timestamp. */
  step(nowMs: number): ScrubTick {
    const dt = this.lastMs === null ? 0 : Math.min(0.1, (nowMs - this.lastMs) / 1000);
    this.lastMs = nowMs;
    const raw = progressToTime(this.progress, this.opts.duration);

    if (this.opts.reduced) {
      // No scrubbing: the time is the nearest stop, updated only as a cut.
      const stop = nearestStop(raw, this.stops);
      this.spring = { value: stop, velocity: 0 };
      this.lastRaw = raw;
      return { time: stop, progress: this.progress, moving: false, atStop: stop, direction: 0 };
    }

    const rate = dt > 0 ? (raw - this.lastRaw) / dt : 0;
    this.lastRaw = raw;
    let target = this.fling.clamp(raw, this.spring.value, rate, nowMs);
    const snapped = this.snap.update(raw, this.spring.velocity, nowMs);
    if (snapped !== null) target = snapped;
    // The cap rises with the lag and then stays up for the whole catch-up (a linear approach, not an exponential tail
    // that would take several seconds to get within a frame). It returns to maxRate once the displayed time is on target.
    const lag = Math.abs(target - this.spring.value);
    this.speedCap = lag < 1e-3 ? this.opts.maxRate : Math.max(this.opts.maxRate, this.speedCap, lag / this.opts.convergeSec);
    this.spring = smoothDamp(this.spring, target, dt, this.opts.smoothTime, this.speedCap);
    // The critically damped tail approaches the target from one side and never crosses it, so it would take seconds to
    // reach the exact value. Within 10 ms (a quarter of a frame at 24 fps) the displayed time is the target (P7-SF).
    if (Math.abs(target - this.spring.value) < 0.01) this.spring = { value: target, velocity: 0 };
    const moving = Math.abs(this.spring.velocity) > 1e-3 || Math.abs(target - this.spring.value) > 1e-3;
    const direction: -1 | 0 | 1 = Math.abs(this.spring.velocity) < 1e-3 ? 0 : this.spring.velocity > 0 ? 1 : -1;
    const atStop = !moving && this.stops.some((s) => Math.abs(s - this.spring.value) < 1e-3) ? this.spring.value : null;
    return { time: this.spring.value, progress: this.progress, moving, atStop, direction };
  }
}
