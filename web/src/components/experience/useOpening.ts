"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadClip } from "@/lib/hero/orbit";
import { arrivalReplayPlan, mediaIntentOnlyNow } from "@/lib/media/policy";

/**
 * The arrival (docs/amaya-next-phase/03_LOADING_EXPERIENCE.md, 15_STATE_AND_LINKS.md §15.5) as a small state machine:
 * pending (the dark title while the hero still and the descent clip load) -> run -> done.
 *
 * Variants (`data-arrival` on <main>):
 *  - "full":  first visit. The descent from above the clouds plays over the dark title (1.5x, N-L4) and lands on the exact hero
 *             still; the controls fade in after it. Marks this browser as arrived.
 *  - "short": returning visitors (`amaya.arrived`): the wordmark and a quick fade and settle of the still, about 1.2 s.
 *  - "fade":  first visit when the clip is missing or late (slow connection): the earlier fade-in. Never waits on the clip.
 *  - "none":  deep links (any query string) and reduced motion: straight to done.
 * Any key or tap speeds whatever is running to its end in about 0.3 s, never a cut.
 */
export type Opening = "pending" | "run" | "done";
export type Arrival = "full" | "short" | "fade" | "none";

const SEEN = "amaya.arrived";
/** Owner's choice (2026-11-27): the full sky-and-clouds descent plays on every load and refresh, not only on the first visit.
 *  Set to false to bring back the short arrival for returning visitors. Deep links (query string) and reduced motion still skip it. */
const PLAY_EVERY_LOAD = true;
const CLIP_WAIT_MS = 1500;     // after the still is ready, how long the clip may still take before the fade is used instead
const RATE = 1;   // 2026-12-03 redesign: the cloud reveal plays at its own pace (was 1.5 with the first 2 s trimmed)
const STILL_WAIT_MS = 12_000;  // the still's own load or error releases the opening; this is the backstop for a request that never settles
/**
 * The opening film, one entry per screen shape. To swap in a new film (the v2 opening, when it is rendered), change `clip` and `poster`
 * here and keep `start` on a frame that is already clear of the cloud (the poster is that same frame, so the first paint matches the film).
 * `start` is an owner-visible choice: the first ~2 s of the descent are white cloud, and that cloud was the first impression on
 * 2026-12-02 (browser review §3). It is trimmed; the descent and the landing on the hero are unchanged.
 */
export const ARRIVAL_FILM = {
  L: { clip: "/media/arrive/L_arrive.mp4", poster: "/media/arrive/L_arrive_poster0.jpg", start: 0 },
  P: { clip: "/media/arrive/P_arrive.mp4", poster: "/media/arrive/P_arrive_poster0.jpg", start: 0 },
} as const;
export const arrivalClip = (set: "L" | "P") => ARRIVAL_FILM[set].clip;
export const arrivalPoster = (set: "L" | "P") => ARRIVAL_FILM[set].poster;
export const arrivalStart = (set: "L" | "P") => ARRIVAL_FILM[set].start;
/** P7-A3: fetch the arrival clip ahead of a click (hover, focus or press of the replay control). Failures are ignored: the click retries. */
export const warmArrivalClip = (set: "L" | "P") => { loadClip(arrivalClip(set), true).catch(() => {}); };

const seen = () => { try { return window.localStorage.getItem(SEEN) === "1"; } catch { return false; } };
const markSeen = () => { try { window.localStorage.setItem(SEEN, "1"); } catch { /* private mode: the full arrival again next time */ } };
export const forgetArrival = () => { try { window.localStorage.removeItem(SEEN); } catch { /* nothing stored */ } };

/** Speed every opening CSS animation and the arrival clip so they reach their end in about 300 ms. Returns whether anything was running. */
function hurry(): boolean {
  const anims = document.getAnimations().filter((a): a is CSSAnimation => a instanceof CSSAnimation && a.animationName.startsWith("open-"));
  for (const a of anims) {
    const end = Number(a.effect?.getComputedTiming().endTime ?? 0), now = Number(a.currentTime ?? 0), left = end - now;
    if (left > 300) a.updatePlaybackRate(left / 300);
  }
  let clip = false;
  for (const v of document.querySelectorAll<HTMLVideoElement>(".turn.is-arrive video")) {
    clip = true;
    const left = (v.duration || 0) - v.currentTime;
    if (left > 0.3) v.playbackRate = Math.min(16, Math.max(v.playbackRate, left / 0.3));
  }
  return anims.length > 0 || clip;
}

export function useOpening(set: "L" | "P" | null): {
  opening: Opening; arrival: Arrival; clip: string | null; poster: string | null; start: number; progress: number; begin: () => void; replay: () => void; skip: () => void;
  clipShown: boolean; clipLive: boolean; onClipShown: () => void; onClipLanded: () => void; onClipDone: () => void; onClipFail: () => void;
} {
  const [opening, setOpening] = useState<Opening>("pending");
  const [arrival, setArrival] = useState<Arrival>("full");
  const [clip, setClip] = useState<string | null>(null);
  const [stillReady, setStillReady] = useState(false);
  const [clipShown, setClipShown] = useState(false);
  // The clip layer stays mounted from the start of the run until it has dissolved (after the arrival itself is done).
  const [clipLive, setClipLive] = useState(false);
  const [clipLate, setClipLate] = useState(false);
  const skipped = useRef(false);
  const arrivalRef = useRef(arrival);
  arrivalRef.current = arrival;
  const openingRef = useRef(opening);
  openingRef.current = opening;

  // Which arrival this visit gets.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.location.search.length > 1) { setArrival("none"); setOpening("done"); return; }
    // P7-A3 (?p7media): the descent is a clip, so it is not fetched on landing (0 clip bytes before intent). DR-X1 fallback: the fade.
    if (mediaIntentOnlyNow()) { setArrival("fade"); return; }
    if (!PLAY_EVERY_LOAD && seen()) setArrival("short");
  }, []);
  // Load the descent clip for this screen shape as soon as it is known (first visit only).
  useEffect(() => {
    if (!set || arrival !== "full" || clip || mediaIntentOnlyNow()) return;
    let live = true;
    loadClip(arrivalClip(set)).then((u) => { if (live) setClip(u); }).catch(() => { if (live) setArrival("fade"); });
    return () => { live = false; };
  }, [set, arrival, clip]);
  // A key, a tap or the visible Skip: speed to the end. Before anything runs, it turns the full arrival into the short one.
  const skip = useCallback(() => {
    if (openingRef.current === "done" || skipped.current) return;
    skipped.current = true;
    if (openingRef.current === "pending") { if (arrivalRef.current === "full") setArrival("short"); return; }
    const any = hurry();
    if (arrivalRef.current !== "full") { window.setTimeout(() => setOpening("done"), any ? 320 : 0); return; }
    // The clip may still be fading in (its player sets its own rate when it starts): keep it hurried until it ends.
    const iv = window.setInterval(hurry, 80);
    window.setTimeout(() => window.clearInterval(iv), 1500);
  }, []);
  useEffect(() => {
    if (opening === "done") return;
    window.addEventListener("pointerdown", skip, true);
    window.addEventListener("keydown", skip, true);
    return () => { window.removeEventListener("pointerdown", skip, true); window.removeEventListener("keydown", skip, true); };
  }, [opening, skip]);
  // Start once the still is ready: the full arrival also needs its clip, but waits for it only briefly.
  useEffect(() => {
    if (opening !== "pending" || !stillReady) return;
    if (arrival === "none") return;
    if (arrival !== "full") { setOpening("run"); return; }
    if (clip) { setOpening("run"); return; }
    const t = window.setTimeout(() => setClipLate(true), CLIP_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [opening, stillReady, arrival, clip]);
  useEffect(() => { if (clipLate && !clip && arrival === "full") setArrival("fade"); }, [clipLate, clip, arrival]);
  // Never hold the controls behind a still that does not come (a stalled connection): after STILL_WAIT_MS the opening is released.
  useEffect(() => {
    if (opening !== "pending" || stillReady) return;
    const t = window.setTimeout(() => setStillReady(true), STILL_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [opening, stillReady]);
  // The CSS-only variants end on a timer (the skip above shortens it); the full arrival ends when the clip has dissolved.
  useEffect(() => {
    if (opening !== "run" || arrival === "full") return;
    const t = window.setTimeout(() => setOpening("done"), arrival === "short" ? 1300 : 2600);
    return () => window.clearTimeout(t);
  }, [opening, arrival]);
  useEffect(() => { if (opening === "run" && arrival === "full") { markSeen(); setClipLive(true); } }, [opening, arrival]);

  const begin = useCallback(() => setStillReady(true), []);
  // P7-A3 replay (the Menu's "Replay the arrival", only on the landing view): on click, fetch the clip, then play it once over the still
  // and end on the landing view (the same states as the first arrival). Reduced motion gets a short dissolve instead. Skippable: the same
  // key or tap handler hurries it. Nothing runs before the click, and the URL and history are not touched.
  const replay = useCallback(() => {
    if (openingRef.current !== "done" || !set) return;
    skipped.current = false;
    if (arrivalReplayPlan(window.matchMedia("(prefers-reduced-motion: reduce)").matches) === "dissolve") {
      setArrival("short");
      setOpening("run");
      return;
    }
    loadClip(arrivalClip(set))
      .then((u) => { setClip(u); setClipShown(false); setArrival("full"); setOpening("run"); })
      .catch(() => { setArrival("short"); setOpening("run"); });
  }, [set]);
  const onClipShown = useCallback(() => setClipShown(true), []);
  // Landed on the hero frame (the still is ready underneath): the arrival is over and the controls fade in while the clip dissolves.
  const onClipLanded = useCallback(() => setOpening("done"), []);
  const onClipDone = useCallback(() => { setClipLive(false); setOpening("done"); }, []);
  // A clip that cannot play: the still fades in as before (the picture is never left dark).
  const onClipFail = useCallback(() => { setClipLive(false); setArrival("fade"); }, []);
  const progress = arrival === "full" ? (stillReady ? 0.5 : 0.15) + (clip ? 0.5 : 0) : stillReady ? 1 : 0.3;
  const poster = set ? arrivalPoster(set) : null;
  const start = set ? arrivalStart(set) : 0;
  return { opening, arrival, clip, poster, start, progress, begin, replay, skip, clipShown, clipLive, onClipShown, onClipLanded, onClipDone, onClipFail };
}
