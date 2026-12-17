/*
 * Motion tokens for /live (one file, per docs/amaya-p8/03_EXPERIENCE_PLAN.md section 6).
 * Durations in milliseconds. Camera move durations are starting values, tuned on devices later.
 */

export const EASE_PREMIUM = [0.4, 0, 0.2, 1] as const;
export const EASE_ENTER = [0.05, 0.7, 0.1, 1] as const;
export const EASE_EXIT = [0.3, 0, 1, 1] as const;

export const T = {
  feedback: 100,
  ui: 320,
  reveal: 600,
  look: 1200,
  restDelay: 600,
  /** Time at rest on the H1d hero before the full-quality still is swapped in (the coordinator's ~300 ms crossfade). */
  heroSwap: 300,
  heroSwapFade: 300,
  /** Hover lift ramp (must stay under 100 ms to feel immediate). */
  hover: 80,
  /** Selection reveal. */
  select: 400,
} as const;

/** Camera springs (seconds): drag follow and detent snap. */
export const CAMERA = {
  followTau: 0.08,
  detentTau: 0.3,
  /** Inertia decay per 16 ms frame (exponential form: 0.92^(dt/16)). */
  inertiaDecay: 0.92,
  inertiaFrameMs: 16,
  /** Soft detent band around a hero angle, in degrees. */
  detentBandDeg: 6,
  /** Fraction of the gap closed toward the detent while dragging inside the band. */
  detentPull: 0.35,
  /** Drag sensitivity, degrees per CSS pixel. */
  dragDegPerPxDesktop: 0.25,
  dragDegPerPxTouch: 0.4,
  /** Keyboard step: a hero angle jump, or a fine step with Shift. */
  keyFineDeg: 15,
  /** Authored move duration bounds (seconds) and the ring-degree scale. */
  moveMinS: 0.45,
  moveMaxS: 3.0,
  moveBaseS: 0.5,
  moveDegPerS: 90,
} as const;

/** Cubic bezier easing (CSS semantics), returns y for x in [0,1]. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) break;
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    // bisection fallback for the rare case Newton did not converge
    let lo = 0, hi = 1;
    if (Math.abs(sampleX(t) - x) > 1e-5) {
      for (let i = 0; i < 30; i++) {
        t = (lo + hi) / 2;
        if (sampleX(t) < x) lo = t; else hi = t;
      }
    }
    return sampleY(t);
  };
}

export const easePremium = cubicBezier(EASE_PREMIUM[0], EASE_PREMIUM[1], EASE_PREMIUM[2], EASE_PREMIUM[3]);
export const easeEnter = cubicBezier(EASE_ENTER[0], EASE_ENTER[1], EASE_ENTER[2], EASE_ENTER[3]);
export const easeExit = cubicBezier(EASE_EXIT[0], EASE_EXIT[1], EASE_EXIT[2], EASE_EXIT[3]);
