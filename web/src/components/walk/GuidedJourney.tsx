"use client";
// P7-D5: the guided journey on the pilot route (simplex S3 -> S9), behind ?p7walk=1. Mounted by Tour2View over the panorama stage.
// Scroll: a tall track with a sticky stage (native scroll position is the input; no wheel or touch interception while walking).
// Stops: the first and last 8 % of the track show the Tour2 panorama at the node heading; the walk shows the D4 scrub player.
// Fallbacks: scrub (native seek) -> swipe-to-walk (player's own ladder) -> dissolve between the two stops (labelled).
// Reduced motion: no track and no scrubbing; the two stops are shown with a labelled dissolve.
import { useEffect, useRef, useState } from "react";
import ScrubLayer from "@/components/walk/ScrubLayer";
import JourneyScroll from "@/components/walk/JourneyScroll";
import type { LoadedJourney } from "@/lib/walk/journey";
import { PILOT_MANIFEST } from "@/components/walk/pilotManifest";
import { setWalkProgress } from "@/components/walk/progressStore";
import { chooseTier, type Degradation, type FrameMode } from "@/lib/walk/modes";
import { formatMetrics, probeEnv, type MetricsState } from "@/lib/walk/metrics";
import {
  announceFor, captionFor, fadeZoneForKey, headingFor, JOURNEY_MODES, nextLineFor, nextScrollProgress, PILOT, readJourneyConfig,
  flingDistance, FLING_MS, gestureAxis, stopHeading, stopNode, walkProgressOf, zoneForNode, zoneWithHysteresis, type JourneyMode, type Zone,
} from "@/components/walk/journeyLogic";
import "@/components/walk/walk.css";

/** What the journey needs from the Tour2 panorama. Tour2View implements it on its engine. */
export interface PanoPort {
  /** The node the panorama shows (null before it is known). */
  node: string | null;
  /** True when that node's panorama is loaded and not gliding (the stage can show it). */
  ready: boolean;
  /** Instant move to a stop at a heading and pitch; the camera field matches the film. */
  jump(id: string, lon: number, lat: number, camFov: number): void;
  /** A real Tour2 walk (a link). */
  walkTo(id: string): void;
  /** A 0.35 s cross-fade between two panoramas (labelled as a dissolve by the caption). */
  fadeTo(id: string): void;
  /** Turns the look to a heading at the current pitch, without moving the node (the journey's stop handover). Optional: the pilot does not use it. */
  look?(lon: number): void;
}

export interface GuidedJourneyProps {
  /** Pilot home only, and only with ?p7walk=1 (Tour2View decides). */
  active: boolean;
  pano: PanoPort;
  /** Reports the zone (for Tour2View to hide the panorama's own markers and Next line while the walk owns the stage). */
  onZone?: (z: Zone | "released") => void;
  /** The panorama's own pointer handlers: a drag at a stop looks around (Tour2View passes its drag handlers). */
  stagePointer?: StagePointer;
}

type PointerLike = React.PointerEvent<HTMLElement>;
export interface StagePointer {
  down(ev: PointerLike): void;
  move(ev: PointerLike): void;
  up(ev: PointerLike): void;
}

const TRACK_N = 5.2;   // the track is this many screens tall; the sticky stage is one screen (walk.css reads --walk-n)
const FADE_MS = 350;

function PilotJourney({ active, pano, onZone, stagePointer }: GuidedJourneyProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const zoneRef = useRef<Zone>("start");
  const pRef = useRef(0);
  const walkPRef = useRef(0);
  const [cfg, setCfg] = useState(() => readJourneyConfig(""));
  const [mode, setMode] = useState<JourneyMode>("native");
  const [zone, setZone] = useState<Zone>("start");
  const [released, setReleased] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [metrics, setMetrics] = useState<MetricsState | null>(null);
  const [notice, setNotice] = useState("");
  const [userMoved, setUserMoved] = useState(false);
  // The clip's first picture is on screen (ScrubLayer reports it). Until then the walk shows the panorama still at the stop.
  const [filmReady, setFilmReady] = useState(false);
  const panoRef = useRef(pano);
  panoRef.current = pano;
  const modeRef = useRef<JourneyMode>("native");
  modeRef.current = mode;
  const releasedRef = useRef(false);
  releasedRef.current = released;
  const tier = chooseTier(null, probeEnv().saveData);

  // Config from the URL and the reduced-motion preference, read after mount (the server render and the first client render match).
  useEffect(() => {
    const c = readJourneyConfig(window.location.search);
    setCfg(c);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    setMode(reduced ? "dissolve" : c.mode);
    if (reduced) setNotice("Reduced motion is on: the walk is shown as a dissolve between the two stops.");
  }, []);

  // Tell the host the starting zone once the journey is active (the host hides the panorama's own markers during the walk).
  useEffect(() => {
    if (active) onZone?.(zoneRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // ---- scroll position: the single source of truth while the walk owns the stage ------------------------------
  const maxScroll = () => {
    const el = scrollRef.current;
    return el ? Math.max(0, el.scrollHeight - el.clientHeight) : 0;
  };
  const scrollToProgress = (p: number) => {
    const el = scrollRef.current;
    if (el) el.scrollTop = p * maxScroll();
  };

  const applyProgress = (p: number) => {
    pRef.current = p;
    const z = zoneWithHysteresis(zoneRef.current, p);
    walkPRef.current = walkProgressOf(p);
    setWalkProgress(releasedRef.current ? null : walkPRef.current);
    if (z !== zoneRef.current) {
      zoneRef.current = z;
      setZone(z);
      onZone?.(z);
    }
  };

  const onScroll = () => {
    if (mode === "dissolve") return;
    const m = maxScroll();
    applyProgress(m > 0 ? (scrollRef.current?.scrollTop ?? 0) / m : 0);
  };

  // Mode changes (switch in the overlay, reduced motion): the track is rebuilt, so put the scroll back on the zone.
  useEffect(() => {
    if (!active || mode === "dissolve") return;
    const el = scrollRef.current;
    if (!el) return;
    scrollToProgress(zoneRef.current === "end" ? 1 : zoneRef.current === "start" ? 0 : pRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, active]);

  // Resize or rotate mid-walk: the track height changes, so the same scrollTop is a different place. Keep the walk where it was
  // (walk audit A4): re-apply the current progress after every size change.
  useEffect(() => {
    const el = scrollRef.current;
    if (!active || !el || typeof ResizeObserver === "undefined") return;
    let lastH = el.clientHeight;
    const ro = new ResizeObserver(() => {
      if (el.clientHeight === lastH) return;
      lastH = el.clientHeight;
      if (modeRef.current !== "dissolve" && !releasedRef.current) scrollToProgress(pRef.current);
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode]);

  // ---- handover: a stop shows the panorama at the node heading; the walk shows the film --------------------------
  const firstZone = useRef(true);
  const skipHandover = useRef(false);
  const enteredRef = useRef(false);
  useEffect(() => {
    if (!active || released) return;
    if (firstZone.current) { firstZone.current = false; return; }   // mount: the sync effect below moves the panorama if it must
    if (zone === "walk") return;
    if (skipHandover.current) { skipHandover.current = false; return; }
    const target = stopNode(zone);
    const lon = stopHeading(zone);
    if (mode === "dissolve") {
      if (panoRef.current.node !== target) panoRef.current.fadeTo(target);
    } else {
      panoRef.current.jump(target, lon, PILOT.pitch, PILOT.camFov);
    }
    setAnnounce(announceFor(zone, mode));
    if (userMoved) headingRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone, active, released]);

  // Walk away (scroll or key) to the walk zone: the announcement and the focus of the walk.
  useEffect(() => {
    if (zone === "walk" && userMoved && active) setAnnounce(announceFor("walk", mode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone]);

  // The panorama moved elsewhere (a Rooms or room link): the journey follows it when it is one of the two stops, or steps aside.
  useEffect(() => {
    if (!active || pano.node === null) return;
    const z = zoneForNode(pano.node);
    if (z === null) {
      // the walkthrough opens on S2 (its entry node); the guided journey begins at its first stop instead
      if (!enteredRef.current) { enteredRef.current = true; panoRef.current.jump(PILOT.from, stopHeading("start"), PILOT.pitch, PILOT.camFov); return; }
      if (!releasedRef.current) { setReleased(true); onZone?.("released"); setWalkProgress(null); }
      return;
    }
    enteredRef.current = true;
    if (releasedRef.current) { setReleased(false); }
    if (zoneRef.current !== z) {
      zoneRef.current = z;
      skipHandover.current = true;   // the panorama is already at this stop: no second jump
      setZone(z);
      onZone?.(z);
      scrollToProgress(z === "end" ? 1 : 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pano.node, active]);

  // ---- keyboard: the window listener runs only while focus is in the tour, and never inside a form field ----------
  useEffect(() => {
    if (!active) return;
    const onKey = (ev: KeyboardEvent) => {
      if (releasedRef.current || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const sec = rootRef.current?.parentElement;
      const inTour = !document.activeElement || document.activeElement === document.body || (!!sec && sec.contains(document.activeElement));
      if (!inTour) return;
      if (modeRef.current === "dissolve") {
        const z = fadeZoneForKey(ev.key);
        if (!z) return;
        ev.preventDefault();
        setUserMoved(true);
        if (z !== zoneRef.current) { zoneRef.current = z; setZone(z); onZone?.(z); }
        return;
      }
      const np = nextScrollProgress(ev.key, pRef.current, zoneRef.current);
      if (np === null) return;
      ev.preventDefault();
      setUserMoved(true);
      scrollToProgress(np);
      applyProgress(np);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // ---- pointer and touch on the track: native wheel and scrollbar stay native (nothing is intercepted, no preventDefault on
  // wheel). Touch and mouse drags are handled here: a vertical gesture scrolls the track with a clamped fling; at a stop a
  // horizontal drag goes to the panorama (its own drag handlers). See gestureAxis and flingDistance (journeyLogic.ts).
  const gesture = useRef<{ id: number; x0: number; y0: number; top0: number; axis: "v" | "h" | null; startEv: PointerLike | null;
    samples: { y: number; t: number }[] } | null>(null);
  const flingRaf = useRef(0);
  const cancelFling = () => { if (flingRaf.current) { cancelAnimationFrame(flingRaf.current); flingRaf.current = 0; } };
  const animateTo = (target: number, ms: number) => {
    cancelFling();
    const el = scrollRef.current;
    if (!el) return;
    const from = el.scrollTop; const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      el.scrollTop = from + (target - from) * (1 - Math.pow(1 - k, 3));
      if (k < 1) flingRaf.current = requestAnimationFrame(step); else flingRaf.current = 0;
    };
    flingRaf.current = requestAnimationFrame(step);
  };
  const withTarget = (ev: PointerLike) => ({ ...ev, clientX: ev.clientX, clientY: ev.clientY, pointerId: ev.pointerId,
    currentTarget: scrollRef.current ?? ev.currentTarget }) as unknown as PointerLike;
  const onPtrDown = (ev: PointerLike) => {
    if (released || mode === "dissolve") return;
    cancelFling();
    setUserMoved(true);
    const el = scrollRef.current;
    if (!el) return;
    gesture.current = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, top0: el.scrollTop, axis: null, startEv: ev, samples: [{ y: ev.clientY, t: performance.now() }] };
    if (zoneRef.current === "walk") { gesture.current.axis = "v"; return; }
    if (ev.pointerType !== "touch" && stagePointer) { gesture.current.axis = "h"; stagePointer.down(withTarget(ev)); }
    el.setPointerCapture?.(ev.pointerId);
  };
  const onPtrMove = (ev: PointerLike) => {
    const g = gesture.current; const el = scrollRef.current;
    if (!g || !el || ev.pointerId !== g.id) return;
    const dx = ev.clientX - g.x0, dy = ev.clientY - g.y0;
    if (g.axis === null) {
      g.axis = gestureAxis(dx, dy, zoneRef.current);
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
    if (g.axis === null && stagePointer && zoneRef.current !== "walk" && g.startEv) {
      // a tap at a stop: press and release the panorama (its own click handling)
      stagePointer.down(withTarget(g.startEv)); stagePointer.up(withTarget(ev));
      return;
    }
    if (g.axis !== "v" || g.samples.length < 2 || ev.type === "pointercancel") return;
    // momentum: release speed over the last samples (px per ms), clamped to one beat of the track
    const a = g.samples[0]!, b = g.samples[g.samples.length - 1]!;
    const dtMs = Math.max(1, b.t - a.t);
    const v = -(b.y - a.y) / dtMs;   // dragging up (negative dy) scrolls the track down
    const cur = el.scrollTop;
    const target = Math.max(0, Math.min(maxScroll(), cur + flingDistance(v, maxScroll())));
    if (Math.abs(target - cur) > 1) animateTo(target, FLING_MS);
  };

  // ---- the next line and the buttons (no scrolling needed) --------------------------------------------------------
  const next = nextLineFor(zone);
  const onNext = () => {
    setUserMoved(true);
    if (next.target === "walk") {
      if (mode === "dissolve") { zoneRef.current = "end"; setZone("end"); onZone?.("end"); }
      else {
        const el = scrollRef.current;
        if (el) el.scrollTo({ top: maxScroll(), behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }
    } else {
      if (PILOT.nextId) panoRef.current.walkTo(PILOT.nextId);
    }
  };
  const onBack = () => {
    setUserMoved(true);
    if (mode === "dissolve") { zoneRef.current = "start"; setZone("start"); onZone?.("start"); }
    else scrollToProgress(0);
  };

  // The scrub player reports degradation; the journey shows the dissolve (labelled) instead of a stuck frame.
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;
  const onDegrade = (d: Degradation) => {
    if (d.to === "dissolve") {
      setMode("dissolve");
      setNotice("This device could not keep up with scrubbing, so the walk is shown as a dissolve between the stops.");
    } else if (cfgRef.current.metrics) {
      // A step to swipe changes how the picture is decoded, not what it shows: buyers get no notice (walk audit A2).
      setNotice(`Scrubbing stepped down to ${d.to}: ${d.reason}`);
    }
  };


  // The film shows at a stop only until the panorama is on screen; then the panorama shows.
  const stopNow = zone === "walk" ? null : stopNode(zone);
  const panoShowsStop = stopNow !== null && pano.node === stopNow && pano.ready;
  const filmVisible = filmReady && (zone === "walk" || !panoShowsStop);

  if (!active) return null;
  const scrubOn = mode !== "dissolve";
  return (
    <div ref={rootRef} className="walk-root" data-walk-zone={released ? "released" : zone} data-walk-mode={mode} hidden={released}
      data-testid="walk-root">
      {scrubOn && (
        <div ref={scrollRef} className="walk-scroll" onScroll={onScroll} data-testid="walk-scroll"
          onPointerDown={onPtrDown} onPointerMove={onPtrMove} onPointerUp={onPtrUp} onPointerCancel={onPtrUp}
          style={{ touchAction: "none", pointerEvents: "auto" }}>
          <div className="walk-track" style={{ height: `${TRACK_N * 100}%`, ["--walk-n" as string]: TRACK_N }}>
            <div className="walk-sticky">
              <div className="walk-film" style={{ opacity: filmVisible ? 1 : 0, transitionDuration: `${FADE_MS / 2}ms` }}>
                <ScrubLayer
                  className="walk-stage"
                  segments={PILOT_MANIFEST.segments}
                  segmentIndex={0}
                  progress={() => walkPRef.current}
                  mode={mode as FrameMode}
                  tier={tier}
                  gop="g12"
                  active={active && !released}
                  onDegrade={onDegrade}
                  onFirstFrame={() => setFilmReady(true)}
                  onHealth={(m) => { if (cfg.metrics) setMetrics(m); }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
      {/* The stage heading is for screen readers and focus only (the context line shows the room). The caption shows only in
          dissolve mode, where the walk is not played and must say so. The one visible control is the Next cue. */}
      <h2 ref={headingRef} tabIndex={-1} className="sr-only" data-testid="walk-heading">{headingFor(zone)}</h2>
      {(captionFor(zone, mode) || notice) && (
        <div className="walk-caption" data-testid="walk-caption">
          {captionFor(zone, mode) && <p className="walk-note">{captionFor(zone, mode)}</p>}
          {notice && <p className="walk-notice" role="note">{notice}</p>}
        </div>
      )}
      <nav className="walk-next" aria-label="Walkthrough steps">
        {mode === "dissolve" && zone === "end" ? (
          <button type="button" className="walk-btn" onClick={onBack} data-testid="walk-back">{`Back to ${PILOT.fromName}`}</button>
        ) : null}
        {next.label && <button type="button" className="walk-btn walk-btn-primary" onClick={onNext} data-testid="walk-next">{next.label}</button>}
      </nav>
      <div className="sr-only" aria-live="polite" data-testid="walk-live">{announce}</div>
      {cfg.metrics && (
        <div className="walk-metrics" data-testid="walk-metrics">
          <div className="walk-modes" role="group" aria-label="Scrub mode">
            {JOURNEY_MODES.map((m) => (
              <button key={m} type="button" className="walk-btn" aria-pressed={mode === m} onClick={() => setMode(m)}>{m}</button>
            ))}
          </div>
          <pre>{metrics ? formatMetrics(metrics, cfg.device) : `mode ${mode}, device ${cfg.device}: no samples yet`}</pre>
        </div>
      )}
    </div>
  );
}

/**
 * The journey the page shows. With a `journey` (walk-<home>.json) it is the multi-beat track (JourneyScroll); without one it is the pilot
 * route exactly as it was (PilotJourney, one segment, the S3 -> S9 walk).
 */
export interface GuidedJourneyRouteProps extends GuidedJourneyProps {
  journey?: LoadedJourney | null;
  /** The journey only: the room on screen (null when the journey steps aside). The host's breadcrumb follows it. */
  onPlace?: (room: string | null) => void;
}
export default function GuidedJourney({ journey, onPlace, ...rest }: GuidedJourneyRouteProps) {
  if (journey) return <JourneyScroll loaded={journey} active={rest.active} pano={rest.pano} onZone={rest.onZone} stagePointer={rest.stagePointer} onPlace={onPlace} />;
  return <PilotJourney {...rest} />;
}
