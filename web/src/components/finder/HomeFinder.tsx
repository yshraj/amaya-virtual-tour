"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { closeFinderState, openFinderState, patchFinderFilters, resetFinderFilters, useFinderState } from "@/lib/data/finderState";
import { homeName } from "@/components/plan/PlanView";
import { filterHomes, matchCounts, summaryLine, type BandFilter, type FacingFilter, type FinderFilters, type SideFilter, type TypeFilter } from "@/lib/data/finder";
import { AddToCompare, CompareTray } from "@/components/compare/CompareHomes";
import { isSelectable, levelsLabel, typeLabel } from "@/lib/data/rules";
import type { AmayaIndex, UnitInfo } from "@/lib/data/register";
import { HOME_BEING_CONFIRMED } from "@/components/experience/text";
import type { TowerId } from "@/lib/state/store";

const PAGE = 24;
const TOWERS: (TowerId | "all")[] = ["all", "A", "B", "C"];
const TYPES: [TypeFilter, string][] = [["all", "All"], ["3BHK", "3 BHK"], ["DUPLEX", "Duplex"], ["SKYVILLA", "Sky Villa"]];
const FACINGS: [FacingFilter, string][] = [["all", "Any"], ["SE", "South-east"], ["SW", "South-west"], ["NW", "North-west"], ["NE", "North-east"]];
const SIDES: [SideFilter, string][] = [["all", "Any side"], ["east", "East"], ["west", "West"]];
const BANDS: [BandFilter, string][] = [["all", "Any floor"], ["low", "1–10"], ["mid", "11–20"], ["high", "21–30"]];

function Group<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="hf-group" role="group" aria-label={label}>
      <span className="hf-group-label" aria-hidden="true">{label}</span>
      <div className="hf-options">
        {options.map(([v, text]) => (
          <button key={v} className="hf-opt" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
        ))}
      </div>
    </div>
  );
}

/**
 * Find a home: the direct route. Filter by tower, home type, side, corner, floor band and "floor and above"; the count updates as you filter; one tap opens a home.
 * No price, area or availability is shown (not confirmed). A home still being confirmed is listed but cannot be opened.
 */
export default function HomeFinder({ idx, onPick, onClose }: { idx: AmayaIndex; onPick: (u: UnitInfo) => void; onClose: () => void }) {
  // the filters live in a small store: the building behind the pane lights up the homes that match (components/experience/Experience.tsx)
  const f = useFinderState().filters;
  const [shown, setShown] = useState(PAGE);
  const first = useRef<HTMLButtonElement>(null);
  const homes = useMemo(() => filterHomes(idx.units, f), [idx, f]);
  const counts = useMemo(() => matchCounts(idx.units, f), [idx, f]);
  const set = (patch: Partial<FinderFilters>) => { patchFinderFilters(patch); setShown(PAGE); };
  const maxFloor = useMemo(() => Math.max(30, ...idx.towers.flatMap((t) => t.levels)), [idx]);
  const line = summaryLine(homes.length, f);
  // the polite region: cleared, then set, so the sentence is announced on every change even when the count is the same (S3, AC-C4)
  const [live, setLive] = useState("");
  const firstLine = useRef(true);
  useEffect(() => {
    if (firstLine.current) { firstLine.current = false; return; }
    setLive("");
    const t = window.setTimeout(() => setLive(line), 80);
    return () => window.clearTimeout(t);
  }, [line, f]);
  useEffect(() => { openFinderState(); return () => closeFinderState(); }, []);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    // a dialog opened from here (Compare homes) takes its own Esc first
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="panel-body hf" data-testid="home-finder">
      <h1 className="title" tabIndex={-1}>Find a home</h1>
      <CompareTray idx={idx} />
      <div className="hf-filters">
        <div className="hf-group" role="group" aria-label="Tower">
          <span className="hf-group-label" aria-hidden="true">Tower</span>
          <div className="hf-options">
            {TOWERS.map((t, i) => (
              <button key={t} ref={i === 0 ? first : undefined} className="hf-opt" aria-pressed={t === f.tower} onClick={() => set({ tower: t })}>{t === "all" ? "All" : t}</button>
            ))}
          </div>
        </div>
        <Group label="Home" value={f.type} options={TYPES} onChange={(type) => set({ type })} />
        <Group label="Side" value={f.side} options={SIDES} onChange={(side) => set({ side })} />
        <Group label="Corner" value={f.facing} options={FACINGS} onChange={(facing) => set({ facing })} />
        <Group label="Floor" value={f.band} options={BANDS} onChange={(band) => set({ band })} />
        <div className="hf-group hf-inline">
          <label className="hf-group-label" htmlFor="hf-minfloor">Floor and above</label>
          <div className="hf-options">
            <select id="hf-minfloor" className="hf-select" value={f.minFloor ?? ""} data-testid="finder-minfloor"
              onChange={(e) => set({ minFloor: e.target.value === "" ? null : Number(e.target.value) })}>
              <option value="">Any</option>
              {Array.from({ length: maxFloor }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
      </div>
      <p className="hf-count" data-testid="finder-count">{line}</p>
      <p className="sr-only" role="status" aria-live="polite" data-testid="finder-live">{live}</p>
      <p className="hf-towers" data-testid="finder-towers" aria-label="Matches by tower">Tower A {counts.A} · B {counts.B} · C {counts.C}</p>
      {homes.length === 0 ? (
        <p className="hf-empty" data-testid="finder-empty">{line} <button className="link" onClick={() => { resetFinderFilters(); setShown(PAGE); first.current?.focus({ preventScroll: true }); }}>Show all homes</button></p>
      ) : (
        <ul className="hf-list">
          {homes.slice(0, shown).map((u) => {
            const ok = isSelectable(u);
            return (
              <li key={u.id}>
                <button className="hf-row" disabled={!ok} onClick={() => onPick(u)} data-home={u.id}>
                  <span className="hf-name">{homeName(u)} {typeLabel(u)}</span>
                  <span className="hf-meta">{ok ? `Tower ${u.tower} · ${levelsLabel(u)}` : `Tower ${u.tower} · ${HOME_BEING_CONFIRMED}`}</span>
                </button>
                {ok && <AddToCompare u={u} className="hf-add" />}
              </li>
            );
          })}
        </ul>
      )}
      {homes.length > shown && <button className="hf-more" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, homes.length - shown)} more</button>}
    </div>
  );
}
