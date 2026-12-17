/*
 * Coarse quality tier (stub). Baseline renderer is WebGL2 for every tier; WebGPU is out of scope.
 *
 * Today this only distinguishes mobile vs desktop and caps devicePixelRatio, matching the spike
 * (spike/web/src/ctx.js: Math.min(devicePixelRatio, mobile ? 1.5 : 2), antialias off on mobile).
 * Later tiers (low-end desktop, adaptive DPR from frame timings) can extend this without changing callers.
 * No GPU benchmark databases are fetched (e.g. drei's useDetectGPU downloads data from a CDN; do not use it).
 */

export type QualityTierName = "mobile" | "desktop";

export interface QualityTier {
  name: QualityTierName;
  /** Upper bound for the renderer pixel ratio. */
  maxDpr: number;
  /** [min, max] range passed to R3F <Canvas dpr>. */
  dpr: [number, number];
  antialias: boolean;
}

const TIERS: Record<QualityTierName, Omit<QualityTier, "dpr">> = {
  mobile: { name: "mobile", maxDpr: 1.5, antialias: false },
  desktop: { name: "desktop", maxDpr: 2, antialias: true },
};

/** Client-only. Falls back to "desktop" when called without a window (static export pre-render). */
export function detectQualityTier(): QualityTier {
  let name: QualityTierName = "desktop";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const narrow = window.matchMedia("(max-width: 820px)").matches;
    if (coarse && narrow) name = "mobile";
    else if (coarse && navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) <= 1024) name = "mobile";
  }
  const t = TIERS[name];
  const deviceDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const maxDpr = Math.min(deviceDpr, t.maxDpr);
  return { ...t, maxDpr, dpr: [1, Math.max(1, maxDpr)] };
}

/** True if the browser can create a WebGL2 context (checked on a throwaway canvas that is released immediately). */
export function supportsWebGL2(): boolean {
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2");
  if (!gl) return false;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return true;
}
