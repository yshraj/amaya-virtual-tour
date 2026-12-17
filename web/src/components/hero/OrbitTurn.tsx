"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { easeInOut } from "@/lib/hero/orbit";
import { commandSpeed, driveRate, easeSlope } from "@/lib/hero/planner";
import { frameWatch, type FrameWatch } from "@/lib/hero/presented";
// --- debug:transitions start (WP-01): events only, no behaviour change ---
import { dbgEvent } from "@/lib/debug/transitions";
// --- debug:transitions end (WP-01) ---

/*
 * One camera move between two views: a pre-rendered clip laid over the still with the same cover crop as the stills.
 * The clip's camera move is eased in the render, and the on-screen framing is moved from the start still's crop to the end
 * still's crop with the same easing, so the first frame sits exactly on the start still and the last frame on the end still.
 *
 * The layer never shows a clip that has nothing on screen (a <video> without a frame is transparent): it stays invisible until the
 * compositor has actually presented the first frame (or the `startAt` frame), reported by requestVideoFrameCallback (see
 * lib/hero/presented.ts; "decoded" alone is not enough on a busy machine), and only then enters:
 *   entry "blend"  over the start still: a short blend from the still to the same frame of the clip while the move starts (both show
 *                  the same camera; the still is sharper), then `onShown` (the still underneath may now change to the end view)
 *   entry "cut"    over another clip holding the same frame (a chained move or a reversal): straight on, then `onShown`
 *   entry "fade"   over the map: the first frame fades in, then the move starts
 * At the end the clip holds its last frame until the end view is ready underneath (`onLanded`), then dissolves into the sharper still
 * (`onDone`), unless `hold` is set: another move continues from this exact frame and removes this layer when it is on screen.
 * A change of `to` during the move (a tower chosen meanwhile) is eased in like the still's lens push, so the two stay together.
 */
import type { Drive, Entry, Rect, TurnControl } from "@/lib/hero/types";
export type { Drive, Entry, Rect, TurnControl } from "@/lib/hero/types";

interface Props {
  src: string;
  from: Rect;
  to: Rect;
  /** The end view is ready under the clip. */
  ready: boolean;
  entry?: Entry;
  /** Seconds into the clip to start from (a reversal starts where the other clip was). */
  startAt?: number;
  /** Hold the last frame instead of dissolving: another move continues from it. */
  hold?: boolean;
  rate?: number;
  /** Speed control (chained moves, reversals). Without it the clip plays at `rate`, as the render was eased. */
  drive?: Drive;
  /** The clip's perceptual length, for braking a move that has no drive (see TurnControl.brake). */
  L?: number;
  /** The clip's file (for tests and the probe): the blob `src` hides it. */
  clip?: string;
  /** Pre-mounted and paused on its first frame: it does not show until `armed` goes false (the previous move ends). */
  armed?: boolean;
  className?: string;
  control?: React.MutableRefObject<TurnControl | null>;
  /** The clip covers the view (after its entry). */
  onShown?: () => void;
  /** The clip has started moving. */
  onStart?: () => void;
  /** The clip has reached its last frame. */
  onEnded?: () => void;
  /** Last frame reached and the end view is ready underneath. */
  onLanded?: () => void;
  /** Dissolved away. */
  onDone: () => void;
  onFail: () => void;
}

const lerp = (a: Rect, b: Rect, t: number): Rect => ({
  left: a.left + (b.left - a.left) * t, top: a.top + (b.top - a.top) * t,
  width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t,
});
export const BLEND_MS = 200, FADE_IN_MS = 420, FADE_OUT_MS = 380, TO_MS = 900;
const RATE_CAP = 16;
type Phase = "wait" | "in" | "play" | "ended" | "out";

export default function OrbitTurn({ src, from, to, ready, entry = "blend", startAt = 0, hold, rate = 1, drive, L, armed = false, clip, className, control, ...cbs }: Props) {
  const v = useRef<HTMLVideoElement>(null);
  const watch = useRef<FrameWatch | null>(null);
  const [phase, setPhase] = useState<Phase>("wait");
  const armedRef = useRef(armed);
  armedRef.current = armed;
  // The drive is read by the frame loop; braking changes it in place (see control.brake).
  const driveRef = useRef<Drive | null>(drive ?? null);
  const lenRef = useRef(drive?.L ?? L ?? 90);
  lenRef.current = drive?.L ?? L ?? lenRef.current;
  // What the armed move does when it is released: set by the presentation gate, called by the effect below.
  const goRef = useRef<(() => void) | null>(null);
  // Watch presented frames from before the first paint, so a frame shown before anyone asks is not missed.
  useLayoutEffect(() => {
    const el = v.current;
    if (!el) return;
    const w = frameWatch(el);
    watch.current = w;
    return () => { w.stop(); if (watch.current === w) watch.current = null; };
  }, [src]);
  const cb = useRef(cbs);
  cb.current = cbs;
  // Eased end rectangle (see above).
  const toAnim = useRef({ a: to, b: to, t0: 0 });
  const curTo = (now: number) => {
    const { a, b, t0 } = toAnim.current;
    return t0 ? lerp(a, b, easeInOut(Math.min(1, (now - t0) / TO_MS))) : b;
  };
  useEffect(() => {
    const b = toAnim.current.b;
    if (b.left === to.left && b.top === to.top && b.width === to.width && b.height === to.height) return;
    const now = performance.now();
    toAnim.current = { a: curTo(now), b: to, t0: now };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to]);

  // The plan can change how a move ends (a journey that is extended): the props carry the drive, the frame loop reads it.
  useEffect(() => { driveRef.current = drive ?? driveRef.current; }, [drive]);
  // Released: the armed move starts from the frame it is holding.
  useEffect(() => {
    if (!armed && goRef.current) { const go = goRef.current; goRef.current = null; go(); }
  }, [armed]);

  useEffect(() => {
    const el = v.current;
    if (!el) return;
    let raf = 0, dead = false, frozen = false, cancelShow = () => {};
    const timers: number[] = [];
    const later = (f: () => void, ms: number) => timers.push(window.setTimeout(() => { if (!dead) f(); }, ms));
    const put = (r: Rect) => { el.style.left = `${r.left}px`; el.style.top = `${r.top}px`; el.style.width = `${r.width}px`; el.style.height = `${r.height}px`; };
    // Braking: the commanded speed is multiplied by a gain that falls to 0 over `ms`.
    let gain: { t0: number; ms: number } | null = null;
    const gainNow = (now: number) => (gain ? Math.max(0, 1 - (now - gain.t0) / gain.ms) : 1);
    const steer = (now: number) => {
      const d = driveRef.current;
      if (!d || frozen || dead || !(el.duration > 0) || el.ended) return;
      const u = Math.min(1, el.currentTime / el.duration);
      const r = driveRate({ v: commandSpeed(d.a, d.b, u, d.u0 ?? 0) * gainNow(now), L: d.L, D: el.duration, u, cap: u < 0.5 ? d.cap : d.tail });
      if (Math.abs(r - el.playbackRate) > 0.02 * el.playbackRate) el.playbackRate = r;
    };
    const place = () => {
      const now = performance.now();
      const t = el.duration > 0 ? Math.min(1, el.currentTime / el.duration) : 0;
      put(lerp(from, curTo(now), easeInOut(el.ended ? 1 : t)));
      steer(now);
      raf = requestAnimationFrame(place);
    };
    const fail = () => { dbgEvent("turn.error", { clip: clip ?? src.slice(-48), code: el.error?.code ?? null, dead }); if (!dead) cb.current.onFail(); };
    const onEnd = () => { if (frozen) return; setPhase("ended"); cb.current.onEnded?.(); };
    // --- debug:transitions start (WP-01) ---
    const onPlaying = () => dbgEvent("turn.playing", { clip: clip ?? src.slice(-48) });
    const onStalled = () => dbgEvent("turn.stalled", { clip: clip ?? src.slice(-48), ct: el.currentTime });
    el.addEventListener("playing", onPlaying);
    el.addEventListener("stalled", onStalled);
    // --- debug:transitions end (WP-01) ---
    el.addEventListener("ended", onEnd);
    el.addEventListener("error", fail);
    const mine: TurnControl = {
      freeze: () => { if (dead || !(el.duration > 0) || el.ended) return null; frozen = true; el.pause(); return { t: el.currentTime, d: el.duration }; },
      progress: () => (dead || !(el.duration > 0) ? null : Math.min(1, el.currentTime / el.duration)),
      dissolve: () => { if (dead || frozen) return; frozen = true; el.pause(); setPhase("out"); },
      brake: (ms) => new Promise<void>((resolve) => {
        if (dead || frozen || !(el.duration > 0) || el.ended) { resolve(); return; }
        const u = Math.min(1, el.currentTime / el.duration);
        // from rest in the baked profile: the speed the clip carries now, as a drive that keeps it there
        const v0 = lenRef.current * easeSlope(u) / el.duration;
        const cur: Drive = driveRef.current ?? { L: lenRef.current, a: v0, b: v0, cap: RATE_CAP, tail: RATE_CAP };
        driveRef.current = cur;
        gain = { t0: performance.now(), ms };
        timers.push(window.setTimeout(() => { if (!dead) resolve(); }, ms + 20));
      }),
    };
    if (control && !armedRef.current) control.current = mine;
    const play = () => { dbgEvent("turn.play", { clip: clip ?? src.slice(-48), entry, rate }); return el.play().then(() => { if (dead || frozen) return; if (!driveRef.current) el.playbackRate = rate; cb.current.onStart?.(); }).catch(fail); };
    // Painted: two animation frames after the frame was decoded.
    const painted = (f: () => void) => requestAnimationFrame(() => requestAnimationFrame(() => { if (!dead) f(); }));
    const enter = () => {
      if (armedRef.current) {
        // pre-mounted: hold the first frame until the move before it ends
        goRef.current = () => { if (control) control.current = mine; enter(); };
        return;
      }
      raf = requestAnimationFrame(place);
      steer(performance.now());
      if (!driveRef.current) el.playbackRate = rate;
      if (entry === "fade") { setPhase("in"); later(() => { setPhase("play"); play(); cb.current.onShown?.(); }, FADE_IN_MS); return; }
      if (entry === "cut") { setPhase("play"); play(); painted(() => cb.current.onShown?.()); return; }
      setPhase("in"); play(); later(() => { setPhase("play"); cb.current.onShown?.(); }, BLEND_MS + 34);
    };
    // On screen: the frame the move starts on has been presented (fallback without requestVideoFrameCallback: decoded + painted).
    const shown = (at?: number) => {
      const w = watch.current;
      if (!w) { painted(enter); return; }
      cancelShow = w.when(() => { if (!dead) enter(); }, { at, fallback: painted });
    };
    const decoded = () => {
      if (startAt > 0 && Math.abs(el.currentTime - startAt) > 0.01) {
        el.addEventListener("seeked", () => shown(startAt), { once: true });
        el.currentTime = startAt;
      } else shown(startAt > 0 ? startAt : undefined);
    };
    put(from);
    if (el.readyState >= 2) decoded(); else el.addEventListener("loadeddata", decoded, { once: true });
    return () => {
      dead = true; cancelShow(); cancelAnimationFrame(raf); timers.forEach((t) => window.clearTimeout(t));
      el.removeEventListener("ended", onEnd); el.removeEventListener("error", fail); el.removeEventListener("loadeddata", decoded);
      el.removeEventListener("playing", onPlaying); el.removeEventListener("stalled", onStalled);
      if (control && control.current === mine) control.current = null;
      goRef.current = null;
    };
    // The move is fixed when it starts (src); `to` changes are eased in above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // At the last frame: report landing once the end view is ready, then dissolve into it (or hold for the next move).
  const landed = useRef(false);
  useEffect(() => {
    if (phase !== "ended") return;
    if (ready) {
      if (!landed.current) { landed.current = true; cb.current.onLanded?.(); }
      if (!hold) setPhase("out");
      return;
    }
    // the end view did not come (a failed image): hand over anyway rather than hold the frame for ever
    const t = window.setTimeout(() => { dbgEvent("turn.end-view-timeout", { clip, hold: !!hold }); if (!landed.current) { landed.current = true; cb.current.onLanded?.(); } if (!hold) setPhase("out"); }, 4000);
    return () => window.clearTimeout(t);
  }, [phase, ready, hold]);
  useEffect(() => {
    if (phase !== "out") return;
    const t = window.setTimeout(() => cb.current.onDone(), FADE_OUT_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  return (
    <div className={`turn${className ? ` ${className}` : ""}`} data-testid="turn" data-state={phase} data-entry={entry} data-drive={drive ? "1" : undefined} data-clip={clip}
      data-armed={armed ? "1" : undefined} style={armed ? { pointerEvents: "none" } : undefined} aria-hidden="true">
      <video ref={v} className="turn-video" src={src} muted playsInline preload="auto" disablePictureInPicture
        style={{ left: from.left, top: from.top, width: from.width, height: from.height }} />
    </div>
  );
}
