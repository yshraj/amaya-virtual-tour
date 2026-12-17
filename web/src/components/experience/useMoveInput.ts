"use client";

import { useEffect, type MutableRefObject } from "react";
import { LOCATION, baseStop, nextStop, turnClip, type Dir, type Step } from "@/lib/hero/orbit";
import type { AmayaData, Shot } from "@/lib/data/useAmaya";
import { resolveShot } from "@/lib/data/useAmaya";
import type { useViewport } from "@/lib/hero/assets";
import type { MoveEngine } from "@/lib/hero/moveEngine";

type Vp = ReturnType<typeof useViewport>;

/**
 * Input that moves the camera: the arrows and swipe (rotate), the gallery chips and "Four sides" (goView). Every press goes to the
 * engine's act, which decides whether it starts, extends, or reverses a move.
 */
export function useMoveInput(a: {
  eng: MoveEngine; data: AmayaData | null | undefined; vp: Vp; stops: Shot[]; curStop: Shot | undefined; shotRef: MutableRefObject<Shot | undefined>;
  dialog: null | "credits" | "enquire"; selView: string | null | undefined; arrival: string; opening: string;
}) {
  const { eng, data, vp, stops, curStop, shotRef, dialog, selView, arrival, opening } = a;
  const { busy, pending, plan, flying, act, active, armedLayer, heading, chainInto, setLayer, shotById } = eng;
  const turnDir = (url: string): Dir | 0 => (url.includes("/media/orbit/") ? (url.endsWith("_fwd.mp4") ? 1 : -1) : 0);
  /**
   * ‹ › and arrow keys: one side per press (steps > 1 for the hidden-home hint), shortest way round. While the camera turns round the
   * towers, a press the same way adds one more side to the journey, and a press the other way first takes the last added side off again
   * or, when there is none, turns the camera back from the frame on screen.
   */
  const rotate = (dir: Dir, steps = 1) => {
    if (stops.length < 2) return;
    const a = active();
    const arm = armedLayer();
    const last: Step | null = plan.current.length ? plan.current[plan.current.length - 1]! : arm ? { url: arm.url, to: arm.target }
      : flying.current ?? (a ? { url: a.url, to: a.target } : null);
    if (busy.current && !pending.current && steps === 1 && last && turnDir(last.url)) {
      if (turnDir(last.url) === dir) {
        const from = shotById(last.to);
        if (plan.current.length >= stops.length - 1 || !from?.orbitSet || from.stop === undefined) return;
        const step = { url: turnClip(from.orbitSet, from.stop, dir, stops.length), to: nextStop(stops, from, dir).id };
        chainInto([step]);
        plan.current.push(step);
        if (a && !a.hold && a.target !== LOCATION) setLayer(a.id, { hold: true });
        return;
      }
      if (plan.current.length) { plan.current.pop(); return; }
      if (!flying.current && a) { act({ kind: "stop", id: a.origin }); return; }   // turn back from here
    }
    let t = shotById(busy.current ? heading() : shotRef.current?.id);
    if (!t) return;
    // T4-01 (T3-07): a gallery view (not one of the four sides) is where the camera is heading or stands: the press continues from that view's
    // side, instead of returning silently. The press still goes through act (the engine decides start, extend or reverse).
    if (!stops.some((s) => s.id === t!.id)) {
      const side = stops.find((s) => s.stop !== undefined && s.stop === baseStop(t!));
      if (!side) return;
      t = side;
    }
    for (let i = 0; i < steps; i++) t = nextStop(stops, t, dir);
    act({ kind: "stop", id: t.id });
  };
  /** Gallery chips and "Four sides": one continuous camera move to that view (out of a gallery view, round, and out again). */
  const goView = (chip: Shot) => {
    if (!data || !vp) return;
    const h = busy.current ? heading() : shotRef.current?.id ?? null;
    const base = shotById(h === LOCATION ? active()?.origin : h);
    if (!base) return;
    const t = chip.role === "hero"
      ? (base.stop !== undefined ? base : stops.find((x) => x.stop === baseStop(base)) ?? resolveShot(data.shots, null, vp.orientation))
      : resolveShot(data.shots, chip.id, vp.orientation);
    if (!t || (!busy.current && t.id === base.id)) return;
    act({ kind: "view", id: t.id });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An open view (walkthrough, photo tour, plan, outlook, story, location) owns the keys: the towers behind it do not turn.
      if (dialog || selView || !curStop) return;
      if (arrival === "full" && opening !== "done") return;             // the descent is playing: a key only speeds it up
      const el = e.target as HTMLElement | null;
      if (el && (el.closest("input, textarea, select, [role=dialog]") || el.isContentEditable)) return;
      if (e.key === "ArrowRight") { e.preventDefault(); rotate(1); } else if (e.key === "ArrowLeft") { e.preventDefault(); rotate(-1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rotate, dialog, selView, curStop, arrival, opening]);
  return { rotate, goView };
}
