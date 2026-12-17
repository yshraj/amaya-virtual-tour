"use client";
/*
 * /live/views: the exterior viewer. Six views (the front view, four sides and above) and three towers (A, B, C), each tower with a
 * floor stepper. Chosen with buttons or keys: 1 to 6 for the views, arrows for the sides, T or Up for above, PageUp and PageDown for
 * the floors of the tower on screen. The camera travels directly from any view to any other along rendered frames.
 * Developer notices and the debug readout show only with ?debug; the test hooks on window exist only with ?debug.
 */
import { useEffect, useRef, useState } from "react";
import { ViewPlayer, type Fault, type PlayerState } from "./ViewPlayer";
import type { StripDef, ViewsManifest } from "./plan";

declare global {
  interface Window {
    __views?: {
      player: ViewPlayer;
      state: () => PlayerState;
      go: (v: string) => void;
      retry: () => void;
    };
  }
}

const ORDER = ["HERO", "E", "NE", "W", "S", "TOP"];
const SIDES = ["E", "NE", "W", "S"];
const TOWERS = ["A", "B", "C"];
const TOWER_ID = /^(?:TV|FLOOR)_([ABC])(?:_(\d+))?$/;

const FAULT_TEXT: Record<Exclude<Fault, null>, string> = {
  frame: "A part of the picture did not load.",
  still: "A picture did not load.",
  context: "This device lost the picture.",
  route: "That view is not available yet.",
  error: "The move could not finish.",
};

/** Azimuth (ring index) a strip hangs from: its foot on the ring, or the foot of the strip it is attached to. */
function stripFoot(m: ViewsManifest, s: StripDef): number {
  if (s.fromRing !== undefined) return s.fromRing;
  if (s.attach) {
    const up = m.strips.find((x) => x.id === s.attach!.strip);
    if (up) return stripFoot(m, up);
  }
  return 0;
}

function isLean(): boolean {
  if (typeof window === "undefined") return false;
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
  return coarse || window.innerWidth < 900 || saveData;
}

export default function ViewsApp() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dotRef = useRef<SVGCircleElement | null>(null);
  const debugRef = useRef<HTMLPreElement | null>(null);
  const [player, setPlayer] = useState<ViewPlayer | null>(null);
  const [st, setSt] = useState<PlayerState | null>(null);
  const [manifest, setManifest] = useState<ViewsManifest | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  // developer notices (detour explanation) and the readout are for the team: they show only with ?debug
  const [dev, setDev] = useState(false);
  useEffect(() => { setDev(new URLSearchParams(window.location.search).has("debug")); }, []);

  useEffect(() => {
    let p: ViewPlayer | null = null;
    let raf = 0;
    let alive = true;
    let loaded: ViewsManifest | null = null;
    const qs = new URLSearchParams(window.location.search);
    const debug = qs.has("debug");
    (async () => {
      try {
        // phones take the 720p field (74 MB of frames on the GPU instead of 166 MB); desktop keeps 1080p. A missing 720p set falls back to 1080p.
        const small = isLean();
        let r = small ? await fetch("/live/views720/manifest.json") : await fetch("/live/views/manifest.json");
        if (!r.ok && small) r = await fetch("/live/views/manifest.json");
        if (!r.ok) throw new Error(`manifest ${r.status}`);
        const m = (await r.json()) as ViewsManifest;
        loaded = m;
        if (!alive) return;
        setManifest(m);
        const start = qs.get("view") && m.views.some((v) => v.id === qs.get("view")) ? qs.get("view")! : m.views[0]!.id;
        const lean = isLean();
        p = new ViewPlayer(canvasRef.current!, m, start, {
          pool: Number(qs.get("pool")) || (lean ? 20 : undefined), // 20 x 8.3 MB on a phone (desktop keeps 64); unmeasured on devices
          uploadBudget: Number(qs.get("budget")) || undefined,
          lean,
          onState: (s) => {
            setSt(s);
            if (s.view) { try { window.history.replaceState(null, "", `${window.location.pathname}?view=${s.view}${debug ? "&debug=1" : ""}`); } catch { /* optional */ } }
          },
        });
        await p.init();
        if (!alive) { p.dispose(); return; }
        setPlayer(p);
        setSt(p.state());
        if (debug) window.__views = { player: p, state: () => p!.state(), go: (v) => p!.go(v), retry: () => p!.retry() };
        // per-frame UI that must not re-render React: the dial marker, and the readout (debug only)
        const ui = () => {
          if (p) {
            const s = p.state();
            const dot = dotRef.current;
            if (dot) {
              const ring = p.g.ring();
              let az = 0, r = 26;
              if (s.loc.strip === ring.id) az = (s.loc.x / ring.frames.length) * 360;
              else {
                const sp = p.g.strips.get(s.loc.strip)!;
                az = (stripFoot(m, m.strips.find((x) => x.id === sp.id)!) / ring.frames.length) * 360;
                // towers (approach, facade) hang off the ring: the dot comes in from the ring and stays inside it
                if (sp.kind === "approach") r = 26 - 12 * (s.loc.x / (sp.frames.length - 1));
                else if (sp.kind === "facade") r = 14;
                else r = 26 * (1 - s.loc.x / (sp.frames.length - 1));
              }
              const a = (az * Math.PI) / 180;
              dot.setAttribute("cx", String(32 + r * Math.cos(a)));
              dot.setAttribute("cy", String(32 - r * Math.sin(a)));
            }
            if (debug && debugRef.current) {
              debugRef.current.hidden = false;
              const l = p.log[p.log.length - 1];
              const ss = p.store.stats();
              debugRef.current.textContent = `${s.loc.strip}:${s.loc.x.toFixed(2)}  shown ${l ? l.shown.join(" ") : "-"}\nresident ${ss.resident}/${ss.pool}  decoding ${ss.decoding}  ready ${ss.ready}  blobs ${ss.blobs} (${(ss.blobBytes / 1e6).toFixed(1)} MB)\nuploads ${ss.uploads}  max ${ss.maxUploadMs.toFixed(1)} ms  evictions ${ss.evictions}`;
            }
          }
          raf = requestAnimationFrame(ui);
        };
        if (debug) p.logging = true;
        raf = requestAnimationFrame(ui);
      } catch (e) {
        console.error(e);
        setFatal(e instanceof Error && /WebGL2/.test(e.message) ? "This browser cannot show the views." : "The views could not be loaded.");
      }
    })();
    const onResize = () => p?.resize();
    const onKey = (e: KeyboardEvent) => {
      if (!p) return;
      const k = e.key;
      const n = Number(k);
      if (n >= 1 && n <= ORDER.length) { p.go(ORDER[n - 1]!); e.preventDefault(); return; }
      const s = p.state();
      const cur = s.target ?? s.view ?? "HERO";
      const i = SIDES.indexOf(cur);
      if (k === "ArrowRight" || k === "ArrowLeft") {
        const d = k === "ArrowRight" ? 1 : -1;
        p.go(SIDES[((i < 0 ? 0 : i) + d + SIDES.length) % SIDES.length]!);
        e.preventDefault();
        return;
      }
      const tw = TOWER_ID.exec(cur);
      if ((k === "PageUp" || k === "PageDown") && tw) {
        const x = tw[1]!;
        const cur15 = tw[2] ? Number(tw[2]) : 15;
        const next = Math.min(loaded ? floorsOf(loaded, x) : 30, Math.max(1, cur15 + (k === "PageUp" ? 1 : -1)));
        p.go(`FLOOR_${x}_${next}`); e.preventDefault(); return;
      }
      if (k === "ArrowUp" || k === "t" || k === "T") { p.go("TOP"); e.preventDefault(); }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      p?.dispose();
      delete window.__views;
    };
  }, []);

  const current = st?.target ?? st?.view ?? null;
  const label = manifest?.views.find((v) => v.id === current)?.label ?? (fatal ? "" : "Loading the building");
  const views = manifest ? ORDER.map((id) => manifest.views.find((v) => v.id === id)).filter(Boolean) : [];
  const towers = manifest ? TOWERS.filter((x) => manifest.views.some((v) => v.id === `TV_${x}`)) : [];
  const onTower = TOWER_ID.exec(current ?? "");
  const activeTower = onTower ? onTower[1]! : null;
  const floor = onTower && onTower[2] ? Number(onTower[2]) : null;
  const fault = st?.fault ?? null;
  return (
    <div className="lv-root" data-live="views">
      <canvas ref={canvasRef} className="lv-canvas" role="img" aria-label={`The building, ${label}. Choose a view with the buttons.`} />
      <header className="lv-title">
        <div className="lv-scrim" aria-hidden="true" />
        <h1 className="lv-h1">AMAYA</h1>
        <p key={st?.moving ? "moving" : label} className={"lv-status" + (st?.moving ? " is-moving" : " is-settled")} aria-live="polite">{st?.moving ? `To ${label}` : label}</p>
        <p className="lv-caption">Artist&apos;s impression. Not final.</p>
      </header>
      {dev && st?.detour ? <p className="lv-detour">Spike: this move passes another side on the way.</p> : null}
      <nav className="lv-nav" aria-label="Views">
        <svg className="lv-dial" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="26" className="lv-dial-ring" />
          {manifest?.views.filter((v) => v.strip === "ring").map((v) => {
            const ring = manifest.strips.find((s) => s.kind === "ring")!;
            const a = ((v.index / ring.frames.length) * 360 * Math.PI) / 180;
            return <circle key={v.id} cx={32 + 26 * Math.cos(a)} cy={32 - 26 * Math.sin(a)} r={v.id === current ? 3.2 : 2.2} className={"lv-dial-stop" + (v.id === current ? " is-on" : "")} />;
          })}
          <circle cx="32" cy="32" r={current === "TOP" ? 3.2 : 2.2} className={"lv-dial-stop" + (current === "TOP" ? " is-on" : "")} />
          <text x="32" y="9" className="lv-dial-n">N</text>
          <circle ref={dotRef} cx="58" cy="32" r="4.2" className="lv-dial-cam" />
        </svg>
        <div className="lv-rows">
          <div className="lv-seg" role="group" aria-label="Views">
            {views.map((v, k) => (
              <button key={v!.id} type="button" className="lv-seg-btn" aria-pressed={current === v!.id} aria-keyshortcuts={String(k + 1)} onClick={() => player?.go(v!.id)} disabled={!player}>
                {v!.label}
              </button>
            ))}
          </div>
          {towers.length ? (
            <div className="lv-seg lv-towers" role="group" aria-label="Towers">
              {towers.map((x) => {
                const on = activeTower === x;
                const floors = manifest ? floorsOf(manifest, x) : 0;
                return (
                  <span key={x} className="lv-tower-group">
                    <button type="button" className="lv-seg-btn" aria-pressed={on} onClick={() => player?.go(`TV_${x}`)} disabled={!player}>Tower {x}</button>
                    {on ? (
                      <>
                        <button type="button" className="lv-seg-btn" aria-label={`Lower floor, tower ${x}`} onClick={() => player?.go(`FLOOR_${x}_${Math.max(1, (floor ?? 16) - 1)}`)} disabled={!player || (floor !== null && floor <= 1)}>&minus;</button>
                        <button type="button" className="lv-seg-btn lv-floor" aria-pressed={floor !== null} onClick={() => player?.go(`FLOOR_${x}_${floor ?? 15}`)} disabled={!player}>
                          {floor !== null ? `Floor ${floor} of ${floors}` : "View floor 15"}
                        </button>
                        <button type="button" className="lv-seg-btn" aria-label={`Higher floor, tower ${x}`} onClick={() => player?.go(`FLOOR_${x}_${Math.min(floors, (floor ?? 14) + 1)}`)} disabled={!player || (floor !== null && floor >= floors)}>+</button>
                      </>
                    ) : null}
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>
      </nav>
      {fault && fault !== "context" ? (
        <div className="lv-fault" role="alert">
          <p>{FAULT_TEXT[fault]}</p>
          <button type="button" className="lv-seg-btn" onClick={() => player?.retry()}>Try again</button>
        </div>
      ) : null}
      {fault === "context" ? (
        <div className="lv-fault" role="alert">
          <p>{FAULT_TEXT.context}</p>
          <button type="button" className="lv-seg-btn" onClick={() => window.location.reload()}>Reload</button>
        </div>
      ) : null}
      <pre ref={debugRef} className="lv-debug" hidden />
      {fatal ? (
        <div className="lv-fatal" role="alert">
          <p>{fatal}</p>
          <button type="button" className="lv-seg-btn" onClick={() => window.location.reload()}>Try again</button>
        </div>
      ) : null}
    </div>
  );
}

/** Number of floors of a tower in the manifest (the highest FLOOR_X_n). */
function floorsOf(m: ViewsManifest, x: string): number {
  let n = 0;
  for (const v of m.views) {
    const f = new RegExp(`^FLOOR_${x}_(\\d+)$`).exec(v.id);
    if (f) n = Math.max(n, Number(f[1]));
  }
  return n;
}
