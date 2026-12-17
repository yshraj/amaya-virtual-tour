"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { resolveShot, useAmaya, type Shot } from "@/lib/data/useAmaya";
import { useViewport } from "@/lib/hero/assets";
import { replaceSelection, useSelectionStore, type ViewMode } from "@/lib/state/store";
import { LIGHT_LABEL, MENU_REPLAY, MENU_PRESENT, viewRowLabel } from "@/components/experience/text";
import { warmArrivalClip } from "@/components/experience/useOpening";

/*
 * The site navigation (design system "drawing set, quieter"). One row: the wordmark, three places (Towers, Find a home, Story),
 * then the two things that are not places: Views (how the building is seen, and when) and Enquire, which is the one filled
 * button and is present on every screen. Everything else lives in the Views menu. On a phone the places move into that menu so
 * the row keeps the wordmark, Find a home, Enquire and the menu within 412 px.
 */

const PRESET_ORDER = ["morning", "day", "golden", "sunset", "blue", "night"] as const;

export interface SiteNavProps {
  phone: boolean; mode: ViewMode; ctx: ReactNode;
  findOpen: boolean; storyOpen: boolean;
  onTowers: () => void; onFind: () => void; onStory: () => void; onEnquire: () => void; onMode: (v: ViewMode) => void;
  chips: Shot[]; curStop: boolean; shot: string | null; onView: (s: Shot) => void;
  onReplay?: () => void; landingSet?: "L" | "P" | null;
  /** W6: starts the presenter story (the Views menu). */
  onPresent?: () => void;
  /** True only while a night render of the current view is the picture (BUG-04: the note used to follow the URL, not the picture). */
  nightLit?: boolean;
}

export default function SiteNav(p: SiteNavProps) {
  const { phone, mode, findOpen, storyOpen } = p;
  const light = useSelectionStore((s) => s.light);
  const atTowers = mode === "hero" && !findOpen && !storyOpen;
  // The glass pill refracts what is behind it only on Chromium (SVG backdrop filter); everywhere else it is the plain blur.
  const [refract, setRefract] = useState(false);
  // Fix phase (BUG-06): the 3D walkthrough action sits under whatever the navigation stack currently shows (pill, crumbs, note),
  // measured, instead of at a fixed offset the crumbs could run into.
  const head = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = head.current;
    if (!el) return;
    const root = document.documentElement;
    const put = () => root.style.setProperty("--sn-stack-bottom", `${Math.ceil(el.getBoundingClientRect().bottom)}px`);
    put();
    const ro = new ResizeObserver(put);
    ro.observe(el);
    window.addEventListener("resize", put);
    return () => { ro.disconnect(); window.removeEventListener("resize", put); root.style.removeProperty("--sn-stack-bottom"); };
  }, []);
  useEffect(() => { try { setRefract(/Chrome\/|Edg\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent) && CSS.supports("backdrop-filter", "url(#a)")); } catch { /* plain blur */ } }, []);
  return (
    <header ref={head} className="topbar sn ui-layer" data-testid="site-nav" data-refract={refract ? "on" : undefined}>
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
        <filter id="amaya-refract" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.006 0.02" numOctaves="2" seed="7" result="noise" />
          <feGaussianBlur in="noise" stdDeviation="2" result="soft" />
          <feDisplacementMap in="SourceGraphic" in2="soft" scale="26" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="sn-row">
        <button className="sn-brand" onClick={p.onTowers} aria-label="AMAYA, back to the towers"><Wordmark className="sn-wordmark" /></button>
        {!phone && (
          <nav className="sn-links" aria-label="Main">
            <button className="sn-link" aria-current={atTowers ? "page" : undefined} onClick={p.onTowers}>Towers</button>
            <button className="sn-link" aria-current={findOpen ? "page" : undefined} onClick={p.onFind}>Find a home</button>
            <button className="sn-link" aria-current={storyOpen ? "page" : undefined} onClick={p.onStory}>Story</button>
          </nav>
        )}
        <div className="sn-end">
          {phone && <button className="sn-link sn-find" aria-current={findOpen ? "page" : undefined} onClick={p.onFind}>Find a home</button>}
          <ViewsMenu {...p} />
          <button className="sn-enquire" onClick={p.onEnquire}>Enquire</button>
        </div>
      </div>
      {p.ctx}
      {mode === "hero" && p.nightLit && <p className="sn-tod-note" data-testid="light-note">Night lighting is illustrative</p>}
    </header>
  );
}

/** The Views menu: exterior views, time of day, and the rest (location, replay). One panel, one button; Escape closes it and returns focus. */
function ViewsMenu({ phone, mode, chips, curStop, shot, onView, onMode, onTowers, onStory, onReplay, landingSet, onPresent }: SiteNavProps) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const { data } = useAmaya();
  const vp = useViewport();
  const light = useSelectionStore((s) => s.light);
  const shotObj = data && vp && shot ? resolveShot(data.shots, shot, vp.orientation) : undefined;
  const presets = shotObj?.tod ?? [];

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
  const pick = (fn: () => void) => () => { setOpen(false); fn(); };
  const warmReplay = () => { if (landingSet && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) warmArrivalClip(landingSet); };
  const day = light && presets.includes(light) ? light : "day";

  return (
    <div className="sn-menu-wrap">
      <button ref={btn} className="sn-menu-btn" aria-expanded={open} aria-haspopup="true" aria-controls={open ? id : undefined} onClick={() => (open ? close() : setOpen(true))}>
        {phone ? "Menu" : "Views"}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
      </button>
      {open && (
        <div id={id} ref={panel} className="sn-menu" role="group" aria-label={phone ? "Menu" : "Views"}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}>
          {phone && (
            <section className="sn-menu-sec">
              <button aria-pressed={mode === "hero"} onClick={pick(onTowers)}>Towers</button>
              <button onClick={pick(onStory)}>Story</button>
            </section>
          )}
          {mode === "hero" && chips.length > 0 && (
            <section className="sn-menu-sec">
              <h2 className="sn-menu-h">View the towers from</h2>
              {chips.map((s) => {
                const on = s.role === "hero" ? curStop : s.id === shot;
                return <button key={s.id} aria-pressed={on} onClick={pick(() => onView(s))}>{viewRowLabel(s)}</button>;
              })}
            </section>
          )}
          {mode === "hero" && presets.length > 0 && (   /* BUG-04: no Time of day row (and no explanation) where no renders exist */
            <section className="sn-menu-sec sn-menu-row">
              <h2 className="sn-menu-h">Time of day</h2>
              {PRESET_ORDER.filter((q) => q === "day" || presets.includes(q)).map((q) => (
                  <button key={q} aria-pressed={day === q} onClick={pick(() => replaceSelection({ light: q === "day" ? null : (q as Exclude<typeof light, null>) }))}>{LIGHT_LABEL[q]}</button>
                ))}
            </section>
          )}
          <section className="sn-menu-sec">
            <button aria-pressed={mode === "location"} onClick={pick(() => onMode("location"))}>Location map</button>
            {onReplay && landingSet && <button onPointerEnter={warmReplay} onFocus={warmReplay} onPointerDown={warmReplay} onClick={pick(onReplay)}>{MENU_REPLAY}</button>}
            {onPresent && <button onClick={pick(onPresent)} data-testid="menu-present">{MENU_PRESENT}</button>}
          </section>
        </div>
      )}
    </div>
  );
}
