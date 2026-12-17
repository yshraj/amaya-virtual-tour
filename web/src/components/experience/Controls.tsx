"use client";

import { useEffect, useState, type ReactNode } from "react";
import { nextStop, type Dir } from "@/lib/hero/orbit";
import type { Shot } from "@/lib/data/useAmaya";
import { useSelectionStore, type ViewMode } from "@/lib/state/store";
import { LIGHT_OFF_REASON, SKIP_LABEL, sideName, statusLine } from "@/components/experience/text";
import { requestSkip, SKIP_AFTER_MS, useMoveStatus } from "@/lib/hero/moveStatus";
// --- WP-U3 ---
import { useWalkChrome, type WalkLevel } from "@/lib/tour2/chrome";
// --- P7-C1 --- the minimal shell (edge rail), behind ?p7ui
import { useP7Ui } from "@/components/shell/useP7Ui";
import ContextLine from "@/components/shell/ContextLine";
import ShellMenu from "@/components/shell/ShellMenu";
import SiteNav from "@/components/shell/SiteNav";
import ProgressLine from "@/components/shell/ProgressLine";
import { LIGHT_LABEL } from "@/components/experience/text";
// --- /P7-C1 ---
// --- /WP-U3 ---

/*
 * The camera controls over the image, drawn as "the drawing set" (docs/amaya-next-phase/04_CONTROLS_UI.md):
 *  - ViewControls: the key plan (a round site plan with the three towers, the plot, SG Highway and every real camera position;
 *    the camera on screen shows its view cone), the view name and the turn arrows. Tapping a camera dot goes to that view.
 *  - TopBar: the wordmark, the mode switch and the text list of views (the list equivalent of the key plan's dots).
 */

export interface KeyPlanGeo {
  northOffsetDeg: number;
  highway: { siteX: number };
  plot: [number, number][];
  towers: Record<string, [number, number][]>;
  cams: Record<string, { E: number; N: number; TE: number; TN: number }>;
}

let geoCache: Promise<KeyPlanGeo> | null = null;
export function useKeyPlan(): KeyPlanGeo | null {
  const [g, setG] = useState<KeyPlanGeo | null>(null);
  useEffect(() => {
    geoCache ??= fetch("/data/keyplan.json").then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
    geoCache.then(setG).catch(() => { geoCache = null; });
  }, []);
  return g;
}

const viewName = (s: Shot) => (s.role === "hero" ? "From the east" : s.side ? `From the ${s.side}` : s.label);

/** The key plan. Bearings are true; distances are compressed (d / (d + 150 m)) so the towers stay legible beside cameras 200–700 m away. */
function KeyPlan({ geo, size, views, cur, tower, onGo }: {
  geo: KeyPlanGeo; size: number; views: Shot[]; cur: Shot | undefined; tower: string | null; onGo: (s: Shot) => void;
}) {
  const c = size / 2, r = c - 4;
  const [coarse, setCoarse] = useState(false);
  useEffect(() => { try { setCoarse(window.matchMedia("(pointer: coarse)").matches); } catch { /* keep the mouse sizing */ } }, []);
  const P = (e: number, n: number): [number, number] => {
    const d = Math.hypot(e, n), f = d ? (r * 1.02 * d) / (d + 150) / d : 0;
    return [c + e * f, c - n * f];
  };
  const pts = (poly: [number, number][]) => poly.map(([e, n]) => P(e, n).map((v) => v.toFixed(1)).join(",")).join(" ");
  const th = (geo.northOffsetDeg * Math.PI) / 180, hx = geo.highway.siteX;
  const hw: [number, number][] = [];
  for (let y = -900; y <= 900; y += 30) hw.push([hx * Math.cos(th) + y * Math.sin(th), -hx * Math.sin(th) + y * Math.cos(th)]);
  const small = size < 120;
  return (
    <svg className="keyplan-svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="group" aria-label="Key plan: where each view is taken from. Bearings are true, distances are not to scale.">
      <title>Key plan. Bearings are true; distances are not to scale.</title>
      <circle cx={c} cy={c} r={r} className="kp-disc" />
      <text x={c} y={small ? 9 : 11} className="kp-n" textAnchor="middle">N</text>
      <polyline points={pts(hw)} className="kp-road" strokeWidth={small ? 2 : 3} />
      <polygon points={pts(geo.plot)} className="kp-plot" />
      {Object.entries(geo.towers).map(([t, poly]) => <polygon key={t} points={pts(poly)} className={`kp-tower${t === tower ? " is-on" : ""}`} />)}
      {views.map((s) => {
        const k = geo.cams[s.id];
        if (!k) return null;
        const [x, y] = P(k.E, k.N), on = cur?.id === s.id, top = s.id.startsWith("TOP");
        // touch area: up to 44 px across, but never more than half the gap to the nearest other view, so neighbouring areas do not overlap and steal each other's clicks
        let gap = Infinity;
        for (const o of views) { if (o.id === s.id) continue; const q = geo.cams[o.id]; if (!q) continue; const [ox, oy] = P(q.E, q.N); gap = Math.min(gap, Math.hypot(ox - x, oy - y)); }
        const hit = coarse ? 22 : Math.min(22, Math.max(8, gap / 2));
        const cls = `kp-cam${s.role === "secondary" ? " is-gallery" : ""}${on ? " is-on" : ""}`;
        const a = Math.atan2(k.TN - k.N, k.TE - k.E), f = 0.42, L = small ? 22 : 40;
        const cone = on && !top ? `M${x},${y} L${x + L * Math.cos(a - f)},${y - L * Math.sin(a - f)} A${L},${L} 0 0 0 ${x + L * Math.cos(a + f)},${y - L * Math.sin(a + f)} Z` : null;
        const label = s.role === "secondary" ? s.label : viewName(s);
        return (
          <g key={s.id} className={cls} role="button" tabIndex={-1} aria-label={`${label}${on ? " (on screen)" : ""}`} aria-pressed={on}
            onClick={() => !on && onGo(s)} onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !on) { e.preventDefault(); onGo(s); } }}>
            <title>{label}</title>
            {cone && <path d={cone} className="kp-cone" />}
            {top ? <circle cx={x} cy={y} r={r * 0.24} className="kp-ring" /> : <circle cx={x} cy={y} r={on ? 4.5 : s.role === "secondary" ? 3 : 3.6} className="kp-dot" />}
            {/* WP-X1: touch area up to 44 px across; WP-Q2: full 44 px on touch screens; with a mouse it is capped by the gap to the nearest other view (the full 22 overlapped neighbours and blocked clicks, drawing.spec.ts:24) */}
            <circle cx={x} cy={y} r={top ? Math.max(hit, r * 0.24) : hit} className="kp-hit" />
          </g>
        );
      })}
    </svg>
  );
}

export function ViewControls({ geo, views, cur, stops, stop, tower, phone, bottom, unseen, best, onTurn, onGo, onStop }: {
  geo: KeyPlanGeo | null; views: Shot[]; cur: Shot | undefined; stops: Shot[]; stop: Shot | undefined; tower: string | null; phone: boolean;
  bottom?: number; unseen: string | null; best?: Shot; onTurn: (d: Dir) => void; onGo: (s: Shot) => void; onStop: (id: string) => void;
}) {
  const p7 = useP7Ui();
  const turnable = !!stop && stops.length > 1;
  const plan = geo && <KeyPlan geo={geo} size={phone ? 78 : 168} views={views} cur={cur} tower={tower} onGo={onGo} />;
  return (
    <>
      {!p7 && (turnable || (!phone && plan)) && (
        <div className="orbit ui-layer" role="group" aria-label="Views around the towers" data-stop={stop?.stop}
          style={bottom !== undefined ? { bottom } : undefined}>
          {unseen && (
            <p className="orbit-hint" role="status">
              {unseen} is on a side this view does not show.
              {best && <button className="link" onClick={() => onStop(best.id)}>See it {sideName(best).replace(/^From/, "from")}</button>}
            </p>
          )}
          {/* Redesign: on desktop the view dock (ViewDock.tsx) covers every side, From above and Neighbourhood, so the key plan and the turn arrows are not drawn. */}
          <span className="sr-only orbit-name" aria-live="polite">
            {turnable && stop
              ? <>{`From the ${stop.side ?? ""}`}{stop.stop === 0 && <span className="orbit-sub"> · SG Highway</span>}</>
              : cur?.label ?? ""}
          </span>
          {phone && turnable && stop && (
            <div className="orbit-bar">
              <button className="orbit-btn" onClick={() => onTurn(-1)} aria-label={`Turn left: ${sideName(nextStop(stops, stop, -1)).toLowerCase()}`}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              </button>
              <button className="orbit-btn" onClick={() => onTurn(1)} aria-label={`Turn right: ${sideName(nextStop(stops, stop, 1)).toLowerCase()}`}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export interface Crumb { label: string; onGo?: () => void; current?: boolean }

/**
 * The context bar (ux/02 §1.1): the only breadcrumb, one row under the brand. Each crumb is a button to that level; the current
 * one carries aria-current. The status line (WP-U1 stub, see HANDOVERS U1-C1) and the level slot (WP-U3) sit at its end.
 * On a phone it collapses to "‹ Parent · Current".
 */
export function ContextBar({ crumbs, phone, levelSlot }: { crumbs: Crumb[]; phone: boolean; levelSlot?: ReactNode }) {
  const move = useMoveStatus();
  const status = statusLine(move);
  // Skip (spec 12, T3-11): offered after the loading cue has shown for SKIP_AFTER_MS; a re-render is scheduled for that moment.
  const [, tick] = useState(0);
  useEffect(() => {
    if (move.phase !== "loading_cue") return;
    const t = window.setTimeout(() => tick((n) => n + 1), Math.max(0, SKIP_AFTER_MS - (performance.now() - move.since)));
    return () => window.clearTimeout(t);
  }, [move.phase, move.since]);
  const canSkip = move.phase === "loading_cue" && performance.now() - move.since >= SKIP_AFTER_MS;
  // --- WP-U3 --- the walkthrough adds its room crumb after "Walkthrough", its level switch and the exit (chrome.ts)
  const walk = useWalkChrome();
  const shownCrumbs: Crumb[] = !walk ? crumbs : [
    ...crumbs.slice(0, -1).map((c) => ({ ...c, current: false })),
    { label: crumbs[crumbs.length - 1]?.label ?? "Walkthrough", onGo: walk.onStart, current: !walk.room },
    ...(walk.room ? [{ label: walk.room, current: true }] : []),
  ];
  const cur = shownCrumbs[shownCrumbs.length - 1];
  const parent = shownCrumbs[shownCrumbs.length - 2];
  const p7 = useP7Ui();
  const slot = levelSlot ?? (walk?.levels ? <WalkLevels levels={walk.levels} onLevel={walk.onLevel} /> : undefined);
  // --- /WP-U3 ---
  return (
    <nav className="ctx" aria-label="Where you are" data-testid="context">
      {p7 ? <ContextLine trail={shownCrumbs} phone={phone} /> : phone && parent ? (
        <div className="ctx-crumbs ctx-phone">
          <button className="ctx-back" onClick={parent.onGo}>‹ {parent.label}</button>
          <span aria-hidden="true" className="ctx-sep">·</span>
          <span aria-current="page" className="ctx-current">{cur?.label}</span>
        </div>
      ) : (
        <ol className="ctx-crumbs">
          {shownCrumbs.map((c, i) => (
            <li key={`${i}-${c.label}`}>
              {i > 0 && <span aria-hidden="true" className="ctx-sep">›</span>}
              <button className="ctx-crumb" aria-current={c.current ? "page" : undefined} onClick={c.onGo ?? (() => {})}>{c.label}</button>
            </li>
          ))}
        </ol>
      )}
      {walk?.tag && <span className="ctx-tag" data-testid="ctx-tag">{walk.tag}</span>}
      {slot && <div className="ctx-level">{slot}</div>}
      <p className="ctx-status" role="status" aria-live="polite" data-testid="move-status">{status ?? ""}</p>
      {canSkip && <button className="ctx-skip" onClick={() => requestSkip()}>{SKIP_LABEL}</button>}
      {/* --- WP-U3 --- the walkthrough's exit, always in the bar (also on a phone, where the walkthrough covers the page) */}
      {walk && <button className="ctx-exit" onClick={walk.onExit}>{walk.exitLabel}</button>}
      {/* --- /WP-U3 --- */}
    </nav>
  );
}

/** WP-U3: the duplex level switch in the context bar ("Lower level · floor 16" | "Upper level · floor 17"). */
function WalkLevels({ levels, onLevel }: { levels: WalkLevel[]; onLevel: (index: number) => void }) {
  return (
    <nav className="ctx-levels" aria-label="Level">
      {levels.map((l) => (
        <button key={l.index} className="ctx-level-btn" aria-pressed={l.pressed} onClick={() => onLevel(l.index)}>{l.label}</button>
      ))}
    </nav>
  );
}

/**
 * The top bar. Default: the site navigation (shell/SiteNav.tsx), one row with Enquire always present. With `?p7ui` the earlier edge rail
 * (context line plus one Menu) is kept as it was, for the Phase 7 tests that exercise it.
 */
export function TopBar({ mode, onMode, chips, curStop, shot, onView, onHome, onStory, ctx, phone, onReplay, landingSet, onFind, findOpen, storyOpen, onEnquire, nightLit, onPresent }: {
  mode: ViewMode; onMode: (v: ViewMode) => void; chips: Shot[]; curStop: boolean; shot: string | null; onView: (s: Shot) => void; onHome: () => void; onStory?: () => void; ctx: ReactNode;
  phone?: boolean; onReplay?: () => void; landingSet?: "L" | "P" | null; onFind: () => void; findOpen: boolean; storyOpen: boolean; onEnquire: () => void; nightLit?: boolean; onPresent?: () => void;
}) {
  // --- P7-C1 --- the edge rail: context line, one Menu, and the walkthrough progress line (the mode switch, the chips and the brand move into the Menu)
  const p7 = useP7Ui();
  if (p7) return (
    <>
      <header className="topbar ui-layer p7-shell">
        {ctx}
        <ShellMenu mode={mode} onMode={onMode} chips={chips} curStop={curStop} shot={shot} onView={onView} onStory={onStory}
          onReplay={onReplay} landingSet={landingSet} />
      </header>
      <ProgressLine />
    </>
  );
  // --- /P7-C1 ---
  return (
    <SiteNav phone={!!phone} mode={mode} ctx={ctx} findOpen={findOpen} storyOpen={storyOpen}
      onTowers={onHome} onFind={onFind} onStory={onStory ?? (() => {})} onEnquire={onEnquire} onMode={onMode}
      chips={chips} curStop={curStop} shot={shot} onView={onView} onReplay={onReplay} landingSet={landingSet} nightLit={nightLit} onPresent={onPresent} />
  );
}

/**
 * N6 / ux/02 §2.11: time of day. Present on every exterior view; where the view has no time-of-day renders it is disabled and
 * says why. A quiet row of named presets (desktop); on a phone one button that opens the same list.
 */
export function LightControl({ presets, cur, phone, onPick }: { presets: string[]; cur: string | null; phone: boolean; onPick: (p: string | null) => void }) {
  const p7 = useP7Ui();
  const [open, setOpen] = useState(false);
  const off = presets.length === 0;
  const on = !off && cur && presets.includes(cur) ? cur : "day";
  const pick = (p: string) => { onPick(p === "day" ? null : p); setOpen(false); };
  const night = on === "blue" || on === "night";
  const list = (
    <div className="light-row" role="group" aria-label="Time of day">
      {["morning", "day", "golden", "sunset", "blue", "night"].filter((p) => p === "day" || presets.includes(p)).map((p) => (
        <button key={p} className={`light-btn${p === on ? " is-on" : ""}`} aria-pressed={p === on} disabled={off} onClick={() => pick(p)}>{LIGHT_LABEL[p]}</button>
      ))}
    </div>
  );
  // --- P7-C1 --- under ?p7ui the time of day is in the Menu (ShellMenu), not over the picture
  if (p7) return null;
  return (
    <div className={`light ui-layer${phone ? " is-phone" : ""}${open ? " is-open" : ""}${off ? " is-off" : ""}`} data-testid="light" aria-disabled={off ? "true" : undefined}>
      {phone ? (
        <>
          <button className="light-toggle" aria-expanded={open} disabled={off} aria-label={`Time of day: ${LIGHT_LABEL[on]}`} onClick={() => setOpen((o) => !o)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.2" /><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" /></svg>
            <span>{LIGHT_LABEL[on]}</span>
          </button>
          {open && !off && list}
        </>
      ) : list}
      {off ? <p className="light-note light-reason" data-testid="light-reason">{LIGHT_OFF_REASON}</p> : night && <p className="light-note">Night lighting is illustrative</p>}
    </div>
  );
}
