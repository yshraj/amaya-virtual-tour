/*
 * "Decoded" is not "on screen". `loadeddata` / readyState >= 2 say a frame has been decoded; the compositor may show it later, and
 * on a busy machine (or a slow phone) much later. A clip layer made visible in between is transparent for those frames, and if the
 * still underneath changes at the same time the view goes blank for a frame or more (the "blink" between moves).
 * requestVideoFrameCallback reports each frame actually handed to the compositor, with its media time. A watcher started when the
 * <video> mounts remembers the last frame shown, so a frame that arrived before anyone asked is not missed (a paused clip presents
 * no further frame), and a seek is waited out until the frame at the wanted time is the one on screen.
 * Measured in Chrome 2026-11-25: callbacks fire for a paused clip even inside an opacity-0 layer (16-150 ms after load); after a
 * seek the first callback may still report the frame at 0 s.
 */
type FrameCb = (now: number, md: { mediaTime: number }) => void;
interface RvfcVideo {
  requestVideoFrameCallback?: (cb: FrameCb) => number;
  cancelVideoFrameCallback?: (id: number) => void;
}

/** A seek to t shows the frame whose time is in (t - 1/24, t]: one and a half frames at 24 fps, with decoder rounding. */
export const FRAME_TOL = 0.06;

export interface FrameWatch {
  /** requestVideoFrameCallback exists (otherwise `when` uses the caller's fallback). */
  supported: boolean;
  /** Media time of the last frame presented, or null before the first. */
  last: () => number | null;
  /**
   * Calls `f` once the frame at `at` seconds (any frame when `at` is undefined) has been presented, at once if it already has.
   * `maxMs` is a safety net (a frame that never comes must not freeze the experience). Returns a cancel function.
   */
  when: (f: () => void, opts: { at?: number; maxMs?: number; fallback: (go: () => void) => void }) => () => void;
  stop: () => void;
}

export function frameWatch(v: HTMLVideoElement): FrameWatch {
  const r = v as unknown as RvfcVideo;
  const supported = typeof r.requestVideoFrameCallback === "function";
  let last: number | null = null, id = 0, stopped = false;
  const waits = new Set<{ at?: number; go: () => void }>();
  const ok = (at?: number) => last !== null && (at === undefined || Math.abs(last - at) <= FRAME_TOL);
  const cb: FrameCb = (_now, md) => {
    if (stopped) return;
    last = md.mediaTime;
    for (const w of [...waits]) if (ok(w.at)) w.go();
    id = r.requestVideoFrameCallback!(cb);
  };
  if (supported) id = r.requestVideoFrameCallback!(cb);
  return {
    supported,
    last: () => last,
    when(f, { at, maxMs = 3000, fallback }) {
      let done = false;
      const w = { at, go: () => { if (done) return; done = true; waits.delete(w); clearTimeout(timer); f(); } };
      const timer = setTimeout(w.go, maxMs);
      if (!supported) fallback(w.go);
      else if (ok(at)) w.go();
      else waits.add(w);
      return () => { done = true; waits.delete(w); clearTimeout(timer); };
    },
    stop() { stopped = true; waits.clear(); if (id) r.cancelVideoFrameCallback?.(id); },
  };
}
