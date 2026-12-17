// P7-D4: capability probe and runtime metrics. Pure apart from `probeEnv`, which only reads window/navigator.
// Nothing here sends data anywhere: the overlay shows numbers on screen and the copy button writes to the on-screen text.
import { SampleWindow, type FrameMode } from "./modes";

export interface Probe {
  rvfc: boolean;
  imageBitmap: boolean;
  phone: boolean;
  saveData: boolean;
  reducedMotion: boolean;
  h264: boolean;
}

/** Reads capabilities from the environment. The arguments default to the real globals (kept injectable for tests). */
export function probeEnv(
  win: Partial<Window & typeof globalThis> = typeof window !== "undefined" ? window : {},
  nav: Partial<Navigator> = typeof navigator !== "undefined" ? navigator : {},
): Probe {
  const mq = (q: string) => (typeof win.matchMedia === "function" ? win.matchMedia(q).matches : false);
  const conn = (nav as { connection?: { saveData?: boolean } }).connection;
  const video = typeof win.document?.createElement === "function" ? win.document.createElement("video") : null;
  return {
    rvfc: !!video && "requestVideoFrameCallback" in video,
    imageBitmap: typeof win.createImageBitmap === "function",
    phone: mq("(pointer: coarse)") && mq("(max-width: 900px)"),
    saveData: !!conn?.saveData,
    reducedMotion: mq("(prefers-reduced-motion: reduce)"),
    h264: !!video && video.canPlayType('video/mp4; codecs="avc1.42E01E"') !== "",
  };
}

export interface FrameStats {
  /** Frames whose interval was longer than 33 ms. */
  long: number;
  /** Estimated missed refresh intervals (interval / 16.7 ms minus one, when > 1.5 intervals). */
  dropped: number;
  frames: number;
}

/** Tracks rAF intervals. Call with the timestamp of each animation frame while scrubbing. */
export class FrameTracker {
  readonly intervals = new SampleWindow(300);
  stats: FrameStats = { long: 0, dropped: 0, frames: 0 };
  private last: number | null = null;
  private static readonly NOMINAL = 1000 / 60;

  tick(now: number) {
    if (this.last !== null) {
      const dt = now - this.last;
      this.intervals.push(dt);
      this.stats.frames++;
      if (dt > 33) this.stats.long++;
      if (dt > FrameTracker.NOMINAL * 1.5) this.stats.dropped += Math.max(0, Math.round(dt / FrameTracker.NOMINAL) - 1);
    }
    this.last = now;
  }

  reset() { this.last = null; this.intervals.reset(); this.stats = { long: 0, dropped: 0, frames: 0 }; }
}

export interface MetricsState {
  mode: FrameMode;
  tier: number;
  gop: string;
  clip: string;
  segment: string;
  decoders: number;
  maxDecoders: number;
  ringSize: number;
  ringPeak: number;
  seekP50: number | null;
  seekP95: number | null;
  seekSamples: number;
  frameP95: number | null;
  frames: FrameStats;
  heapMB: number | null;
  /** Last catch-up episode: milliseconds from falling behind to on target, and the largest lag in seconds (P7-SF). */
  catchUpMs: number | null;
  catchUpLag: number | null;
  degradations: string[];
  reverse: string;
  probe: Probe;
}

const f0 = (v: number | null) => (v === null ? "n/a" : v.toFixed(1));

/** The numbers as plain text (what the overlay shows and the copy button copies). Labelled 'emulation' where the page says so. */
export function formatMetrics(m: MetricsState, label: string): string {
  const lines = [
    `${label}`,
    `mode ${m.mode}  tier ${m.tier}  gop ${m.gop}  clip ${m.clip}  segment ${m.segment}`,
    `seek p50 ${f0(m.seekP50)} ms  p95 ${f0(m.seekP95)} ms  (n=${m.seekSamples})`,
    `frame p95 ${f0(m.frameP95)} ms  long ${m.frames.long}  dropped ${m.frames.dropped}  (frames ${m.frames.frames})`,
    `decoders ${m.decoders}/${m.maxDecoders}  ring ${m.ringSize} (peak ${m.ringPeak})`,
    `catch-up ${m.catchUpMs === null ? "n/a" : Math.round(m.catchUpMs) + " ms"} for lag ${m.catchUpLag === null ? "n/a" : m.catchUpLag.toFixed(2) + " s"}`,
    `heap ${m.heapMB === null ? "n/a" : m.heapMB.toFixed(1) + " MB"}`,
    `reverse ${m.reverse}`,
    `degraded: ${m.degradations.length ? m.degradations.join("; ") : "no"}`,
    `probe rvfc ${m.probe.rvfc} bitmap ${m.probe.imageBitmap} phone ${m.probe.phone} saveData ${m.probe.saveData} reduced ${m.probe.reducedMotion}`,
  ];
  return lines.join("\n");
}

/** JS heap in MB where the browser exposes it (Chromium only). Null elsewhere. */
export function heapMB(): number | null {
  const perf = (globalThis as { performance?: { memory?: { usedJSHeapSize: number } } }).performance;
  const used = perf?.memory?.usedJSHeapSize;
  return typeof used === "number" ? used / (1024 * 1024) : null;
}
