/*
 * Pure motion maths for the camera (no DOM, no clock). Every function takes its time step as an argument.
 */

/**
 * Critically damped follow (Game Programming Gems "SmoothDamp" form). Exact per step, never overshoots.
 * smoothTime is the time constant tau in seconds.
 */
export function smoothDamp(
  current: number,
  target: number,
  velocity: number,
  smoothTime: number,
  dt: number,
): { value: number; velocity: number } {
  if (dt <= 0) return { value: current, velocity };
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity + omega * change) * dt;
  const newVelocity = (velocity - omega * temp) * exp;
  const value = target + (change + temp) * exp;
  return { value, velocity: newVelocity };
}

/**
 * Quintic move from a0 to a1 over T seconds, starting with velocity v0 (degrees/second) and ending at rest.
 * Position is a0 + P(s) where s = t/T in [0,1]. With v0 = 0 this is the smootherstep 10s^3 - 15s^4 + 6s^5.
 * Velocity is carried across: the derivative at s = 0 equals v0.
 */
export interface MoveSample { pos: number; vel: number; done: boolean }

export function sampleMove(a0: number, v0: number, a1: number, T: number, t: number): MoveSample {
  const d = a1 - a0;
  const V = v0 * T; // displacement per unit s at s = 0
  if (t >= T) return { pos: a1, vel: 0, done: true };
  const s = Math.max(0, t) / T;
  const c1 = V;
  const c3 = 10 * d - 6 * V;
  const c4 = 8 * V - 15 * d;
  const c5 = 6 * d - 3 * V;
  const s2 = s * s, s3 = s2 * s, s4 = s3 * s, s5 = s4 * s;
  const P = c1 * s + c3 * s3 + c4 * s4 + c5 * s5;
  const dP = c1 + 3 * c3 * s2 + 4 * c4 * s3 + 5 * c5 * s4;
  return { pos: a0 + P, vel: dP / T, done: false };
}

/** Duration for a move of |deltaDeg| degrees: about 1.5 s for a quarter turn and 2.5 s for a half turn. */
export function moveDuration(deltaDeg: number): number {
  const ad = Math.abs(deltaDeg);
  const t = 0.5 + ad / 90;
  return Math.min(3.0, Math.max(0.45, t));
}

/** Wrap an angle into [0, 360). */
export function wrap360(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

/** Signed shortest difference a - b in (-180, 180]. */
export function angleDelta(a: number, b: number): number {
  let d = wrap360(a - b);
  if (d > 180) d -= 360;
  return d;
}

/** Index of the stop nearest to azimuth (wrap aware), and its distance in degrees. */
export function nearestStop(azimuth: number, stops: readonly number[]): { index: number; distance: number } {
  let best = 0, bestD = Infinity;
  stops.forEach((s, i) => {
    const d = Math.abs(angleDelta(azimuth, s));
    if (d < bestD) { bestD = d; best = i; }
  });
  return { index: best, distance: bestD };
}

/**
 * Soft detent pull while dragging: inside the band the raw azimuth is drawn toward the stop
 * by a fraction that falls to zero at the band edge. Outside the band it is unchanged.
 */
export function detentPull(raw: number, stops: readonly number[], band: number, pull: number): number {
  const { index, distance } = nearestStop(raw, stops);
  if (distance >= band) return raw;
  const stop = stops[index] ?? raw;
  const delta = angleDelta(stop, raw);
  const strength = pull * (1 - distance / band);
  return wrap360(raw + delta * strength);
}

/** Inertia: remaining travel (degrees) for an initial velocity (deg/s), with the exponential decay per 16 ms frame. */
export function inertiaTravel(v0DegPerS: number, decay: number, frameMs: number): number {
  // sum of v0 * decay^(k) over frames, times frame length: v0 * frameMs/1000 * decay/(1-decay), plus the first frame
  const frameS = frameMs / 1000;
  return (v0DegPerS * frameS) / (1 - decay);
}

/** Inertia velocity after dt seconds from v0: v0 * decay^(dt/frame). */
export function inertiaVelocity(v0DegPerS: number, decay: number, frameMs: number, dt: number): number {
  return v0DegPerS * Math.pow(decay, (dt * 1000) / frameMs);
}
