"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { replaceSelection } from "@/lib/state/store";
import { PRESENTER_SCRIPT, type PresenterStep } from "@/lib/presenter/script";
import { requestWalk } from "@/lib/presenter/walkRequest";
import SoundControl from "@/components/live/SoundControl";

/*
 * W6 presenter mode, v2. A guided pass over the existing screens, started from the Views menu (or ?presenter=loop on a sales-office screen).
 *  - Space or B pauses; PageDown / PageUp step forward and back (a presentation clicker sends these); the bar has Back, Next, Start over, Pause and Take control.
 *  - A click outside the bar, Esc, or any other key hands control back at once (the screen stays wherever the story had got to).
 *  - Under reduced motion a visitor-started story does not advance by itself: it waits for Next (a sales-office loop is an operator's choice and still runs).
 *  - A Sound switch sits in the bar (off until pressed; a screen without a first click stays silent unless the browser is launched to allow audio).
 * It never changes the default opening, writes no history entries (replaceSelection) and sends nothing anywhere.
 */
export const WALK_TO_EVENT = "amaya:walk-to";

export default function Presenter({ onStop, loop, script = PRESENTER_SCRIPT }: { onStop: () => void; loop: boolean; script?: readonly PresenterStep[] }) {
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(reduce && !loop);
  const pausedRef = useRef(false); pausedRef.current = paused;
  const stopRef = useRef(onStop); stopRef.current = onStop;
  const box = useRef<HTMLDivElement>(null);
  const step = script[i]!;
  const last = i === script.length - 1;
  const lastRef = useRef(last); lastRef.current = last;

  // show the step
  useEffect(() => {
    replaceSelection(step.patch);
    if (!step.walkTo) return;
    requestWalk(step.walkTo);                         // kept for the walk if it is not up yet
    const t = setTimeout(() => window.dispatchEvent(new CustomEvent(WALK_TO_EVENT, { detail: { node: step.walkTo } })), 1200);
    return () => { clearTimeout(t); requestWalk(null); };
  }, [step]);

  // hold it, then move on (the clock stops while paused)
  useEffect(() => {
    if (paused) return;
    let left = step.ms, from = performance.now();
    const t = setInterval(() => {
      const now = performance.now(); left -= now - from; from = now;
      if (left > 0 || pausedRef.current) return;
      clearInterval(t);
      if (last) { if (loop) setI(0); }
      else setI((n) => n + 1);
    }, 200);
    return () => clearInterval(t);
  }, [i, paused, step, last, loop]);

  const next = useCallback(() => setI((n) => Math.min(script.length - 1, n + 1)), [script.length]);
  const prev = useCallback(() => setI((n) => Math.max(0, n - 1)), []);

  // Space / B pause; PageDown / PageUp step; Esc and any other key, and any click outside the presenter's own bar, hand control back
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, select, textarea")) return;     // the volume slider keeps its own keys
      if (e.key === " " || e.code === "Space" || e.key === "b" || e.key === "B" || e.key === ".") { e.preventDefault(); e.stopPropagation(); setPaused((p) => !p); return; }
      if (e.key === "PageDown") { e.preventDefault(); e.stopPropagation(); next(); return; }
      if (e.key === "PageUp") { e.preventDefault(); e.stopPropagation(); prev(); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); stopRef.current(); return; }
      if (e.key.length === 1 || e.key.startsWith("Arrow")) stopRef.current();
    };
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) stopRef.current(); };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    return () => { window.removeEventListener("keydown", key, true); window.removeEventListener("pointerdown", down, true); };
  }, [next, prev]);

  const again = useCallback(() => { setPaused(reduce && !loop); setI(0); }, [reduce, loop]);

  return (
    <div ref={box} className="presenter glass" role="region" aria-label="Presenter" data-testid="presenter" data-step={step.id} data-paused={paused ? "1" : undefined}>
      <p className="presenter-cap" aria-live="polite" data-testid="presenter-caption">{step.caption}</p>
      <div className="presenter-row">
        <ol className="presenter-dots" aria-label={`Step ${i + 1} of ${script.length}`}>
          {script.map((s, k) => <li key={s.id} className={k === i ? "is-on" : k < i ? "is-done" : ""} />)}
        </ol>
        <button className="presenter-btn" onClick={prev} disabled={i === 0} data-testid="presenter-prev">Back</button>
        <button className="presenter-btn" onClick={next} disabled={last} data-testid="presenter-next">Next</button>
        <button className="presenter-btn" onClick={again} data-testid="presenter-again">Start over</button>
        <button className="presenter-btn" onClick={() => setPaused((p) => !p)} aria-pressed={paused} data-testid="presenter-pause">{paused ? "Play" : "Pause"}</button>
        <SoundControl className="presenter-snd" />
        <button className="presenter-btn is-main" onClick={() => stopRef.current()} data-testid="presenter-stop">Take control</button>
      </div>
      <p className="presenter-hint">Space or B pauses. Page Down and Page Up step. Any other click or key takes control.</p>
    </div>
  );
}
