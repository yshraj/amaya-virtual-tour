/*
 * Live 3D walk: is this device struggling? A pure detector (no DOM, no three.js), fed frame timestamps, tested in node.
 *
 * Owner brief 2026-12-05: monitor real loading and runtime performance, react to SUSTAINED poor performance (never one dropped frame), keep it
 * conservative so capable devices are never pushed to the panorama, never decide from the device name or user agent, and never switch without telling
 * the buyer (the page shows a message and the buyer chooses).
 *
 * What counts:
 *  - Sampling starts only after the loader has released and a warm-up has passed, so first-entry shader compiles and texture uploads do not count.
 *  - A frame interval is discarded when the document was hidden or the tab lost the page (a throttled requestAnimationFrame is not a slow device),
 *    and when it is longer than `pauseMs` (a resume after the window was occluded, or the machine slept). Intervals between `hitchMs` and `pauseMs` count
 *    as slow frames: a device that renders at 2 fps is the case this exists for.
 *  - Absolute thresholds (a 120 Hz display must not make 60 fps look "half speed"): a window of `windowMs` of counted time is SLOW when its median frame
 *    interval is longer than 1000 / `slowFps` ms (default 24 fps; the owner's stated minimum is 30 fps, so this stays below it).
 *  - Two consecutive slow windows are needed (about 10 s of sustained slowness). A window with fewer than `minFrames` samples is skipped, not counted.
 *  - The 20 s loader cap being hit is a loading signal that lowers the bar to one slow window. A slow network alone cannot trigger the message.
 */

export interface PerfCfg {
  warmupMs: number;       // after release, before sampling
  windowMs: number;       // counted time per window
  slowFps: number;        // median below this = slow window
  windows: number;        // consecutive slow windows needed
  windowsAfterCap: number;// ... when the loader cap was hit
  minFrames: number;      // fewer samples than this: the window is skipped
  hitchMs: number;        // documentation only: intervals above this are real slow frames and count
  pauseMs: number;        // intervals above this are a pause (occluded, asleep) and are discarded
}

export const PERF_DEFAULT: PerfCfg = { warmupMs: 4000, windowMs: 5000, slowFps: 24, windows: 2, windowsAfterCap: 1, minFrames: 4, hitchMs: 200, pauseMs: 1500 };

export type PerfState = "warming" | "ok" | "slow";

export interface PerfSnapshot { state: PerfState; windows: number; slowRun: number; lastMedianMs: number | null; counted: number; discarded: number }

export function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function createPerfDetector(cfg: PerfCfg = PERF_DEFAULT, opts: { capHit?: boolean } = {}) {
  const need = () => (opts.capHit ? cfg.windowsAfterCap : cfg.windows);
  let t0: number | null = null, prev: number | null = null;
  let win: number[] = [], winMs = 0, slowRun = 0, windows = 0, lastMedian: number | null = null, counted = 0, discarded = 0, state: PerfState = "warming";
  const slowMs = 1000 / cfg.slowFps;

  /** Feed one rendered frame: `now` is the frame timestamp in ms, `hidden` whether the page was hidden or unfocused for this frame. */
  function frame(now: number, hidden = false): PerfState {
    if (state === "slow") return state;
    if (t0 === null) { t0 = now; prev = null; }
    if (now - t0 < cfg.warmupMs) { prev = now; return state; }
    state = state === "warming" ? "ok" : state;
    const dt = prev === null ? null : now - prev;
    prev = now;
    if (dt === null) return state;
    if (hidden || dt > cfg.pauseMs || dt <= 0) { discarded++; return state; }
    win.push(dt); winMs += dt; counted++;
    if (winMs >= cfg.windowMs) {
      windows++;
      if (win.length < cfg.minFrames) { /* too few samples to say anything */ }
      else {
        lastMedian = median(win);
        if (lastMedian > slowMs) slowRun++; else slowRun = 0;
        if (slowRun >= need()) state = "slow";
      }
      win = []; winMs = 0;
    }
    return state;
  }
  /** The page was hidden or paused outside a frame callback: the next interval is not a measurement. */
  function pause() { prev = null; win = []; winMs = 0; slowRun = 0; }
  function setCapHit(v: boolean) { opts.capHit = v; if (state === "ok" && slowRun >= need()) state = "slow"; }
  return { frame, pause, setCapHit, snapshot: (): PerfSnapshot => ({ state, windows, slowRun, lastMedianMs: lastMedian, counted, discarded }) };
}

export const SLOW_DISMISSED_KEY = "amaya.live.slow.dismissed";
