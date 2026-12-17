/*
 * Polish D5: the walkthrough's Next/Back glide as a cubic Hermite curve in track progress. With no carried speed it is exactly the
 * smoothstep the glide always used (ease in and out); a retarget mid-glide starts with the speed on screen, so a second press never
 * stops the camera and restarts it from rest.
 */
export interface Glide { from: number; target: number; /** start tangent, in track units over the whole glide */ m0: number; t0: number; ms: number }

/** Position at normalised time k (0..1). */
export function glideAt(g: Pick<Glide, "from" | "target" | "m0">, k: number): number {
  const t = k < 0 ? 0 : k > 1 ? 1 : k, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * g.from + (t3 - 2 * t2 + t) * g.m0 + (-2 * t3 + 3 * t2) * g.target;
}

/** Speed at clock time `now`, in track units per ms (0 once the glide has ended). */
export function glideSpeed(g: Glide, now: number): number {
  const k = (now - g.t0) / g.ms;
  if (!(k >= 0 && k < 1) || g.ms <= 0) return 0;
  const t2 = k * k;
  const dk = (6 * t2 - 6 * k) * g.from + (3 * t2 - 4 * k + 1) * g.m0 + (-6 * t2 + 6 * k) * g.target;
  return dk / g.ms;
}
