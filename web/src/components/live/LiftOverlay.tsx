"use client";

/*
 * W3: the buyer's side of the private-lift ride (the 3D is in lib/live3d/liftCab.ts and the viewer). It owns only what the buyer touches: the floor button (a real button with a label,
 * and a ring that the viewer moves over the 3D button), "Skip the ride" (Enter and Esc as well), the caption, the honest wait line when the scene is not finished yet, and the
 * stalled-download choices. It polls the viewer's snapshot (10 Hz); the motion itself never goes through React.
 */
import { useEffect, useRef, useState } from "react";
import type { LoadInfo, Viewer } from "@/lib/live3d/viewer";
import type { LiftSnap } from "@/lib/live3d/liftTimeline";
import { waitLine } from "@/lib/live3d/liftTimeline";

export const LIFT_CSS = `
.lw-lift { position: absolute; inset: 0; z-index: 8; pointer-events: none; color: #f1e6d0; font-family: var(--sans); }
.lw-lift-veil { position: absolute; inset: 0; background: #0b0907; opacity: var(--lw-veil, 0); }
.lw-lift-cap { position: absolute; left: 0; right: 0; top: 30%; margin: 0; text-align: center; font: 600 clamp(17px, 2.1vw, 24px)/1.3 var(--serif, Georgia, serif); letter-spacing: 0.04em; color: #fff; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9), 0 2px 14px rgba(0, 0, 0, 0.8); animation: lw-lift-cap-in 400ms var(--ease-out, ease) both; }
/* its own entrance: the shared lw-in also moves -50% across (for pills placed at left: 50%), which pushed this full-width title half off the left edge */
@keyframes lw-lift-cap-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.lw-lift-cap small { display: block; margin-top: 4px; font: 600 13px/1.3 var(--sans); letter-spacing: 0.16em; text-transform: uppercase; color: #fff6e2; }
.lw-lift-floor { position: absolute; left: 50%; top: 152px; transform: translateX(-50%); margin: 0; padding: 6px 16px; border-radius: 999px; background: rgba(11, 9, 7, 0.62); color: #ffcf8a; font: 600 22px/1 Georgia, "Times New Roman", serif; letter-spacing: 0.04em; }
/* on a landscape screen the cab's own display is in frame and this pill sat on top of it, showing a second floor number that lagged behind */
@media (min-aspect-ratio: 1/1) { .lw-lift-floor { opacity: 0; } }
.lw-lift-floor small { font: 500 11px/1 var(--sans); letter-spacing: 0.16em; text-transform: uppercase; color: #e6cc98; margin-right: 8px; }
.lw-lift-wait { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); margin: 0; padding: 9px 18px; border-radius: 14px; background: rgba(20, 17, 13, 0.7); color: #f1e6d0; font-size: 14px; text-align: center; max-width: min(460px, calc(100vw - 32px)); pointer-events: auto; }
.lw-lift-wait p { margin: 0; } .lw-lift-wait div { display: flex; gap: 8px; justify-content: center; margin-top: 8px; }
.lw-lift-hint { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); margin: 0; padding: 9px 18px; border-radius: 14px; background: rgba(20, 17, 13, 0.7); color: #f1e6d0; font-size: 14px; animation: lw-in 500ms var(--ease-out, ease) both; }
.lw-lift-press { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); pointer-events: auto; cursor: pointer; font: 600 15px/1 var(--sans); padding: 12px 22px; border-radius: 999px; border: 1px solid #b8935a; color: #1a140a; background: #e6cc98; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.45); animation: lw-in 400ms var(--ease-out, ease) both; }
.lw-lift-press:hover { background: #f0d9a8; } .lw-lift-press:focus-visible, .lw-lift-skip:focus-visible, .lw-lift-btn:focus-visible, .lw-lift-wait button:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
.lw-lift-skip { position: absolute; right: 22px; bottom: 28px; pointer-events: auto; cursor: pointer; padding: 9px 18px; border-radius: 999px; border: 1px solid #b8935a; background: rgba(20, 18, 15, 0.62); color: #e6cc98; font: 500 13.5px/1 var(--sans); backdrop-filter: blur(8px); }
.lw-lift-skip:hover { background: rgba(40, 34, 26, 0.8); }
.lw-lift-btn { position: absolute; left: 0; top: 0; width: 46px; height: 46px; padding: 0; border-radius: 50%; border: 2px solid #ffdca0; background: rgba(255, 220, 160, 0.08); pointer-events: auto; cursor: pointer; opacity: 1; transition: opacity 200ms ease; animation: lw-lift-pulse 1.8s ease-in-out infinite; }
.lw-lift-btn[data-on="0"] { opacity: 0; pointer-events: none; }
.lw-lift-wait button { font: inherit; font-size: 13px; padding: 6px 14px; border: 0; border-radius: 999px; cursor: pointer; color: #fff; background: rgba(255, 255, 255, 0.2); }
@keyframes lw-lift-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(255, 220, 160, 0.5); } 50% { box-shadow: 0 0 0 12px rgba(255, 220, 160, 0); } }
@media (prefers-reduced-motion: reduce) { .lw-lift-btn { animation: none; } .lw-lift-cap, .lw-lift-hint, .lw-lift-press { animation: none; } }
`;

export default function LiftOverlay({ v, home, floor, info, stalled, slow, onPhoto, onRetry }: {
  v: Viewer; home?: { title: string; sub: string }; floor: number | null; info: LoadInfo | null; stalled: boolean; slow: boolean; onPhoto: () => void; onRetry: () => void;
}) {
  const [snap, setSnap] = useState<LiftSnap | null>(() => v.lift.snapshot());
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const t = setInterval(() => setSnap((o) => { const n = v.lift.snapshot(); return n && o && n.stage === o.stage && n.caption === o.caption && n.canPress === o.canPress && n.canSkip === o.canSkip && n.display === o.display ? o : n; }), 100);
    return () => clearInterval(t);
  }, [v]);
  useEffect(() => { v.lift.attachButton(btn.current); return () => v.lift.attachButton(null); }, [v]);
  // Enter and Esc skip the ride (captured, so the app's own Esc ladder does not also leave the walk). Enter on a focused control presses that control instead.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Enter") return;
      if (document.querySelector("[role=dialog]")) return;
      if (e.key === "Enter") { const t = e.target as HTMLElement | null; if (t && /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return; }
      e.stopPropagation(); e.preventDefault(); v.lift.skip();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [v]);
  if (!snap) return <div className="lw-lift" data-testid="lift" data-stage="done" />;
  const press = () => v.lift.press();
  return (
    <div className="lw-lift" data-testid="lift" data-stage={snap.stage}>
      <div className="lw-lift-veil" aria-hidden="true" />
      {snap.caption === "arrival" && home && (
        <p className="lw-lift-cap" data-testid="lift-caption">{floor !== null ? `Floor ${floor} · ` : ""}{home.title}<small>your private lift</small></p>
      )}
      {snap.display && (snap.stage === "ride" || snap.stage === "arrive" || snap.stage === "waiting" || snap.stage === "open") && (
        <p className="lw-lift-floor" data-testid="lift-floor" aria-hidden="true"><small>Floor</small>{snap.display}</p>
      )}
      {snap.canPress && snap.stage === "cab" && (
        <button type="button" className="lw-lift-press" onClick={press} data-testid="lift-press" aria-label={floor !== null ? `Call floor ${floor}` : "Go up"}>{floor !== null ? `Press ${floor} to go up` : "Go up"}</button>
      )}
      <button type="button" ref={btn} className="lw-lift-btn" data-on="0" onClick={press} tabIndex={-1} aria-hidden="true" data-testid="lift-button" />
      {snap.caption === "waiting" && (
        <div className="lw-lift-wait glass" role="status" aria-live="polite" data-testid="lift-wait">
          <p>{stalled ? "This is taking longer than it should." : waitLine(info?.stage, info?.retry)}</p>
          {slow && !stalled && <p>Still working. The photo walkthrough is ready now.</p>}
          {(stalled || slow) && <div>{stalled && <button type="button" onClick={onRetry} data-testid="lift-retry">Try again</button>}<button type="button" onClick={onPhoto} data-testid="lift-photo">Use the photo walkthrough instead</button></div>}
        </div>
      )}
      {snap.caption === "hint" && <p className="lw-lift-hint glass" data-testid="lift-hint">Walk to your entrance with <b>W A S D</b>, or choose a room below</p>}
      {snap.canSkip && <button type="button" className="lw-lift-skip" onClick={() => v.lift.skip()} data-testid="lift-skip">Skip the ride &rsaquo;</button>}
    </div>
  );
}
