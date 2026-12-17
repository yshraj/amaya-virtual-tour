"use client";
// P7-E1: the home -> walkthrough bridge layer. The picture is the still itself, pushed (same fixed camera, longer lens) from the
// live still rectangle to the home's window; then the walkthrough dissolves in and the door badge settles. All timing comes from
// lib/walk/bridge.ts; this component only applies it on each frame and reports phase changes.
import { useEffect, useRef, useState } from "react";
import type { Rect } from "@/components/hero/OrbitTurn";
import {
  advanceBridge, bridgeGone, cancelBridge, labelShown, pictureOpacity, pushProgress, startBridge, walkVisible,
  type BridgePhase, type BridgeState, type DoorBadge,
} from "@/lib/walk/bridge";

export interface WalkBridgeProps {
  /** A new id per intent: a new id is a new bridge (latest intent wins). */
  id: number;
  src: string;
  from: Rect;
  to: Rect;
  reduced: boolean;
  /** The walkthrough is shown and settled (Tour2View reports it). */
  ready: boolean;
  /** Set when the intent was cancelled (Back, Escape, a click on the picture): the picture fades out to the known state. */
  cancelled: boolean;
  label: string;
  badge: DoorBadge;
  onPhase: (p: BridgePhase) => void;
  /** Called once a cancelled bridge has faded out (the host removes the layer). */
  onGone: () => void;
  /** A click on the picture cancels to the known state (the plan of the same home). */
  onCancel: () => void;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export default function WalkBridge(p: WalkBridgeProps) {
  const { id, src, from, to, reduced, ready, cancelled, label, badge, onPhase, onGone, onCancel } = p;
  const st = useRef<BridgeState | null>(null);
  const pic = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const [phase, setPhase] = useState<BridgePhase>("push");
  const [labelOn, setLabelOn] = useState(false);
  const labelRef = useRef(false);
  const [done, setDone] = useState(false);
  const cb = useRef({ onPhase, onGone });
  cb.current = { onPhase, onGone };
  const fromRef = useRef(from), toRef = useRef(to);
  fromRef.current = from; toRef.current = to;

  // A new intent (new id) starts a new bridge from the live still rectangle.
  useEffect(() => {
    const now = performance.now();
    st.current = startBridge(id, now, reduced, readyRef.current);
    setPhase(st.current.phase);
    labelRef.current = false;
    setDone(false);
    setLabelOn(false);
    cb.current.onPhase(st.current.phase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Cancel: the picture fades from where it is; a settled bridge has nothing to fade.
  useEffect(() => {
    if (!cancelled || !st.current) return;
    if (st.current.phase === "settled") { cb.current.onGone(); return; }
    st.current = cancelBridge(st.current, performance.now());
    setPhase("cancelled");
    cb.current.onPhase("cancelled");
  }, [cancelled]);

  // One frame loop per bridge: write the picture's rectangle and opacity directly, and report only phase changes.
  useEffect(() => {
    let raf = 0;
    const tick = (now: number) => {
      const s0 = st.current;
      if (!s0) { raf = requestAnimationFrame(tick); return; }
      const s = s0.phase === "cancelled" || s0.phase === "settled" ? s0 : advanceBridge(s0, now, readyRef.current);
      st.current = s;
      const k = reduced ? 0 : pushProgress(s, now);
      const f = fromRef.current, t = toRef.current;
      const pe = pic.current;
      if (pe) {
        pe.style.left = `${lerp(f.left, t.left, k)}px`;
        pe.style.top = `${lerp(f.top, t.top, k)}px`;
        pe.style.width = `${lerp(f.width, t.width, k)}px`;
        pe.style.height = `${lerp(f.height, t.height, k)}px`;
        pe.style.opacity = String(pictureOpacity(s, now));
      }
      if (layer.current) layer.current.dataset.walk = walkVisible(s) ? "1" : "0";
      if (s.phase !== s0.phase) { setPhase(s.phase); cb.current.onPhase(s.phase); }
      const lab = labelShown(s, now);
      if (lab !== labelRef.current) { labelRef.current = lab; setLabelOn(lab); }
      if (s.phase === "cancelled" && bridgeGone(s, now)) { setDone(true); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, reduced]);

  const settled = phase === "settled";
  const interactive = phase === "push" || phase === "hold" || phase === "dissolve";
  return (
    <div ref={layer} className={`walk-bridge is-${phase}`} data-testid="walk-bridge" data-phase={phase} data-walk="0"
      style={{ pointerEvents: interactive ? "auto" : "none", display: done ? "none" : undefined }}>
      {/* Polish D1: the plan's own dark ground, dissolving off the exterior as the push begins (plan -> building, not a cut) */}
      <div key={`veil-${id}`} className="walk-bridge-veil" aria-hidden="true" />
      <div ref={pic} className="walk-bridge-pic" data-testid="walk-bridge-pic" onClick={interactive ? onCancel : undefined}
        style={{ left: from.left, top: from.top, width: from.width, height: from.height }}>
        <img src={src} alt="" draggable={false} />
      </div>
      {labelOn && phase === "hold" && <p className="walk-bridge-label" role="status" data-testid="walk-bridge-label">{label}</p>}
      <aside className={`walk-badge${settled ? " is-on" : ""}`} data-testid="walk-badge" aria-label="This home" aria-hidden={settled ? undefined : true}>
        <p className="walk-badge-home">Home {badge.home}</p>
        <p className="walk-badge-type">{badge.type}</p>
        <p className="walk-badge-title">{badge.title}</p>
        <p className="walk-badge-area">{badge.area}</p>
      </aside>
    </div>
  );
}
