"use client";
// P8-J2: the multi-beat journey (walk-<home>.json `journey`). One scroll track over every beat (lib/walk/journey.ts): a stop holds the
// panorama (Tour2 engine) at its look; a walk scrubs its clip (D4 player); where two beats do not connect the track dissolves. Chapters
// are the quiet list at the top and the Next/Back cues; the current chapter is kept in the URL (?chapter=<id>). Reduced motion: no
// track; the chapters are shown with a labelled dissolve between their nodes. Without a film (not rendered yet) a walk is a panorama
// dissolve between its two nodes, logged as walk.journey-degrade. A walk with no film is a short still cross-fade (WALK_STILL_S of track),
// with one quiet line in the caption slot. A walk that stalls degrades on its own; the rest of the journey keeps its films.
import { useEffect, useMemo, useRef, useState } from "react";
import type { PanoPort, StagePointer } from "@/components/walk/GuidedJourney";
import ScrubLayer from "@/components/walk/ScrubLayer";
import { setJourneyActive, setWalkProgress } from "@/components/walk/progressStore";
import { flingDistance, FLING_MS, gestureAxis, nextScrollProgress, readJourneyConfig, type Zone } from "@/components/walk/journeyLogic";
import { chooseTier } from "@/lib/walk/modes";
import { probeEnv } from "@/lib/walk/metrics";
import {
  chapterAt, clipUrls, degradedSegments, filmlessSegments, landingP, localProgress, nextChapter, panoFor, placeOf, playableSegments, railPosition, railTitle,
  relayout, spanAt, standLon, STILL_WALK_NOTE, tickPosition, trackProgressFromScroll, trackScreens, walkPlayable, type LoadedJourney,
} from "@/lib/walk/journey";
import { dbgEvent } from "@/lib/debug/transitions";
import { glideAt, glideSpeed, type Glide } from "@/lib/walk/glideCurve";
import "@/components/walk/walk.css";

/** The recorded walk's look pitch (INT walk schema). Track pacing lives in lib/walk/journey.ts (trackScreens). */
const PITCH = -8;
const FADE_MS = 350;
/** Next and Back play the walk through at this multiple of real speed (track seconds are real seconds of the clips). */
const TRAVEL_SPEED = 1.6;
const TRAVEL_MIN_MS = 500;
const TRAVEL_MAX_MS = 6000;

export interface JourneyScrollProps {
  loaded: LoadedJourney;
  active: boolean;
  pano: PanoPort;
  onZone?: (z: Zone | "released") => void;
  stagePointer?: StagePointer;
  /** The room on screen (null when the journey steps aside): the host's breadcrumb follows it. */
  onPlace?: (room: string | null) => void;
}
type PointerLike = React.PointerEvent<HTMLElement>;

export default function JourneyScroll({ loaded, active, pano, onZone, stagePointer, onPlace }: JourneyScrollProps) {
  const [avail, setAvail] = useState<Map<string, boolean> | null>(null);
  // the layout the reader sees: a walk without a film (or with a clip the host could not confirm) is a still of STILL_WALK_S
  const eff = useMemo(() => {
    const f = avail ? filmlessSegments(loaded, avail) : new Set<string>();
    return f.size > 0 ? relayout(loaded, f) : loaded;
  }, [loaded, avail]);
  const { spans, chapters } = eff;
  const screens = trackScreens(eff.seconds);
  const nodes = useMemo(() => new Set(spans.flatMap((s) => [s.from, s.to])), [spans]);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [reduced, setReduced] = useState(false);
  const [p, setP] = useState(0);
  const pRef = useRef(0);
  const [released, setReleased] = useState(false);
  const releasedRef = useRef(false);
  releasedRef.current = released;
  const enteredRef = useRef(false);
  // walks whose player stalled: each one is a cross-fade of its own; the others keep their films
  const [degradedSeg, setDegradedSeg] = useState<ReadonlySet<string>>(() => new Set());
  const [filmReady, setFilmReady] = useState(false);
  // phones get the 720p copy of each clip (the stairs' clip_m), read after mount (no server/client mismatch)
  const [phone, setPhone] = useState(false);
  const [notice, setNotice] = useState("");
  const [announce, setAnnounce] = useState("");
  // buyer-facing text stays off; the developer notes (renders, degrades, reduced motion) show only with ?p7metrics=1
  const [debug, setDebug] = useState(false);
  // the one chapter label shown while a tick is hovered or focused (never more than one)
  const [hot, setHot] = useState<number | null>(null);
  const panoRef = useRef(pano);
  panoRef.current = pano;
  const tier = chooseTier(phone ? 720 : null, probeEnv().saveData);
  const dissolveMode = reduced;

  const spanIdx = spanAt(spans, p);
  const span = spans[spanIdx]!;
  const lp = localProgress(span, p);
  const chapter = chapterAt(spans, p);
  const cur = chapters[chapter]!;
  // the room on screen: a stop names its room, a walk or a dissolve the room it goes to (never the chapter label)
  const place = placeOf(eff, span);
  const segOf = (id: string | null) => (id ? loaded.segments[loaded.segmentIndex[id] ?? -1] ?? null : null);
  const playable = avail !== null && span.kind === "walk" && !!span.segment && !degradedSeg.has(span.segment)
    && (segOf(span.segment) ? walkPlayable(segOf(span.segment)!, avail) : false);
  const anyPlayable = avail !== null && eff.segments.some((s) => walkPlayable(s, avail) && !degradedSeg.has(s.id));
  // the segments the player gets: a walk without its film has no clips (it is a cross-fade, see panoFor); phones take the 720 copy
  const playSegs = useMemo(() => playableSegments(eff.segments, avail, degradedSeg, tier === 720), [eff, avail, degradedSeg, tier]);
  const dec = panoFor(span, lp, playable);
  // a stop's look turns across its hold (towards the walk before it and the walk after it); the panorama jumps to the look at its entry
  const spanSecs = (span.p1 - span.p0) * eff.seconds;
  const lonNow = dissolveMode || span.kind !== "stop" ? dec.lon : standLon(span, spanSecs, lp * spanSecs);
  const turning = span.kind === "stop" && !dissolveMode && (span.lonIn !== null || span.lonOut !== null);
  const progRef = useRef(0);
  progRef.current = span.kind === "walk" ? lp : 0;
  const lastSeg = useRef(0);
  if (span.kind === "walk" && span.segment) lastSeg.current = loaded.segmentIndex[span.segment] ?? 0;
  // the picture is shown again only once the new segment has its own first frame (D-11): reset when the segment changes
  const filmSeg = lastSeg.current;
  useEffect(() => { setFilmReady(false); }, [filmSeg]);

  // the shell hides the tour's own room caption while the journey owns the stage
  useEffect(() => {
    setJourneyActive(active && !released);
    return () => setJourneyActive(false);
  }, [active, released]);

  // ---- config: reduced motion (no track) -----------------------------------------------------------------------------
  useEffect(() => {
    const r = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    setReduced(r);
    setPhone(probeEnv().phone);
    setDebug(readJourneyConfig(window.location.search).metrics);
    if (r) setNotice("Reduced motion is on: the journey is shown as dissolves between its stops.");
  }, []);

  // ---- clips: which files are really there (a HEAD per clip; an HTML fallback page is not a clip) -------------------
  useEffect(() => {
    let live = true;
    const urls = clipUrls(loaded);
    if (urls.length === 0) { setAvail(new Map()); return; }
    void Promise.all(urls.map(async (u) => {
      try {
        const r = await fetch(u, { method: "HEAD" });
        return [u, r.ok && !(r.headers.get("content-type") ?? "").includes("text/html")] as const;
      } catch { return [u, false] as const; }
    })).then((pairs) => { if (live) setAvail(new Map(pairs)); });
    return () => { live = false; };
  }, [loaded]);
  useEffect(() => {
    if (!avail) return;
    const missing = degradedSegments(loaded, avail);
    for (const id of missing) dbgEvent("walk.journey-degrade", { journey: loaded.id, segment: id, reason: "clips-missing" });
    // developer note only (?p7metrics=1): the buyer sees the one caption line instead
    if (missing.length > 0) setNotice(`${missing.length} walk${missing.length === 1 ? "" : "s"} shown as still${missing.length === 1 ? "" : "s"} (no film on the server).`);
  }, [avail, loaded]);

  // ---- scroll and chips -----------------------------------------------------------------------------------------------
  const maxScroll = () => { const el = scrollRef.current; return el ? Math.max(0, el.scrollHeight - el.clientHeight) : 0; };
  const scrollToP = (v: number) => { const el = scrollRef.current; if (el) el.scrollTop = v * maxScroll(); };
  const setTrack = (v: number) => { pRef.current = v; setP(v); setWalkProgress(releasedRef.current ? null : v); };
  const onScroll = () => {
    if (dissolveMode) return;
    const m = maxScroll();
    // sub-pixel read-back of a jump is not a move (see trackProgressFromScroll): the track stays on the span the reader chose
    setTrack(trackProgressFromScroll(scrollRef.current?.scrollTop ?? 0, m, pRef.current));
  };
  const gotoChapter = (c: number) => {
    const target = chapters[c];
    if (!target) return;
    cancelTravelRef.current();
    setTrack(target.p0);
    if (!dissolveMode) scrollToP(target.p0);
    setAnnounce(`${target.label}.`);
    if (userFocus.current) headingRef.current?.focus({ preventScroll: true });
  };
  const userFocus = useRef(false);
  const cancelTravelRef = useRef<() => void>(() => {});
  // Polish D5 (see travelTo): the glide in flight; "Next room" names the room after the one the glide is heading to
  const travelRef = useRef<Glide & { chapter: number } | null>(null);
  const nc = nextChapter(chapters, travelRef.current?.chapter ?? chapter);

  // The chapter in the URL (?chapter=<id>): kept as the reader moves; read once on mount.
  useEffect(() => {
    if (!active || released) return;
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.get("chapter") !== cur.id) { u.searchParams.set("chapter", cur.id); window.history.replaceState(window.history.state, "", u); }
    } catch { /* no history API: the chapter is still shown */ }
  }, [cur.id, active, released]);
  const startedRef = useRef(false);
  // Audit 2026-12-04 (AUD-01): the chapter to open on is read from the URL ONCE, at the first render. The effect above rewrites ?chapter= to the
  // arrival as soon as the journey is active, and the start effect below used to read the URL after that, so every ?chapter= link, every ?room= link
  // (the plan's room buttons, a shared link) and every reload opened on the arrival court. ?chapter= wins; else ?room=<node> opens on the chapter that
  // lands on that node (the journey data names the node of each stop); else the first chapter.
  const wantRef = useRef<number | null>(null);
  if (wantRef.current === null) {
    let w = 0;
    try {
      const q = new URLSearchParams(window.location.search), id = q.get("chapter"), rm = q.get("room")?.toLowerCase();
      const byId = chapters.findIndex((c) => c.id === id);
      const byRoom = rm ? loaded.journey.chapters.findIndex((c) => c.beats.some((b) => b.kind === "stop" && b.node.toLowerCase() === rm)) : -1;
      w = byId >= 0 ? byId : byRoom >= 0 ? byRoom : 0;
    } catch { /* no window or no query: the first chapter */ }
    wantRef.current = w;
  }
  useEffect(() => {
    if (!active || startedRef.current) return;
    startedRef.current = true;
    // the journey opens on its first chapter's stop (the arrival) unless the URL named a chapter or a room (see wantRef)
    const want = wantRef.current ?? 0;
    requestAnimationFrame(() => gotoChapter(want));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Mode changes and resize: the track is rebuilt, so the same scroll position is another place. Keep the reader where they are.
  useEffect(() => {
    const el = scrollRef.current;
    if (!active || dissolveMode || !el || typeof ResizeObserver === "undefined") return;
    let lastH = el.clientHeight;
    const ro = new ResizeObserver(() => { if (el.clientHeight !== lastH) { lastH = el.clientHeight; scrollToP(pRef.current); } });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, dissolveMode]);

  // ---- what the panorama shows: a stop is a jump to its look; a film holds; a dissolve or a film-less walk cross-fades at its middle
  const key = `${spanIdx}|${dec.node}|${dec.how}|${dissolveMode ? 1 : 0}`;
  useEffect(() => {
    if (!active || releasedRef.current) return;
    const pn = panoRef.current;
    if (dec.how === "fade" || (dec.how === "jump" && dissolveMode && pn.node !== null && pn.node !== dec.node)) {
      if (pn.node !== dec.node) pn.fadeTo(dec.node);
    } else if (dec.how === "jump" && (span.kind === "stop" || pn.node !== dec.node)) {
      pn.jump(dec.node, lonNow, PITCH, loaded.vfov);
    } else if (dec.how === "hold" && pn.node !== dec.node) {
      pn.jump(dec.node, dec.lon, PITCH, loaded.vfov);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, released]);

  // the stop's look turns with the reader's position in the stop (scroll-driven, like the track; no snap)
  useEffect(() => {
    if (!turning || !active || releasedRef.current) return;
    pano.look?.(standLon(span, spanSecs, lp * spanSecs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p, turning, active, released]);

  // The shell's progress line and the zone (the host hides its own markers while the journey owns the stage).
  useEffect(() => { if (active) onZone?.(span.kind === "stop" ? "start" : "walk"); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [span.kind, active, released]);
  useEffect(() => {
    if (!active) return;
    setAnnounce(span.kind === "walk" ? `Walking to ${place}.` : span.kind === "dissolve" ? "" : `${place}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, span.kind]);
  // the room on screen goes to the host (the breadcrumb); none once the journey steps aside
  useEffect(() => { onPlace?.(active && !released ? place : null); }, [place, active, released]);

  // The panorama moved elsewhere (a room link): the journey follows only inside its own nodes, else it steps aside.
  useEffect(() => {
    if (!active || pano.node === null) return;
    if (!nodes.has(pano.node)) {
      // the tour may open on a room the journey does not use (S2): that is not a room link, so the journey waits for its own opening jump
      if (!enteredRef.current) return;
      if (!releasedRef.current) { setReleased(true); onZone?.("released"); setWalkProgress(null); }
      return;
    }
    enteredRef.current = true;
    if (releasedRef.current) setReleased(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pano.node, active]);

  // ---- keyboard: the window listener runs only while focus is in the tour, never in a form field -----------------
  const spanRef = useRef(span);
  spanRef.current = span;
  const navRef = useRef<{ next: () => void; back: () => void; to: (c: number) => void }>({ next: () => {}, back: () => {}, to: () => {} });
  const chapterRef = useRef(chapter);
  chapterRef.current = chapter;
  useEffect(() => {
    if (!active) return;
    const onKey = (ev: KeyboardEvent) => {
      if (releasedRef.current || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const sec = rootRef.current?.parentElement;
      const inTour = !document.activeElement || document.activeElement === document.body || (!!sec && sec.contains(document.activeElement));
      if (!inTour) return;
      if (dissolveMode) {
        const last = chapters.length - 1;
        const map: Record<string, number> = { PageDown: chapterRef.current + 1, PageUp: chapterRef.current - 1, Home: 0, End: last };
        if (!(ev.key in map)) return;
        const c = map[ev.key]!;
        if (c < 0 || c > last) return;
        ev.preventDefault();
        userFocus.current = true;
        gotoChapter(c);
        return;
      }
      // Polish pass 2: in the ten-room journey PageDown/PageUp step one room (the same glide as Next/Back) and Home/End go to the first and
      // last room. The pilot's rule (PageDown = the end of the track) jumped from Arrival court straight to the Balcony.
      const nav = navRef.current;
      if (ev.key === "PageDown" || ev.key === "PageUp" || ev.key === "Home" || ev.key === "End") {
        ev.preventDefault();
        userFocus.current = true;
        if (ev.key === "PageDown") nav.next(); else if (ev.key === "PageUp") nav.back(); else nav.to(ev.key === "Home" ? 0 : chapters.length - 1);
        return;
      }
      const np = nextScrollProgress(ev.key, pRef.current, spanRef.current.kind === "stop" ? "start" : "walk");
      if (np === null) return;
      cancelTravelRef.current();                     // an arrow key takes over from a glide where it is
      ev.preventDefault();
      userFocus.current = true;
      scrollToP(np);
      setTrack(np);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, dissolveMode, chapters]);

  // ---- touch and mouse on the track (wheel stays native). A vertical gesture scrolls; at a stop a horizontal drag is the panorama's.
  const gesture = useRef<{ id: number; x0: number; y0: number; top0: number; axis: "v" | "h" | null; startEv: PointerLike | null; samples: { y: number; t: number }[] } | null>(null);
  const flingRaf = useRef(0);
  const animateTo = (target: number, ms: number) => {
    if (flingRaf.current) cancelAnimationFrame(flingRaf.current);
    const el = scrollRef.current;
    if (!el) return;
    const from = el.scrollTop; const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      el.scrollTop = from + (target - from) * (1 - Math.pow(1 - k, 3));
      flingRaf.current = k < 1 ? requestAnimationFrame(step) : 0;
    };
    flingRaf.current = requestAnimationFrame(step);
  };
  const withTarget = (ev: PointerLike) => ({ ...ev, clientX: ev.clientX, clientY: ev.clientY, pointerId: ev.pointerId, currentTarget: scrollRef.current ?? ev.currentTarget }) as unknown as PointerLike;
  const onPtrDown = (ev: PointerLike) => {
    cancelTravelRef.current();
    if (dissolveMode || released) return;
    if (flingRaf.current) cancelAnimationFrame(flingRaf.current);
    const el = scrollRef.current;
    if (!el) return;
    gesture.current = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, top0: el.scrollTop, axis: null, startEv: ev, samples: [{ y: ev.clientY, t: performance.now() }] };
    if (spanRef.current.kind !== "stop") { gesture.current.axis = "v"; return; }
    if (ev.pointerType !== "touch" && stagePointer) { gesture.current.axis = "h"; stagePointer.down(withTarget(ev)); }
    el.setPointerCapture?.(ev.pointerId);
  };
  const onPtrMove = (ev: PointerLike) => {
    const g = gesture.current; const el = scrollRef.current;
    if (!g || !el || ev.pointerId !== g.id) return;
    const dx = ev.clientX - g.x0, dy = ev.clientY - g.y0;
    if (g.axis === null) {
      g.axis = gestureAxis(dx, dy, spanRef.current.kind === "stop" ? "start" : "walk");
      if (g.axis === "h" && stagePointer && g.startEv) stagePointer.down(withTarget(g.startEv));
    }
    if (g.axis === "h") { stagePointer?.move(withTarget(ev)); return; }
    if (g.axis === "v") {
      el.scrollTop = Math.max(0, Math.min(maxScroll(), g.top0 - dy));
      g.samples.push({ y: ev.clientY, t: performance.now() });
      if (g.samples.length > 6) g.samples.shift();
    }
  };
  const onPtrUp = (ev: PointerLike) => {
    const g = gesture.current; const el = scrollRef.current;
    gesture.current = null;
    if (!g || !el || ev.pointerId !== g.id) return;
    if (g.axis === "h") { stagePointer?.up(withTarget(ev)); return; }
    if (g.axis === null && stagePointer && spanRef.current.kind === "stop" && g.startEv) { stagePointer.down(withTarget(g.startEv)); stagePointer.up(withTarget(ev)); return; }
    if (g.axis !== "v" || g.samples.length < 2 || ev.type === "pointercancel") return;
    const a = g.samples[0]!, b = g.samples[g.samples.length - 1]!;
    const v = -(b.y - a.y) / Math.max(1, b.t - a.t);
    const cur0 = el.scrollTop;
    const target = Math.max(0, Math.min(maxScroll(), cur0 + flingDistance(v, maxScroll())));
    if (Math.abs(target - cur0) > 1) animateTo(target, FLING_MS);
  };

  // ---- the next cue and the chapter list ----------------------------------------------------------------------------
  // Next and Back play the journey through: the track glides from here to the destination stop (through the walk in between) at
  // TRAVEL_SPEED, ease in and out. Any wheel, touch, key or tick cancels it where it is. Reduced motion and the dissolve view cut.
  const travelRaf = useRef(0);
  // Polish D5: the glide in flight (where it goes, its room, and its timing), so a second press steps on from the room it is heading to
  // and a retarget carries the speed it has (no stop and slow restart). Cleared when it lands or is cancelled by any other input.
  const cancelTravel = () => { if (travelRaf.current) { cancelAnimationFrame(travelRaf.current); travelRaf.current = 0; } travelRef.current = null; };
  cancelTravelRef.current = cancelTravel;
  // Polish review: a glide still in flight stops when the walkthrough closes (its frame loop would otherwise run on a detached scroller)
  useEffect(() => () => cancelTravelRef.current(), []);
  const travelTo = (target: number, toChapter: number) => {
    const prev = travelRef.current;
    const now0 = performance.now();
    // the speed of the glide on screen, in track units per ms (Hermite derivative), carried into the new one when it keeps the direction
    const v0 = prev ? glideSpeed(prev, now0) : 0;
    cancelTravel();
    const from = pRef.current;
    if (Math.abs(target - from) < 1e-4) return;
    if (dissolveMode) { setTrack(target); return; }
    const secs = Math.abs(target - from) * eff.seconds;
    const ms = Math.min(TRAVEL_MAX_MS, Math.max(TRAVEL_MIN_MS, (secs / TRAVEL_SPEED) * 1000));
    const d = target - from;
    // a carried speed never overshoots: the start tangent is limited to 1.5x the distance (a Hermite curve stays monotone below 3x)
    const m0 = Math.sign(v0) === Math.sign(d) ? Math.sign(d) * Math.min(Math.abs(v0 * ms), Math.abs(d) * 1.5) : 0;
    const g = { chapter: toChapter, from, target, m0, t0: now0, ms };
    travelRef.current = g;
    const step = (now: number) => {
      if (travelRef.current !== g) return;
      const k = Math.min(1, (now - g.t0) / g.ms);
      const v = glideAt(g, k);
      scrollToP(v);
      setTrack(v);
      if (k < 1) travelRaf.current = requestAnimationFrame(step); else { travelRaf.current = 0; travelRef.current = null; }
    };
    travelRaf.current = requestAnimationFrame(step);
  };
  const headingTo = () => travelRef.current?.chapter ?? chapter;
  const onNext = () => { const n = nextChapter(chapters, headingTo()); if (n !== null) { userFocus.current = true; travelTo(landingP(chapters, n), n); } };
  const onBack = () => { const c = headingTo(); if (c > 0) { userFocus.current = true; travelTo(landingP(chapters, c - 1), c - 1); } };
  navRef.current = { next: onNext, back: onBack, to: (c: number) => { if (c !== headingTo()) travelTo(landingP(chapters, c), c); } };
  // a stall degrades the walk it happened in (the segment the player holds), not the journey: that walk is a cross-fade, the rest keep their films
  const onDegrade = () => {
    const id = eff.segments[lastSeg.current]?.id;
    if (!id) return;
    dbgEvent("walk.journey-degrade", { journey: loaded.id, segment: id, reason: "player-stalled" });
    setDegradedSeg((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    setNotice("A walk could not keep up with scrubbing, so it is shown as a still cross-fade.");
  };
  const filmVisible = playable && filmReady && !dissolveMode;
  // the one quiet line while a walk has no film (never shown while the file list is still being checked, and never a spinner)
  const caption = avail !== null && span.kind === "walk" && !playable ? STILL_WALK_NOTE : "";
  const title = railTitle(span, place);
  const heading = span.kind === "walk" ? `Walking to ${place}` : place;

  // the Tour2 panorama's stop (jump) is the handover; the film is shown only over a playable walk (after its first picture)
  if (!active || released) return <div ref={rootRef} className="walk-root" data-walk-zone="released" hidden data-testid="walk-root" />;
  return (
    <div ref={rootRef} className="walk-root" data-walk-zone={span.kind === "stop" ? "start" : "walk"} data-walk-mode={dissolveMode ? "dissolve" : "native"}
      data-walk-journey={loaded.id} data-walk-chapter={cur.id} data-walk-span={span.kind} data-testid="walk-root">
      {!dissolveMode && (
        <div ref={scrollRef} className="walk-scroll" onScroll={onScroll} onWheel={() => cancelTravelRef.current()} data-testid="walk-scroll" onPointerDown={onPtrDown} onPointerMove={onPtrMove}
          onPointerUp={onPtrUp} onPointerCancel={onPtrUp} style={{ touchAction: "none", pointerEvents: "auto" }}>
          <div className="walk-track" style={{ height: `${screens * 100}%`, ["--walk-n" as string]: screens }}>
            <div className="walk-sticky">
              <div className="walk-film" style={{ opacity: filmVisible ? 1 : 0, transitionDuration: `${FADE_MS / 2}ms` }} data-walk-film={filmVisible ? "on" : "off"}>
                {avail !== null && anyPlayable && (
                  <ScrubLayer className="walk-stage" segments={playSegs} segmentIndex={lastSeg.current} progress={() => progRef.current} mode="native"
                    tier={tier} gop="g12" active onDegrade={onDegrade} onFirstFrame={() => setFilmReady(true)} />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <h2 ref={headingRef} tabIndex={-1} className="sr-only" data-testid="walk-heading">{heading}</h2>
      <div className="walk-scrim" aria-hidden="true" />
      <nav className="walk-rail" aria-label="Chapters" data-testid="walk-chapters">
        <div className="walk-rail-top">
          {chapter > 0 ? (
            <button type="button" className="walk-btn walk-rail-step walk-rail-back" onClick={onBack} data-testid="walk-back" aria-label={`Back to ${chapters[chapter - 1]!.label}`}>
              <span className="walk-step-long">{`Back to ${chapters[chapter - 1]!.label}`}</span><span className="walk-step-short">Back</span>
            </button>
          ) : <span className="walk-rail-step" aria-hidden="true" />}
          <p className="walk-rail-now"><span className="walk-rail-label" data-testid="walk-rail-label">{title}</span>
            <span className="walk-rail-count">{`${chapter + 1} of ${chapters.length}`}</span></p>
          {nc !== null ? (
            <button type="button" className="walk-btn walk-btn-primary walk-rail-step walk-rail-next" onClick={onNext} data-testid="walk-next">{`Next room: ${chapters[nc]!.label}`}</button>
          ) : <span className="walk-rail-step" aria-hidden="true" />}
        </div>
        {/* the caption slot: reserved one line, so the rail does not move when a still walk starts or ends */}
        <p className="walk-slot-note" data-testid="walk-caption" aria-hidden={caption ? undefined : true}>{caption}</p>
        <div className="walk-rail-line">
          <span className="walk-rail-rule" aria-hidden="true" />
          <span className="walk-rail-fill" aria-hidden="true" style={{ width: `${railPosition(chapters, p) * 100}%` }} />
          {chapters.map((c, i) => {
            const edge = i === 0 ? " is-start" : i === chapters.length - 1 ? " is-end" : "";
            return (
              <button key={c.id} type="button" className="walk-tick" data-testid="walk-chapter" data-chapter={c.id}
                aria-current={i === chapter ? "step" : undefined} style={{ left: `${tickPosition(i, chapters.length) * 100}%` }}
                onClick={() => { userFocus.current = true; gotoChapter(i); }}
                onPointerEnter={() => setHot(i)} onPointerLeave={() => setHot((h) => (h === i ? null : h))}
                onFocus={() => setHot(i)} onBlur={() => setHot((h) => (h === i ? null : h))}>
                <span className="walk-tick-mark" aria-hidden="true" />
                <span className="sr-only">{c.label}</span>
                {hot === i && <span className={`walk-tick-bubble${edge}`} aria-hidden="true">{c.label}</span>}
              </button>
            );
          })}
        </div>
      </nav>
      {debug && notice && <p className="walk-notice-debug" data-testid="walk-notice">{notice}</p>}
      <div className="sr-only" aria-live="polite" data-testid="walk-live">{announce}</div>
    </div>
  );
}
