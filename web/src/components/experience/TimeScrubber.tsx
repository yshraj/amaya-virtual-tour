"use client";

import { useRef, useState } from "react";
import { LIGHT_LABEL, LIGHT_OFF_REASON } from "@/components/experience/text";

/*
 * Time of day as a horizontal scrubber at the bottom centre. The stops are exactly the lighting renders that exist for the current view
 * (the hero shot has Morning, Sunset, Blue hour and Night, plus the base Day look; no other view has any). A stop with no render is not
 * drawn as available, and a view with none shows the scrubber disabled with the reason: nothing here fakes a change of light. Drag the bead,
 * click a time, or use the arrow keys. A view with none draws nothing (the Views menu says time of day is not offered there). To add a lighting set later, add its id to the shot's `tod` list and to ORDER; nothing else changes.
 */
const ORDER = ["morning", "day", "golden", "sunset", "blue", "night"] as const;
type Stop = (typeof ORDER)[number];

export default function TimeScrubber({ presets, light, onLight }: { presets: readonly string[]; light: string | null; onLight: (l: string | null) => void }) {
  const disabled = presets.length === 0;
  // A view with no lighting renders still shows the scrubber, greyed and unselectable with the reason (never a fake change of light).
  const stops = disabled ? ORDER.filter((q) => q !== "golden") : ORDER.filter((q) => q === "day" || presets.includes(q));
  const cur = Math.max(0, stops.indexOf((light && stops.includes(light as Stop) ? light : "day") as Stop));
  const [drag, setDrag] = useState<number | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const idx = drag ?? cur;
  const n = stops.length;
  const pos = (i: number) => (n > 1 ? (i / (n - 1)) * 100 : 50);
  const commit = (i: number) => { const q = stops[i]; if (q) onLight(q === "day" ? null : q); };
  const nearest = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || n < 2) return 0;
    return Math.max(0, Math.min(n - 1, Math.round(((clientX - r.left) / r.width) * (n - 1))));
  };
  // BUG-04 (fix phase): a view with no lighting renders draws no scrubber at all (it used to draw a greyed copy with a note).
  if (n < 2 || disabled) return null;
  return (
    <div className={`tod glass ui-layer${disabled ? " is-off" : ""}`} role="group" aria-label="Time of day" data-testid="time-scrubber" title={disabled ? LIGHT_OFF_REASON : undefined}>
      {disabled && <p className="tod-note">Time of day is shown from the main view</p>}
      <div className="tod-track" ref={track}
        onPointerDown={(e) => { if (disabled) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setDrag(nearest(e.clientX)); }}
        onPointerMove={(e) => { if (drag !== null) setDrag(nearest(e.clientX)); }}
        onPointerUp={() => { if (drag !== null) { commit(drag); setDrag(null); } }}
        onPointerCancel={() => setDrag(null)}>
        <span className="tod-sky" aria-hidden="true" />
        <span className="tod-fill" aria-hidden="true" style={{ width: `${pos(idx)}%` }} />
        <button type="button" className="tod-bead" role="slider" aria-label="Time of day" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={idx}
          aria-valuetext={LIGHT_LABEL[stops[idx]!] ?? stops[idx]} aria-disabled={disabled || undefined} disabled={disabled} style={{ left: `${pos(idx)}%` }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); commit(Math.min(n - 1, cur + 1)); }
            if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); commit(Math.max(0, cur - 1)); }
            if (e.key === "Home") { e.preventDefault(); commit(0); }
            if (e.key === "End") { e.preventDefault(); commit(n - 1); }
          }} />
      </div>
      <ol className="tod-labels">
        {stops.map((q, i) => (
          <li key={q} style={{ left: `${pos(i)}%` }}>
            <button type="button" tabIndex={-1} aria-pressed={i === cur} disabled={disabled} onClick={() => commit(i)}>{LIGHT_LABEL[q]}</button>
          </li>
        ))}
      </ol>
    </div>
  );
}
