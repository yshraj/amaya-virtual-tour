"use client";

import "@/styles/shell.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { resolveShot, useAmaya, type Shot } from "@/lib/data/useAmaya";
import { useViewport } from "@/lib/hero/assets";
import { replaceSelection, useSelectionStore, type ViewMode } from "@/lib/state/store";
import {
  LIGHT_LABEL, LIGHT_OFF_REASON, MENU_BUTTON, MENU_ELSEWHERE, MENU_IMAGES, MENU_LABEL, MENU_LOCATION, MENU_REPLAY, MENU_STORY, MENU_TIME, MENU_VIEWS, viewRowLabel,
} from "@/components/experience/text";
import { warmArrivalClip } from "@/components/experience/useOpening";

const PRESET_ORDER = ["morning", "day", "golden", "sunset", "blue", "night"] as const;

export interface ShellMenuProps {
  mode: ViewMode; onMode: (v: ViewMode) => void; chips: Shot[]; curStop: boolean; shot: string | null; onView: (s: Shot) => void; onStory?: () => void;
  /** P7-A3: replays the arrival film. Passed only on the landing view (the control is hidden otherwise). */
  onReplay?: () => void; landingSet?: "L" | "P" | null;
}

/**
 * P7-C1 Menu (06 section 2.4): one quiet panel for everything secondary. Views (exterior only), Time of day (only the times this view has),
 * and Elsewhere (images, location, story). Opening the panel moves no camera; choosing an item closes it and does what that item says.
 * Escape closes it and returns focus to the Menu button. The Menu's contents and the order of the groups follow section 2.4.
 */
export default function ShellMenu({ mode, onMode, chips, curStop, shot, onView, onStory, onReplay, landingSet }: ShellMenuProps) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const { data } = useAmaya();
  const vp = useViewport();
  const light = useSelectionStore((s) => s.light);
  const shotObj = data && vp && shot ? resolveShot(data.shots, shot, vp.orientation) : undefined;
  const presets = shotObj?.tod ?? [];
  const timeOff = presets.length === 0;

  // Focus moves into the panel on open, and a press outside closes it.
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && (panel.current?.contains(t) || btn.current?.contains(t))) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const close = () => { setOpen(false); btn.current?.focus(); };
  const warmReplay = () => {
    if (landingSet && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) warmArrivalClip(landingSet);
  };
  const pick = (fn: () => void) => () => { setOpen(false); fn(); };
  // Images from the Menu uses the same rule as the top bar: over the images it closes any open stage (plan, walkthrough, outlook, story).
  const images = () => (mode === "hero" ? useSelectionStore.getState().setSelection({ view: null, room: null }) : onMode("hero"));

  const timeRows: ReactNode = presets.length === 0 ? null : (
    <div className="p7-menu-group" role="group" aria-label={MENU_TIME}>
      {PRESET_ORDER.filter((p) => p === "day" || presets.includes(p)).map((p) => {
        const on = (light && presets.includes(light) ? light : "day") === p;
        return (
          <button key={p} aria-pressed={on} onClick={pick(() => replaceSelection({ light: p === "day" ? null : (p as Exclude<typeof light, null>) }))}>
            {LIGHT_LABEL[p]}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <button ref={btn} className="p7-menu-btn" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => (open ? close() : setOpen(true))}>
        {MENU_BUTTON}
      </button>
      {open && (
        <div id={id} ref={panel} className="p7-menu" role="group" aria-label={MENU_LABEL}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
          {mode === "hero" && chips.length > 0 && (
            <section className="p7-menu-section">
              <h2 className="p7-menu-h">{MENU_VIEWS}</h2>
              <div className="p7-menu-group" role="group" aria-label={MENU_VIEWS}>
                {chips.map((s) => {
                  const on = s.role === "hero" ? curStop : s.id === shot;
                  return <button key={s.id} aria-pressed={on} onClick={pick(() => onView(s))}>{viewRowLabel(s)}</button>;
                })}
              </div>
            </section>
          )}
          {mode === "hero" && (
            <section className="p7-menu-section">
              <h2 className="p7-menu-h">{MENU_TIME}</h2>
              {timeOff ? <p className="p7-menu-note">{LIGHT_OFF_REASON}</p> : timeRows}
            </section>
          )}
          <section className="p7-menu-section">
            <h2 className="p7-menu-h">{MENU_ELSEWHERE}</h2>
            <div className="p7-menu-group" role="group" aria-label={MENU_ELSEWHERE}>
              <button aria-pressed={mode === "hero"} onClick={pick(images)}>{MENU_IMAGES}</button>
              <button aria-pressed={mode === "location"} onClick={pick(() => onMode("location"))}>{MENU_LOCATION}</button>
              {onStory && <button onClick={pick(onStory)}>{MENU_STORY}</button>}
              {onReplay && landingSet && (
                // P7-A3: the clip is fetched on hover, focus or press only (never on landing); reduced motion fetches nothing.
                <button onPointerEnter={warmReplay} onFocus={warmReplay} onPointerDown={warmReplay} onClick={pick(onReplay)}>{MENU_REPLAY}</button>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
