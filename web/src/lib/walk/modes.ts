// P7-D4: frame-access modes, degradation ladder and health thresholds. Pure, no DOM.
//
// Ladder (DR-W6): bitmap -> native -> swipe -> dissolve. Dissolve is the last resort and is only used when the owner
// accepts it (the default walk is never silently replaced by dissolve except on the failure paths below).

export type FrameMode = "native" | "bitmap" | "swipe" | "dissolve";

/** Thresholds from docs/amaya-phase7-research/12 §6 and the brief: seek p95 ≤ 100 ms phone / 50 ms desktop, frame p95 ≤ 33 ms. */
export interface HealthThresholds {
  seekP95Ms: number;
  frameP95Ms: number;
  /** Samples needed before a verdict counts (avoids a single slow first seek). */
  minSamples: number;
}

export const thresholdsFor = (phone: boolean): HealthThresholds => ({
  seekP95Ms: phone ? 100 : 50,
  frameP95Ms: 33,
  minSamples: 20,
});

export interface HealthSnapshot {
  seekP95Ms: number | null;
  frameP95Ms: number | null;
  seekSamples: number;
  frameSamples: number;
  failures: number;
}

export interface Degradation {
  from: FrameMode;
  to: FrameMode;
  reason: string;
}

const NEXT: Record<FrameMode, FrameMode | null> = { bitmap: "native", native: "swipe", swipe: "dissolve", dissolve: null };

/**
 * Decide whether the current mode must step down the ladder. Returns null when healthy or not enough data.
 * Dissolve never degrades further. Segment load failures are handled by the player per segment, not here.
 */
export function degradeFor(mode: FrameMode, h: HealthSnapshot, t: HealthThresholds): Degradation | null {
  const next = NEXT[mode];
  if (!next) return null;
  const enough = h.seekSamples >= t.minSamples || h.frameSamples >= t.minSamples;
  if (!enough) return null;
  if (h.seekP95Ms !== null && h.seekSamples >= t.minSamples && h.seekP95Ms > t.seekP95Ms) {
    return { from: mode, to: next, reason: `seek p95 ${h.seekP95Ms.toFixed(0)} ms > ${t.seekP95Ms} ms` };
  }
  if (h.frameP95Ms !== null && h.frameSamples >= t.minSamples && h.frameP95Ms > t.frameP95Ms) {
    return { from: mode, to: next, reason: `frame p95 ${h.frameP95Ms.toFixed(0)} ms > ${t.frameP95Ms} ms` };
  }
  return null;
}

/** Mode for a session given the URL/config request and the probe. Native needs requestVideoFrameCallback or seeked events. */
export function startMode(requested: FrameMode, probe: { rvfc: boolean; imageBitmap: boolean }): { mode: FrameMode; note: string | null } {
  if (requested === "bitmap" && !(probe.rvfc && probe.imageBitmap)) {
    return { mode: "native", note: "bitmap needs requestVideoFrameCallback and createImageBitmap; using native" };
  }
  return { mode: requested, note: null };
}

/** Tier: explicit URL value wins; Save-Data forces 720 (brief item 4). */
export function chooseTier(requested: 720 | 1080 | null, saveData: boolean): 720 | 1080 {
  if (requested) return saveData && requested === 1080 ? 720 : requested;
  return saveData ? 720 : 1080;
}

/** Nearest-rank percentile of a list of numbers. Returns null for an empty list. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * s.length);
  return s[Math.min(s.length, Math.max(1, rank)) - 1]!;
}

/** Bounded sample window (oldest dropped first). */
export class SampleWindow {
  private buf: number[] = [];
  private total = 0;
  constructor(private readonly cap = 300) {}
  push(v: number) {
    this.total++;
    this.buf.push(v);
    if (this.buf.length > this.cap) this.buf.shift();
  }
  get count() { return this.total; }
  values(): readonly number[] { return this.buf; }
  p(p: number): number | null { return percentile(this.buf, p); }
  reset() { this.buf = []; this.total = 0; }
}
