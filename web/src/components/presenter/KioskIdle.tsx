"use client";

import { useEffect, useRef, useState } from "react";
import { createKioskIdle, kioskIdleMs, KIOSK_WARN_MS } from "@/lib/presenter/idle";

/*
 * Sales-loop screens only: after 120 s with no touch, key or pointer movement, a notice says the screen is returning to the start and offers Stay.
 * Any input cancels it. Mounted only while a visitor has the controls in a loop-mode session (Experience.tsx); never in a normal visit.
 */
export default function KioskIdle({ onReturn }: { onReturn: () => void }) {
  const m = useRef(createKioskIdle({ idleMs: kioskIdleMs(typeof window !== "undefined" ? window.location.search : ""), warnMs: KIOSK_WARN_MS }));
  const [left, setLeft] = useState(0);
  const ret = useRef(onReturn); ret.current = onReturn;
  useEffect(() => {
    const idle = m.current; idle.activity(Date.now());
    let lastMove = 0;
    const act = (e: Event) => { const t = Date.now(); if (e.type === "pointermove" && t - lastMove < 250) return; lastMove = t; idle.activity(t); setLeft(0); };
    const ev = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"];
    ev.forEach((n) => window.addEventListener(n, act, { passive: true, capture: true }));
    const tick = setInterval(() => {
      const t = Date.now(), p = idle.phase(t);
      if (p === "return") { idle.activity(t); setLeft(0); ret.current(); }
      else setLeft(p === "warn" ? idle.secondsLeft(t) : 0);
    }, 500);
    return () => { clearInterval(tick); ev.forEach((n) => window.removeEventListener(n, act, { capture: true })); };
  }, []);
  if (!left) return null;
  return (
    <div className="kiosk-idle glass" role="status" aria-live="polite" data-testid="kiosk-idle">
      <p>Returning to the start in {left} {left === 1 ? "second" : "seconds"}.</p>
      <button type="button" className="presenter-btn is-main" onClick={() => { m.current.activity(Date.now()); setLeft(0); }} data-testid="kiosk-stay">Stay</button>
    </div>
  );
}
