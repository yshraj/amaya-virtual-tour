"use client";
// P7-E1: starts the home -> walkthrough bridge on an in-app plan -> walkthrough move (never on a URL that opens the walkthrough
// directly, so a shared link or a reload has no bridge). Any move away from the walkthrough cancels the bridge to the known state
// (the plan of the same home). A new move is a new intent (latest intent wins).
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Rect } from "@/components/hero/OrbitTurn";
import type { UnitInfo } from "@/lib/data/register";
import { bridgeEligibility, type BridgePhase } from "@/lib/walk/bridge";

export interface BridgeGeometry { src: string; from: Rect; to: Rect }
export interface BridgeIntent { id: number; unit: UnitInfo; guided: boolean; geo: BridgeGeometry; reduced: boolean; cancelled: boolean }

export function useWalkBridge(p: {
  enabled: boolean; view: string | null; unit: UnitInfo | null; reduced: boolean;
  geometry: (u: UnitInfo) => BridgeGeometry | null;
}) {
  const [intent, setIntent] = useState<BridgeIntent | null>(null);
  const [ready, setReady] = useState(false);
  const [phase, setPhase] = useState<BridgePhase | null>(null);
  const prev = useRef<string | null | undefined>(undefined);
  const counter = useRef(0);
  const geometry = useRef(p.geometry);
  geometry.current = p.geometry;

  // Polish D1: a layout effect, so the bridge is in the same paint as the plan leaving. With a plain effect one frame was painted with the
  // plan already gone and no bridge yet: the bright exterior and its home card flashed between the dark plan and the push.
  useLayoutEffect(() => {
    const was = prev.current;
    prev.current = p.view;
    if (p.view === "tour" && was === "plan") {
      if (!p.enabled || !p.unit) return;
      const e = bridgeEligibility(p.unit);
      const geo = e.enter ? geometry.current(p.unit) : null;
      if (!geo) return;
      counter.current += 1;
      setReady(false);
      setPhase(null);
      setIntent({ id: counter.current, unit: p.unit, guided: e.guided, geo, reduced: p.reduced, cancelled: false });
      return;
    }
    // Any move away from the walkthrough (Back, Escape, the plan or the home) cancels a bridge that is still running.
    if (p.view !== "tour") setIntent((i) => (i && !i.cancelled ? { ...i, cancelled: true } : i));
  }, [p.view, p.enabled, p.unit, p.reduced]);

  const gone = useCallback(() => { setIntent(null); setReady(false); setPhase(null); }, []);
  const walkShown = phase === "dissolve" || phase === "settled";
  return { intent, ready, setReady, phase, setPhase, walkShown, gone };
}
