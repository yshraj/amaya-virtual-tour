"use client";

/*
 * The experience shell (P7-A1: split out of Experience.tsx). It lays out the chrome slots in their original DOM order, so tab order and
 * stacking do not change: stage, top bar, controls, panel, overlays, status (live region, tooltip, toast), dialogs.
 */
import type { ReactNode, RefObject } from "react";

export interface ShellProps {
  mainRef: RefObject<HTMLElement | null>;
  attrs: Record<string, string | undefined>;
  stage: ReactNode; topBar: ReactNode; controls: ReactNode; panel: ReactNode; overlays: ReactNode; status: ReactNode; dialogs: ReactNode;
}

export default function ExperienceShell({ mainRef, attrs, stage, topBar, controls, panel, overlays, status, dialogs }: ShellProps) {
  return (
    <main ref={mainRef} className="app" {...attrs}>
      {/* keyboard users: the first Tab stop jumps over the picture controls to the panel where towers, floors and homes are chosen */}
      <a className="skip-link" href="#amaya-panel" onClick={(e) => { const t = document.getElementById("amaya-panel"); if (t) { e.preventDefault(); t.focus(); } }}>Skip to choosing a home</a>
      {stage}
      {topBar}
      {controls}
      {panel}
      {overlays}
      {status}
      {dialogs}
    </main>
  );
}
