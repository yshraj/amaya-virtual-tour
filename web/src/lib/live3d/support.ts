/*
 * When does the buyer journey use the live 3D walk (baked simplex v2) instead of the panorama walkthrough?
 *
 * Owner decision 2026-12-08 (replaces U-1 for desktop): on a desktop-class device (a fine pointer and a window wider than 760 px) the simplex home
 * opens the live 3D walk by default, walked with W A S D or the arrows, drag to look, Shift to go faster, click the floor or a room to walk there.
 * Phones and touch devices keep the panorama walkthrough (scroll, Next/Back, room list) as their default. The panorama stays the fallback and the
 * alternative everywhere: ?walk=pano opens it (the "Photo walkthrough" switch writes it), and LiveWalk falls back to it on its own when WebGL2 or the
 * download fails. Live 3D exists only for the simplex home (the one baked model; every 3 BHK uses this representative walkthrough, as the panorama
 * tour does); duplex homes never get it. It stays labelled a prototype until it has been measured on the owner's minimum hardware.
 * ?walk=live forces it (testing on other devices); the legacy flags ?p7=0 and ?p7walk=0|1 keep the panorama.
 */
export type WalkKind = "simplex" | "duplex" | null;

function liveEnv(env?: { coarse: boolean; width: number }) {
  return env ?? (typeof window === "undefined" ? { coarse: true, width: 0 } : { coarse: window.matchMedia("(pointer: coarse)").matches, width: window.innerWidth });
}

/** Is the live 3D walk the one to show now? Asked for (?walk=live), or the default on a desktop-class device when the panorama was not asked for. */
export function liveWalkWanted(kind: WalkKind, search: string, env?: { coarse: boolean; width: number }): boolean {
  if (kind !== "simplex") return false;
  const q = new URLSearchParams(search);
  if (q.get("walk") === "pano") return false;
  if (q.get("p7") === "0" || q.has("p7walk")) return false;   // a panorama walkthrough was asked for explicitly (the classic explorer, or the scroll walk)
  if (q.get("walk") === "live") return true;
  return desktopClass(env);
}

/** A fine pointer and a window wider than 760 px: the devices on which live 3D is the default. Touch devices keep the panorama. */
export function desktopClass(env?: { coarse: boolean; width: number }): boolean {
  const e = liveEnv(env);
  return !e.coarse && e.width > 760;
}

/**
 * Is the "Walk in 3D (prototype)" entry on the panorama walkthrough on? It is the way back to live 3D for a desktop buyer who chose the photo
 * walkthrough. On by default since the owner decision of 2026-12-08 (live 3D is the desktop default); NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON=0 hides it.
 */
export const LIVE3D_BUTTON: boolean = process.env.NEXT_PUBLIC_AMAYA_LIVE3D_BUTTON !== "0";

/** Should the panorama walkthrough offer "Walk in 3D (prototype)"? Entry enabled, simplex home, desktop-class device, no legacy flag forcing the panorama. */
export function liveWalkOffered(kind: WalkKind, search: string, env?: { coarse: boolean; width: number }, buttonOn: boolean = LIVE3D_BUTTON): boolean {
  if (!buttonOn || kind !== "simplex") return false;
  const q = new URLSearchParams(search);
  if (q.get("p7") === "0" || q.has("p7walk")) return false;   // ?walk=pano still offers the entry: the buyer who chose the photo walkthrough can go back to the prototype
  return desktopClass(env);
}

let webgl2Probe: boolean | null = null;
/**
 * Whether a WebGL2 context can be made. Audit 2026-12-17: this used to create a new context on every call (three per walkthrough entry, each
 * kept until garbage collection, and browsers cap live contexts at about 16). The answer is cached for the page, and the probe's context is
 * released at once.
 */
export function webgl2Available(): boolean {
  if (webgl2Probe !== null) return webgl2Probe;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    webgl2Probe = !!gl;
    try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* nothing to release */ }
  } catch { webgl2Probe = false; }
  return webgl2Probe;
}
/** Test aid: forget the cached answer. */
export function resetWebgl2Probe(): void { webgl2Probe = null; }
