"use client";

import { walkEnabled } from "@/lib/walk/walkDefault";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import PlanDrawing, { fmtSize, usePlan, type PlanKey } from "@/components/plan/PlanDrawing";
import type { UnitInfo } from "@/lib/data/register";
import { compassWords, tourFor } from "@/lib/data/rules";
import { loadTour2, type HomeKind } from "@/lib/tour2/data";
import { Tour2Engine, type EngineState } from "@/lib/tour2/engine";
import { floorMarkerLocal, hotspotLat, markerOrder, toThree, viewCone, type V3 } from "@/lib/tour2/geometry";
import { isStairLink, levelCount, nearestOnLevel, levelIndex, nodesOnLevel } from "@/lib/tour2/levels";
import { entryNodeId, nodeById, resolveNode, roomRows, urlId, type Tour, type TourNode } from "@/lib/tour2/model";
// --- WP-U3 --- (walkthrough names, notes and the context bar's store; see names.ts and chrome.ts)
import { CHOOSE_ROOM_LABEL, EVENING_LOADING, POSITIONS, ROOM_LOAD_FAILED, WALK_EXIT_LABEL, nodeLabel, notShownNames, roomNoteText, stairLabel } from "@/lib/tour2/names";
import { setWalkChrome } from "@/lib/tour2/chrome";
// --- P7-D5 --- guided journey (pilot route, ?p7walk=1): the scroll walk over the S3 -> S9 film, behind its own flag
import GuidedJourney, { type PanoPort } from "@/components/walk/GuidedJourney";
import { useWalkJourney } from "@/components/walk/useWalkJourney";
import type { Zone } from "@/components/walk/journeyLogic";
// --- /WP-U3 ---
import { buildShell, planProxy, type Shell } from "@/lib/tour2/shell";
// --- debug:transitions start (WP-01) ---
import { DEBUG_TRANSITIONS, dbgClear, dbgEvents } from "@/lib/debug/transitions";
// --- debug:transitions end (WP-01) ---
import "./tour2.css";

/*
 * Walkthrough v2 (view=tour&room=<node>): a persistent three.js viewer over the pre-rendered panoramas of the representative home (simplex or
 * duplex). The dollhouse opens the walkthrough (no room). Walk markers glide to the next node on the same level; stair markers climb (a clip
 * when the link has one, otherwise a dissolve); the Lower/Upper chips jump to the nearest node of that level. The plan minimap shows the level's
 * plan and where the camera is. The N5 walkthrough (TourView) stays behind `?tour=n5`.
 */

interface Props {
  u: UnitInfo; room: string | null; onRoom: (id: string | null) => void; onClose: () => void;
  /** the exit's label (it names where the exit goes: the home or the plan) */
  exitLabel?: string;
  /** P7-E1: the home -> walkthrough bridge holds the walkthrough hidden until its dissolve (undefined = no bridge). */
  bridging?: boolean;
  /** P7-E1: the walk flag as captured at page load (the selection sync rewrites the URL and drops flags, so the flag is passed down). */
  walk?: boolean;
  /** P7-E1: reports when the walkthrough is shown and settled on its first frame (the bridge dissolves in on this). */
  onReady?: (ready: boolean) => void;
}
interface Loaded { tour: Tour; shell: Shell | null; toSite: { dx: number; dy: number } | null; fadeLinks: Set<string> }

/** WP-T2: `nosampler` (read at load, like the debug flag): the walkthrough's per-frame debug sample is not recorded, so a timing run measures the viewer without it. */
const NO_SAMPLER = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("nosampler");
const isMobile = () => typeof window !== "undefined" && (window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 700);
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const IDLE: EngineState = { node: null, target: null, gliding: false, mode: "static", ready: false, level: null, clip: null, poster: null, light: "day", evening: false,
  waiting: false, unavailable: null };
const CLIP_TIMEOUT_MS = 15000;
const CLIP_FADE_MS = 350;   // the film's cross-fade in and out (CSS .tour2-clip transition)

export default function Tour2View({ u, room, onRoom, onClose, bridging, onReady, walk, exitLabel }: Props) {
  const kind: HomeKind = (tourFor(u) === "duplex" ? "duplex" : "simplex");
  useEffect(() => { setWalkFlag(Boolean(walk ?? walkEnabled(window.location.search))); }, [kind, walk]);
  const [data, setData] = useState<Loaded | null>(null);
  const [err, setErr] = useState(false);
  const [webgl, setWebgl] = useState(true);
  const [es, setEs] = useState<EngineState>(IDLE);
  // --- P7-E1 --- the bridge reports readiness when the first frame is shown and not gliding
  useEffect(() => { onReady?.(!!es.ready && !es.gliding && !!es.node); }, [es.ready, es.gliding, es.node, onReady]);
  // --- WP-U3 --- the dollhouse is no longer open on arrival (G-1): "Choose a room" opens it. `note` belongs to the room it was made for.
  const [dhOpen, setDhOpen] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);   // WP-M: phone room list toggle (desktop ignores it)
  const [note, setNote] = useState<{ key: string | null; text: string } | null>(null);
  // --- /WP-U3 ---
  const [leaving, setLeaving] = useState<string | null>(null);
  const [mobile] = useState(() => isMobile());
  // --- P7-D5 --- the pilot walk is on only for the simplex home and with ?p7walk=1 (read after mount: no server/client mismatch)
  const [walkFlag, setWalkFlag] = useState(false);
  // P8-J2: the journey of this home (walk-<home>.json `journey`). With one, the guided journey runs on it; the simplex pilot route runs
  // as before when there is none (or the file cannot be read); a duplex home walks only with a journey.
  const journeyState = useWalkJourney(kind, data?.tour ?? null);
  const walkOn = walkFlag && (journeyState.status === "ready" || (kind === "simplex" && journeyState.status !== "loading"));
  const [walkZone, setWalkZone] = useState<Zone | "released" | null>(null);
  // P8-J: the room the journey shows (its title and its walk's destination); the breadcrumb follows it, not the engine's held node
  const [journeyPlace, setJourneyPlace] = useState<string | null>(null);

  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Tour2Engine | null>(null);
  const coneRef = useRef<SVGPathElement>(null);
  const markerEls = useRef(new Map<string, HTMLButtonElement>());
  const markerPos = useRef(new Map<string, THREE.Vector3>());
  const blockRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLElement>(null);   // WP-U3: the Next line hides the markers under it, as the panel does
  const curRef = useRef<TourNode | null>(null);
  const lastLon = useRef(NaN);
  const lastRequested = useRef<string | null>(null);
  const prevRoom = useRef<string | null | undefined>(undefined);
  const walkRef = useRef<(id: string) => void>(() => {});
  const dhRef = useRef(dhOpen);
  dhRef.current = dhOpen;

  // ---- data
  useEffect(() => {
    let live = true;
    loadTour2(kind)
      .then(({ tour, shell, toSite }) => {
        if (!live) return;
        // a door that is shut in the render keeps its wall solid in the proxy (a link that really crosses it still gets a synthetic opening in planProxy)
        const plan = shell ? planProxy(tour, shell.doors.filter((d) => !d.closed)) : null;
        // links the data marks walk:"cut" cross-fade like third-room links
        const fade = new Set(plan?.fade ?? []);
        for (const n of tour.nodes) for (const l of n.links ?? []) if (l.walk === "cut") fade.add(`${n.id}>${l.to}`);
        const built = shell ? buildShell(tour, { doors: plan!.doors, voids: shell.voids, stairs: shell.stairs }) : null;
        setData({ tour, shell: built, toSite, fadeLinks: fade });
      })
      .catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [kind]);

  const tour = data?.tour ?? null;
  const levels = tour ? levelCount(tour) : 1;
  const cur: TourNode | null = useMemo(() => (tour && es.node ? nodeById(tour, es.node) ?? null : null), [tour, es.node]);
  // Sprint 1 (D): the first room of a visit is named for a moment, so the opening frame reads as an arrival and not as a still; later rooms already have their label
  const [arrCap, setArrCap] = useState<string | null>(null);
  const capDone = useRef(false);
  useEffect(() => {
    if (!es.ready || !cur || capDone.current) return;
    capDone.current = true; setArrCap(cur.name);
    window.setTimeout(() => setArrCap(null), 2800);
  }, [es.ready, cur]);
  const active: TourNode | null = useMemo(() => {
    const id = es.target ?? es.node;
    return tour && id ? nodeById(tour, id) ?? null : null;
  }, [tour, es.target, es.node]);
  curRef.current = cur;
  const curLevel = cur ? levelIndex(cur.level) : 0;
  // --- WP-U3 --- "Lower level · floor 16" / "Upper level · floor 17" (the unit's floors, lowest first)
  const levelLabel = (l: number) => `${l === 0 ? "Lower level" : "Upper level"}${[...u.levels].sort((a, b) => a - b)[l] !== undefined ? ` · floor ${[...u.levels].sort((a, b) => a - b)[l]}` : ""}`;

  // ---- the engine: one per mount (StrictMode mounts twice: each mount creates and disposes its own)
  useEffect(() => {
    if (!data || !host.current) return;
    let e: Tour2Engine;
    try {
      const search = new URLSearchParams(window.location.search);
      const probe = search.has("probe");   // test builds only: keeps the landing frames
      e = new Tour2Engine(host.current, data.tour, data.shell, { mobile, reducedMotion, onState: (s) => setEs(s), fadeLinks: data.fadeLinks, probe });
      // `light=evening` in the URL starts in the evening (before the first jump, so the first node is the evening one)
      if (search.get("light") === "evening") e.setLight("evening");
    } catch {
      setWebgl(false);
      return;
    }
    engine.current = e;
    prevRoom.current = undefined;   // a new engine takes the room from the URL once
    e.onFrame = () => placeFrame(e, data);
    const ro = new ResizeObserver(() => e.resize());
    if (host.current) ro.observe(host.current);
    const w = window as unknown as { __tour2?: unknown };
    // --- debug:transitions start (WP-01): per-frame camera samples, only with ?debug=transitions; the hook is not created otherwise ---
    if (DEBUG_TRANSITIONS) {
      const samples: Record<string, unknown>[] = [];
      e.onFrame = () => {
        if (!NO_SAMPLER) {
          const i = e.debugInfo();
          const v = e.viewState();
          samples.push({ t: performance.now(), cam: i.cam, lon: v.lon, lat: v.lat, fov: v.fov, walkKind: i.walkKind, walkTarget: i.walkTarget,
            walkStart: i.walkStart, walkDur: i.walkDur, pendingId: i.pendingId, cur: e.current(), target: e.target(), gliding: e.gliding() });
          if (samples.length > 20000) samples.splice(0, samples.length - 20000);
        }
        placeFrame(e, data);
      };
      w.__tour2 = { walk: (id: string) => walkRef.current(id), jump: (id: string) => e.jump(id, undefined, "debug-hook"), capture: () => e.capture(), stats: () => e.stats(),
        frameTimes: () => e.frameTimes(), frameCpuMs: () => e.frameCpuMs(), landingMs: () => e.landingMs(), probeFrames: () => e.probeFrames(), current: () => e.current(), target: () => e.target(),
        gliding: () => e.gliding(), view: () => e.viewState(), clip: () => e.clip(), light: () => e.stats().light ?? null,
        markers: () => Array.from(markerEls.current.entries()).map(([id, el]) => ({ id, edge: el.dataset.edge, shown: el.dataset.shown, angle: el.dataset.angle, tf: el.style.transform, op: el.style.opacity })),
        debugInfo: () => e.debugInfo(), dump: () => ({ samples: samples.slice(), events: dbgEvents(), info: e.debugInfo() }), clearDump: () => { samples.length = 0; dbgClear(); } };
    }
    // --- debug:transitions end (WP-01) ---
    return () => {
      ro.disconnect();
      e.onFrame = null;
      e.dispose();
      engine.current = null;
      if (w.__tour2) w.__tour2 = undefined;
    };
  }, [data, mobile]);

  // Marker world positions for the node the viewer is heading to (or at); the floor of its level.
  useEffect(() => {
    markerPos.current.clear();
    if (!active) return;
    const z = active.z ?? 0;
    for (const l of active.links) {
      const p = toThree([...floorMarkerLocal(active, l.lon, l.dist)] as [number, number, number]);
      markerPos.current.set(l.to, new THREE.Vector3(p[0], z, p[2]));
    }
  }, [active]);

  // Per frame (from the engine): marker screen positions, the minimap cone, phone labels. Refs only; no React state per frame.
  function placeFrame(e: Tour2Engine, d: Loaded) {
    const size = e.size();
    const cx = size.w / 2, cy = size.h / 2;
    const { lon } = e.viewState();
    const c = curRef.current;
    const cone = coneRef.current;
    if (cone && c && Math.abs(lon - lastLon.current) > 0.25) {
      lastLon.current = lon;
      const [x, y] = planPoint(c, d);
      cone.setAttribute("d", viewCone(x, y, lon));
    }
    const hostRect = host.current?.getBoundingClientRect();
    // --- WP-U3 --- on a phone the Next line and the note sit above the block (they do not hide markers; a marker drawn under them stays visible)
    const blockEls = Array.from(blockRef.current?.children ?? []).filter((el) => !(mobile && el.classList.contains("tour2-cover")));
    if (nextRef.current && !mobile) blockEls.push(nextRef.current);
    const blocks = blockEls.map((el) => el.getBoundingClientRect());
    const M = 36;
    const rows: { el: HTMLButtonElement; d: number; vis: boolean }[] = [];
    for (const [id, el] of markerEls.current) {
      const p = markerPos.current.get(id);
      if (!p) continue;
      const s = e.project(p);
      const inside = s.front && s.x > 0 && s.x < size.w && s.y > 0 && s.y < size.h;
      let x = s.x, y = s.y, edge = !inside;
      if (!s.front) {
        // behind the viewer: hidden (focus turns the view to it)
        el.style.opacity = "0"; el.style.pointerEvents = "none"; el.dataset.edge = "0"; el.dataset.shown = "0";
        el.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%)`;
        rows.push({ el, d: Infinity, vis: false });
        continue;
      }
      if (edge) {
        // direction from the centre to the marker, pushed to the inset edge of the stage
        let dx = s.x - cx, dy = s.y - cy;
        if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) { dx = 1; dy = 0; }
        const k = Math.min(dx ? (cx - M) / Math.abs(dx) : Infinity, dy ? (cy - M) / Math.abs(dy) : Infinity);
        x = cx + dx * k; y = cy + dy * k;
        el.dataset.angle = String(Math.atan2(dy, dx) * 180 / Math.PI);
      }
      let shown = true;
      if (hostRect) {
        const gx = hostRect.left + x, gy = hostRect.top + y;
        for (const b of blocks) if (gx > b.left - 18 && gx < b.right + 18 && gy > b.top - 18 && gy < b.bottom + 18) shown = false;
      }
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      el.dataset.x = x.toFixed(1); el.dataset.y = y.toFixed(1);
      el.style.opacity = shown ? "1" : "0";
      el.style.pointerEvents = shown ? "auto" : "none";
      el.dataset.edge = edge ? "1" : "0";
      el.dataset.shown = shown ? "1" : "0";
      rows.push({ el, d: Math.hypot(x - cx, y - cy), vis: shown && !edge });
    }
    // WP-X1 (FIX2-02, WM-16): a marker's name sits below its marker, or above it when that spot is taken; a name with no clear
    // spot is hidden (the marker stays, with its accessible name). Nearest to the centre is placed first. Phone: at most three names.
    const shownRows = rows.filter((r) => r.vis).sort((a, b) => a.d - b.d);
    const near = new Set(shownRows.slice(0, mobile ? 3 : shownRows.length).map((r) => r.el));
    const boxes: { l: number; r: number; t: number; b: number }[] = [];
    for (const r of rows) {
      r.el.dataset.label = mobile ? "off" : "on";
      if (r.el.dataset.label === "on") r.el.dataset.labelPos = "below";
    }
    for (const r of shownRows) {
      if (!near.has(r.el)) { r.el.dataset.label = "off"; continue; }
      const text = r.el.querySelector("span")?.textContent ?? "";
      const w = text.length * 7.6 + 18, h = 24;
      const x = Number(r.el.dataset.x ?? 0), y = Number(r.el.dataset.y ?? 0);
      const spots: [string, number][] = [["below", y + 24], ["above", y - 24 - h]];
      const hit = (t: number) => boxes.find((b) => x - w / 2 < b.r + 4 && x + w / 2 > b.l - 4 && t < b.b + 4 && t + h > b.t - 4);
      const pick = spots.find(([, t]) => !hit(t));
      if (!pick) { r.el.dataset.label = "off"; continue; }
      r.el.dataset.label = "on";
      r.el.dataset.labelPos = pick[0];
      boxes.push({ l: x - w / 2, r: x + w / 2, t: pick[1], b: pick[1] + h });
    }
  }

  // ---- URL state: the room is the node the viewer shows; old ids are rewritten; no room opens the dollhouse
  useEffect(() => {
    if (!tour) return;
    if (prevRoom.current === room) return;   // act only when the URL's room changes (the parent re-renders often)
    prevRoom.current = room;
    // --- WP-U3 --- "Step inside" (no room): the entry room, the dollhouse stays closed (G-1)
    if (room === null) { onRoom(urlId(entryNodeId(tour))); return; }
    const r = resolveNode(tour, room);
    // a room that is not shown (or not in this walkthrough) keeps its URL and says so; a valid alias is rewritten to its room (as before)
    setNote(r.note && r.id ? { key: room, text: roomNoteText(tour, r.note, r.room, nodeById(tour, r.id)!) } : null);
    if (!r.id) return;
    if (!r.note && !r.canonical) { onRoom(urlId(r.id)); return; }
    // --- /WP-U3 ---
    const e = engine.current;
    if (!e) return;
    if (r.id === e.current() || r.id === e.target()) return;
    // an outside change (back, forward, an edited URL) walks like any other room, so it never cuts (I-13). Only the first entry (no node
    // yet) is a jump. A room this engine is already heading to (pending or the walk's target) is left alone.
    if (e.current()) e.walkTo(r.id, { source: "url-sync" });
    else e.jump(r.id, undefined, "url-sync");
  }, [room, tour, onRoom, data]);

  // A room that could not be shown: the view stayed where it was, so the URL goes back to that room (it was set when the request was made).
  // Keyed on the failure only (onRoom comes from the parent on every render; depending on it would loop).
  const onRoomRef = useRef(onRoom);
  onRoomRef.current = onRoom;
  useEffect(() => {
    const here = curRef.current;
    if (es.unavailable && here && here.id !== es.unavailable) onRoomRef.current(urlId(here.id));
  }, [es.unavailable]);

  // --- WP-U3 --- the context bar's walkthrough part (room crumb, level switch, exit): published on every render, cleared on unmount
  useEffect(() => {
    setWalkChrome({
      // while the journey runs, its rail names the room (the title under the stage): the crumb keeps only the walkthrough, not the room twice
      room: walkOn && journeyPlace ? null : tour && cur ? nodeLabel(tour, cur) : null,
      levels: tour && cur && levels > 1 ? Array.from({ length: levels }, (_, l) => ({ label: levelLabel(l), pressed: l === curLevel, index: l })) : null,
      exitLabel: exitLabel ?? WALK_EXIT_LABEL,
      onLevel: (l) => goLevel(l),
      onStart: () => { if (tour) walkTo(entryNodeId(tour)); },
      onExit: () => onClose(),
    });
  });
  useEffect(() => () => setWalkChrome(null), []);
  // --- /WP-U3 ---

  // ---- walking: the viewer is the navigation authority; the URL follows it
  function walkTo(id: string) {
    const e = engine.current;
    if (!e) return;
    lastRequested.current = id;
    e.walkTo(id);
    onRoom(urlId(id));
  }
  walkRef.current = walkTo;
  // Focus on a marker that is out of view turns the view towards it (keyboard users reach every walk the same way)
  function turnTo(l: { lon: number; dist: number }, el: HTMLElement, eye: number, z: number) {
    // decide from the live projection, not from the data attributes (they are refreshed per frame and can be stale right after a landing)
    const e0 = engine.current, p0 = markerPos.current.get(el.dataset.to ?? "");
    if (e0 && p0) {
      e0.syncCamera();
      const s0 = e0.project(p0), sz = e0.size();
      // in the picture AND not under the block or the Next line (markers there are hidden: a focused marker nobody can see is not "in view")
      let covered = false;
      const hostRect = host.current?.getBoundingClientRect();
      if (hostRect) {
        const els = Array.from(blockRef.current?.children ?? []).filter((b) => !(mobile && b.classList.contains("tour2-cover")));
        if (nextRef.current && !mobile) els.push(nextRef.current);
        const gx = hostRect.left + s0.x, gy = hostRect.top + s0.y;
        for (const b of els) { const r = b.getBoundingClientRect(); if (gx > r.left - 18 && gx < r.right + 18 && gy > r.top - 18 && gy < r.bottom + 18) covered = true; }
      }
      if (s0.front && !covered && s0.x > 48 && s0.x < sz.w - 48 && s0.y > 48 && s0.y < sz.h - 48) return;
    } else if (el.dataset.shown === "1" && el.dataset.edge === "0") return;
    // look a little above the marker's floor point, so it clears the title block (the marker sits about 32 degrees below the horizon)
    const e = engine.current;
    if (e) e.setView(l.lon, Math.min(e.viewState().lat, hotspotLat(eye, l.dist) - 10));
    void z;
  }

  // ---- levels: a chip jumps to the nearest node of that level (no walk: the level changes without a travel)
  function goLevel(l: number) {
    if (!tour || !cur) return;
    const n = nearestOnLevel(tour, l, cur.xy);
    if (!n || n.id === cur.id) return;
    // a user jump between levels: a 0.35 s cross-fade (spec 3, I-08), never a glide or a film
    engine.current?.walkTo(n.id, { fade: true, source: "level-chip" });
    lastRequested.current = n.id;
    onRoom(urlId(n.id));
  }

  // ---- clip: the film of a stair link plays full-frame; it ends by landing on the target's static view (a fallback timer too)
  const clipRef = useRef<HTMLVideoElement>(null);
  // the film stays mounted for its fade-out after the walk has landed (the engine's clip state ends at the landing)
  const [clipSrc, setClipSrc] = useState<string | null>(null);
  const [clipPoster, setClipPoster] = useState<string | null>(null);
  const [clipOn, setClipOn] = useState(false);
  useEffect(() => {
    if (es.clip) {
      setClipSrc(es.clip); setClipPoster(es.poster);
      const r = window.requestAnimationFrame(() => setClipOn(true));
      return () => window.cancelAnimationFrame(r);
    }
    setClipOn(false);
    const t = window.setTimeout(() => setClipSrc(null), CLIP_FADE_MS);
    return () => window.clearTimeout(t);
  }, [es.clip, es.poster]);
  useEffect(() => {
    if (!es.clip) return;
    const t = window.setTimeout(() => engine.current?.finishClip(true, "clip-timeout"), CLIP_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [es.clip]);

  // ---- dollhouse: entry (fly into the dot) and overview
  function enter(id: string) {
    const e = engine.current;
    if (!e) return;
    lastRequested.current = id;
    setLeaving(id);
    const reduce = reducedMotion();
    void e.preload(id).catch(() => {}).finally(() => {
      if (engine.current !== e) return;
      e.jump(id, undefined, "dollhouse-enter");
      onRoom(urlId(id));
      window.setTimeout(() => { setLeaving(null); setDhOpen(false); }, reduce ? 200 : 800);
    });
  }
  function overview() { setLeaving(null); setDhOpen(true); }

  // Esc closes the dollhouse first (capture phase, so the page's Esc = back does not also run); O opens it. Only while this view is mounted.
  useEffect(() => {
    if (!tour) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented) return;
      const typing = (ev.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]");
      if (typing) return;
      // with no node yet there is nothing to close the dollhouse onto: Esc goes back to the plan, as before
      if (ev.key === "Escape" && dhRef.current && !leaving && curRef.current) {
        ev.stopImmediatePropagation(); ev.preventDefault();
        setDhOpen(false);
        return;
      }
      if ((ev.key === "o" || ev.key === "O") && !dhRef.current) { ev.preventDefault(); overview(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [tour, leaving]);

  // ---- input on the stage: drag and pinch look and zoom; arrows and WASD look; +/- zoom
  const drag = useRef<{ x: number; y: number; lon: number; lat: number } | null>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch0 = useRef(0);
  const fov0 = useRef(70);
  function onDown(ev: React.PointerEvent<HTMLDivElement>) {
    const e = engine.current; if (!e) return;
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    pts.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      pinch0.current = Math.hypot(a!.x - b!.x, a!.y - b!.y); fov0.current = e.viewState().fov; drag.current = null;
      return;
    }
    const v = e.viewState();
    drag.current = { x: ev.clientX, y: ev.clientY, lon: v.lon, lat: v.lat };
  }
  function onMove(ev: React.PointerEvent<HTMLDivElement>) {
    const e = engine.current; if (!e || !pts.current.has(ev.pointerId)) return;
    pts.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.current.size === 2 && pinch0.current) {
      const [a, b] = [...pts.current.values()];
      const want = Math.max(40, Math.min(95, fov0.current * pinch0.current / Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y))));
      e.zoom(want / e.viewState().fov);
      return;
    }
    if (!drag.current) return;
    const k = e.viewState().fov / Math.max(1, host.current?.clientHeight ?? 1);
    e.setView(drag.current.lon - (ev.clientX - drag.current.x) * k, drag.current.lat + (ev.clientY - drag.current.y) * k);
  }
  function onUp(ev: React.PointerEvent<HTMLDivElement>) {
    pts.current.delete(ev.pointerId);
    if (pts.current.size < 2) pinch0.current = 0;
    drag.current = null;
  }
  function onKeyLook(ev: React.KeyboardEvent<HTMLDivElement>) {
    const e = engine.current; if (!e) return;
    const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    const look: Record<string, [number, number]> = { ArrowLeft: [-5, 0], a: [-5, 0], ArrowRight: [5, 0], d: [5, 0], ArrowUp: [0, 4], w: [0, 4], ArrowDown: [0, -4], s: [0, -4] };
    const zoom: Record<string, number> = { "+": 0.95, "=": 0.95, "-": 1.05 };
    if (look[k]) { ev.preventDefault(); ev.stopPropagation(); e.look(look[k]![0], look[k]![1]); }
    else if (zoom[k]) { ev.preventDefault(); ev.stopPropagation(); e.zoom(zoom[k]!); }
  }

  // ---- minimap: the plan of the current level; node dots and the cone in its frame
  const planKey: PlanKey = kind === "duplex" ? (curLevel === 0 ? "duplex_lower" : "duplex_upper") : "simplex";
  const plan = usePlan(cur && tour ? planKey : null);
  const toPlan = useMemo(() => (plan && tour ? planOffset(tour, plan, data?.toSite ?? null, kind) : null), [plan, tour, data, kind]);
  function planPoint(n: TourNode, d: Loaded): [number, number] {
    void d;
    const off = toPlan ?? [0, 0];
    return [n.xy[0] + off[0], -(n.xy[1] + off[1])];
  }

  // --- P7-D5 --- the panorama as the guided journey sees it (the engine's own jump, glide and fade; no new engine behaviour)
  const walkBlocks = walkOn && walkZone !== null && walkZone !== "released";
  const panoPort: PanoPort = {
    node: es.node,
    ready: es.ready && !es.gliding,
    jump: (id, lon, lat, camFov) => {
      const e = engine.current;
      const h = host.current;
      if (!e || !h) return;
      e.jump(id, lon, "walk-stop");
      e.setView(lon, lat);
      // the engine's camera is 1.25 x view.fov in portrait; the film's vertical field is camFov on both shapes
      const portrait = h.clientWidth < h.clientHeight;
      e.zoom((portrait ? camFov / 1.25 : camFov) / e.viewState().fov);
      // the URL follows the stop, as walkTo does; the url-sync effect sees the engine already there and does not glide
      onRoom(urlId(id));
    },
    look: (lon) => { const e = engine.current; if (e) e.setView(lon, e.viewState().lat); },
    walkTo: (id) => walkTo(id),
    fadeTo: (id) => { engine.current?.walkTo(id, { fade: true, source: "walk-fade" }); onRoom(urlId(id)); },
  };
  // ---- render
  if (err) return <section className="tour" data-testid="tour"><p className="pano-msg">The walkthrough could not be loaded.</p></section>;
  if (!webgl) return <section className="tour" data-testid="tour"><p className="pano-msg">This view could not be shown on this device.</p></section>;
  // --- WP-U3 --- one room list (a row per room with viewpoints, buyer names), shared by the panel and the dollhouse
  const rows = tour ? roomRows(tour) : [];
  const shownRows = rows.filter((r) => levels === 1 || r.level === curLevel);
  const curRow = cur ? rows.find((r) => r.room.id === cur.room) : undefined;
  const curRoom = cur && tour ? tour.rooms.find((r) => r.id === cur.room) : undefined;
  const notShown = tour && cur ? notShownNames(tour, levels > 1 ? curLevel : 0, levels) : [];
  const corner = u.corners[0] ?? "SE";
  const dhNode = leaving && tour ? nodeById(tour, leaving) : null;
  // a stair that changes level says which way ("Stair · up to the upper level"); the landing on the same level is just "Stair"
  const linkLabel = (to: TourNode, via: string | null) => (isStairLink(active!, to, via) && levelIndex(to.level) !== levelIndex(active!.level)
    ? stairLabel(levelIndex(active!.level), levelIndex(to.level)) : nodeLabel(tour!, to));
  // --- /WP-U3 ---
  const markerLinks = active && tour ? markerOrder(active.links, active.look_lon) : [];
  const state = !cur || !es.ready ? "loading" : es.gliding ? "gliding" : "ready";
  return (
    <section className="tour tour2" role="region" aria-label="Walkthrough of a representative home" data-testid="tour" data-room={cur?.id ?? "overview"}
      style={bridging === undefined ? undefined : { opacity: bridging ? 0 : 1, pointerEvents: bridging ? "none" : undefined, transition: "opacity 300ms linear" }}
      data-state={state} data-mode={es.mode} data-engine="v2" data-home={kind} data-level={cur ? curLevel : undefined}>
      <div ref={host} className={`tour2-stage${es.ready && !dhOpen ? " is-shown" : ""}`} role="application" aria-roledescription="walkthrough"
        aria-label={`${cur?.name ?? "Walkthrough"}. Drag, or use the arrow keys to look around. Plus and minus zoom.`} tabIndex={0}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onWheel={walkBlocks ? undefined : (ev) => engine.current?.zoom(Math.exp(ev.deltaY * 0.001))} onKeyDown={onKeyLook} />
      {/* --- P7-D5 --- the scroll walk over the stage; the panorama shows at the two stops (the handover is the engine's jump) */}
      {walkOn && !bridging && <GuidedJourney active={!!tour} pano={panoPort} onZone={setWalkZone} onPlace={setJourneyPlace} journey={journeyState.status === "ready" ? journeyState.loaded : null}
        stagePointer={{ down: (ev) => onDown(ev as unknown as React.PointerEvent<HTMLDivElement>), move: (ev) => onMove(ev as unknown as React.PointerEvent<HTMLDivElement>),
          up: (ev) => onUp(ev as unknown as React.PointerEvent<HTMLDivElement>) }} />}
      {clipSrc && (
        <video ref={clipRef} key={clipSrc} className={`tour2-clip${clipOn ? " is-on" : ""}`} src={clipSrc} poster={clipPoster ?? undefined}
          autoPlay muted playsInline preload="auto" data-testid="stair-clip" data-clip-state={clipOn ? "on" : "off"}
          onEnded={() => engine.current?.finishClip(false)} onError={() => engine.current?.finishClip(true)} aria-hidden="true" />
      )}
      {/* --- WP-U3 --- stair films are indicative (decision G-4): labelled while they play */}
      {clipOn && <p className="tour2-clip-tag" data-testid="clip-tag">Indicative</p>}
      {/* --- P7-D5 --- the legacy left-side shade darkens the walk film: not drawn during the pilot walk */}
      <div className="tour-scrim" aria-hidden="true" style={walkOn ? { display: "none" } : undefined} />
      {arrCap && <p className="tour2-cap" aria-hidden="true" data-testid="arrival-caption">{arrCap}</p>}
      {!cur && !dhOpen && <p className="pano-msg">Loading the walkthrough…</p>}
      {/* R3B-01: the markers follow the engine's clip state, not the film's mount. The film fades out for CLIP_FADE_MS after the
          landing; the markers and the Next line are usable at once (the film has pointer-events: none). */}
      <div className="tour2-spots" hidden={dhOpen || es.clip !== null || walkBlocks}>
        {markerLinks.map((l) => {
          const to = tour!.nodes.find((n) => n.id === l.to)!;
          const stair = isStairLink(active!, to, l.via);
          // --- WP-U3 --- buyer names; a stair says which way it goes
          const label = linkLabel(to, l.via);
          return (
            <button key={l.to} ref={(el) => { if (el) markerEls.current.set(l.to, el); else markerEls.current.delete(l.to); }}
              className={`tour2-marker${stair ? " is-stair" : ""}`} aria-label={label.startsWith("Stair ·") ? label : `Walk to the ${label.toLowerCase()}`}
              data-to={l.to} data-label="on" data-stair={stair ? "1" : "0"}
              onFocus={(ev) => turnTo(l, ev.currentTarget, active!.eye, active!.z ?? 0)}
              onClick={(ev) => { ev.stopPropagation(); walkTo(l.to); }} onPointerDown={(ev) => ev.stopPropagation()}>
              <i aria-hidden="true">{stair ? (levelIndex(to.level) > levelIndex(active!.level) ? "▲" : "▼") : ""}</i><span aria-hidden="true">{label}</span>
            </button>
          );
        })}
      </div>
      {dhOpen && tour && (
        <div className={`tour2-dh${dhNode ? " is-leaving" : ""}`} data-testid="dollhouse" role="region" aria-label="Dollhouse: choose a room">
          <div className="tour2-dh-frame" style={dhNode ? { transformOrigin: `${tour.dollhouse.nodes[dhNode.id]![0] * 100}% ${tour.dollhouse.nodes[dhNode.id]![1] * 100}%` } : undefined}>
            <img src={`/${tour.dollhouse.image}`} alt="" width={tour.dollhouse.size[0]} height={tour.dollhouse.size[1]} />
            {/* the dots are pointer shortcuts only (on a phone two can overlap); the lists below are the accessible way to choose a room */}
            {tour.nodes.map((n) => {
              const p = tour.dollhouse.nodes[n.id];
              if (!p) return null;
              return (
                <button key={n.id} className="tour2-dh-dot" style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }} aria-hidden="true" tabIndex={-1}
                  data-node={n.id} onClick={() => enter(n.id)}>
                  <span>{n.name}</span>
                </button>
              );
            })}
          </div>
          {/* --- WP-U3 --- the same room list as the walkthrough's panel (one name per room) */}
          {Array.from({ length: levels }, (_, l) => (
            <nav key={l} className="tour2-dh-list" aria-label={levels > 1 ? `Choose a room, ${levelName(l, levels)}` : "Choose a room of the representative home"}>
              {levels > 1 && <span className="tour2-level">{levelName(l, levels)}</span>}
              {rows.filter((r) => levels === 1 || r.level === l).map((r) => (
                <button key={r.room.id} className="tour-room" data-node={r.nodes[0]!.id} onClick={() => enter(r.nodes[0]!.id)}>{r.name}</button>
              ))}
            </nav>
          ))}
          {cur && <button className="btn btn-ghost tour2-dh-close" onClick={() => setDhOpen(false)}>Back to the walkthrough</button>}
        </div>
      )}
      {/* the view could not be shown (the camera stayed where it was): styled with the walkthrough's message style (WP-U3) */}
      {es.unavailable && <p className="tour2-msg" role="status" data-testid="tour2-unavailable">{ROOM_LOAD_FAILED}</p>}
      {/* --- WP-U3 --- a room that is not shown says so; the URL keeps the room it was asked for */}
      {note && note.key === room && <p className="tour2-msg tour2-note" role="status" data-testid="room-note">{note.text}</p>}
      {es.waiting && !es.unavailable && <p className="tour2-msg" role="status" data-testid="tour2-waiting">Loading the view…</p>}
      <div ref={blockRef} className="tour-block" style={walkBlocks ? { display: "none" } : undefined}>{/* --- P7-D5 --- the plan and room list leave the walk (reachable from the rooms list in Menu, R-5) */}
        {/* --- WP-U3 --- which home, the room's buyer name, the printed size; the level switch is in the context bar */}
        <p className="ps-crumb">{`Representative ${kind === "duplex" ? "duplex" : "3 BHK"}, shown as ${u.id}\u2019s layout`}</p>
        <h2 className="ol-title">{tour && cur ? nodeLabel(tour, cur) : "The home"}</h2>
        {curRoom?.printed && <p className="tour-size">{fmtSize(curRoom.printed)} as printed on the plan</p>}
        {cur?.variants?.evening && (
          <nav className="tour2-light" aria-label="Light">
            {(["day", "evening"] as const).map((l) => {
              const off = l === "evening" && !es.evening;   // the evening tiles are still loading
              return (
                <button key={l} className={`tour-room${es.light === l ? " is-on" : ""}`} aria-pressed={es.light === l} data-light={l} disabled={off}
                  onClick={() => engine.current?.setLight(l)}>{l === "day" ? "Day" : "Evening"}</button>
              );
            })}
            {!es.evening && <span className="tour2-light-note" role="status">{EVENING_LOADING}</span>}
          </nav>
        )}
        {plan && cur && tour && (
          <div className="tour-map">
            <PlanDrawing plan={plan} corner="SE" labels={false} title={`Plan of the representative home, ${levelName(curLevel, levels).toLowerCase()}`} className="is-card" />
            <svg className="tour-dots" viewBox={mapBox(plan)} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
              {nodesOnLevel(tour, curLevel).map((n) => {
                const off = toPlan ?? [0, 0];
                return <circle key={n.id} cx={n.xy[0] + off[0]} cy={-(n.xy[1] + off[1])} r={n.id === cur.id ? 0.42 : 0.3} className={n.id === cur.id ? "is-on" : ""} />;
              })}
              <path ref={coneRef} className="tour-cone" d={viewCone(...planPoint(cur, data!), 0)} />
            </svg>
          </div>
        )}
        {/* --- WP-U3 --- one room list (buyer names; the current room is marked); the positions of a room with two viewpoints */}
        {/* WP-M (phone): the room list is behind a "Rooms" toggle, so the block keeps the stage and the viewpoint markers; desktop shows the list */}
        <button className="tour-rooms-toggle" aria-expanded={roomsOpen} aria-controls="tour-rooms-list" onClick={() => setRoomsOpen((o) => !o)}>Rooms</button>
        <nav id="tour-rooms-list" className={`tour-rooms${roomsOpen ? " is-open" : ""}`} aria-label="Rooms">
          {shownRows.map((r) => {
            const on = Boolean(curRow && r.room.id === curRow.room.id);
            return <button key={r.room.id} className={`tour-room${on ? " is-on" : ""}`} aria-current={on} onClick={() => walkTo(r.nodes[0]!.id)}>{r.name}</button>;
          })}
        </nav>
        {curRow && curRow.nodes.length > 1 && (
          <nav className="tour2-positions" aria-label={`Positions in the ${curRow.name.toLowerCase()}`}>
            {curRow.nodes.map((n) => (
              <button key={n.id} className="tour-room" aria-current={n.id === cur?.id} onClick={() => walkTo(n.id)}>{POSITIONS[n.id] ?? nodeLabel(tour!, n)}</button>
            ))}
          </nav>
        )}
        {notShown.length > 0 && <p className="ol-note tour2-cover">Not shown from a viewpoint: {notShown.join(", ")}.</p>}
        <div className="tour2-actions">
          <button className="btn btn-ghost tour2-overview" onClick={overview}>{CHOOSE_ROOM_LABEL}</button>
        </div>
        <p className="ol-note">
          Representative home{corner !== "SE" ? `, shown as the south-east home; ${u.id} is its mirror image (${compassWords(corner)} corner)` : ""}. Layout from the official plan;
          finishes, furniture and the view outside are illustrative.
        </p>
      </div>
      {/* --- WP-U3 --- the Next line: the links of the viewpoint (each walks there), bottom right of the stage */}
      {!dhOpen && es.clip === null && !walkBlocks && cur && markerLinks.length > 0 && (
        <nav ref={nextRef} className="tour2-next" aria-label="Next">
          <span className="tour2-next-k">Next</span>
          {markerLinks.map((l) => {
            const to = tour!.nodes.find((n) => n.id === l.to)!;
            return <button key={l.to} className="tour2-next-btn" onClick={() => walkTo(l.to)}>{linkLabel(to, l.via)}</button>;
          })}
        </nav>
      )}
    </section>
  );
}

function levelName(l: number, levels: number) {
  if (levels <= 1) return "";
  return l === 0 ? "Lower level" : "Upper level";
}

/**
 * Offset from tour metres to plan metres (plan frame: svg y = -plan y). The simplex has its own offset (tour.to_site). The duplex plan is not
 * in the tour frame: its footprint is aligned to the bounding box of the tour's rooms for the level shown (an approximation, not checked against the sheet).
 */
export function planOffset(tour: Tour, plan: { footprint: [number, number][] }, toSite: { dx: number; dy: number } | null, kind: HomeKind): [number, number] {
  if (kind === "simplex") return toSite ? [toSite.dx, toSite.dy] : [0, 0];
  const xs = plan.footprint.map((p) => p[0]), ys = plan.footprint.map((p) => p[1]);
  const pMinX = Math.min(...xs), pMinY = Math.min(...ys);
  const lvl = tour.rooms.length ? levelIndex(tour.nodes[0]?.level) : 0;
  void lvl;
  const rs = tour.rooms.map((r) => r.rect);
  const lMinX = Math.min(...rs.map((r) => r[0])), lMinY = Math.min(...rs.map((r) => r[1]));
  return [pMinX - lMinX, pMinY - lMinY];
}

/** The minimap's viewBox: the bounds the plan drawing uses for the home (labels off: 0.25 m pad). */
function mapBox(plan: { footprint: [number, number][]; shapes: Record<string, [number, number, number, number][]> }) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const grow = (x: number, y: number) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (-y < y0) y0 = -y; if (-y > y1) y1 = -y; };
  for (const [x, y] of plan.footprint) grow(x, y);
  for (const rs of Object.values(plan.shapes)) for (const [x, y, w, h] of rs) { grow(x, y); grow(x + w, y + h); }
  return `${x0 - 0.25} ${y0 - 0.25} ${x1 - x0 + 0.5} ${y1 - y0 + 0.5}`;
}

void (undefined as unknown as V3);
