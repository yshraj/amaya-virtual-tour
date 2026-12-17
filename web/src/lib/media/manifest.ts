"use client";

/*
 * P7-A3 media manifest reader. The manifest (public/data/media-manifest.json) is written by scripts/make-media-manifest.mjs from the
 * files on disk. The runtime reads only clip kinds and priorities from it for budget checks; loading decisions use clipKind() below,
 * which follows the same path rules as the script. Nothing here fetches a clip.
 */

export type ClipKind = "arrival" | "turn" | "location" | "gallery" | "aerial" | "walkthrough" | "other";
export type Priority = "arrival" | "intent" | "walkthrough";

export interface ManifestClip { path: string; bytes: number; kind: ClipKind; priority: Priority; tier: string; variant: "desktop" | "mobile"; width: number | null; height: number | null; durationS: number | null }
export interface MediaManifest {
  schema: number;
  clips: ManifestClip[];
  stills: { folder: string; files: number; bytes: number }[];
  totals: { clips: { count: number; bytes: number }; stills: { files: number; bytes: number }; byPriority: Record<string, { clips: number; bytes: number }> };
}

/** Kind of a clip URL or path (`/media/fly/L_loc0_fwd.mp4` -> location). Same rules as scripts/make-media-manifest.mjs. */
export function clipKind(url: string): ClipKind {
  const path = url.split("?")[0] ?? url;
  const rel = path.replace(/^\/?media\//, "");
  const name = rel.split("/").pop() ?? "";
  if (rel.startsWith("arrive/")) return "arrival";
  if (rel.startsWith("orbit/")) return "turn";
  if (rel.startsWith("fly/") && name.includes("_loc")) return "location";
  if (rel.startsWith("fly/")) return "gallery";
  if (rel.startsWith("aerial/")) return "aerial";
  if (rel.startsWith("tour2/") || rel.startsWith("tours/") || rel.startsWith("walk")) return "walkthrough";
  return "other";
}

let cached: Promise<MediaManifest | null> | null = null;
/** The manifest, fetched once. Null when it is missing or unreadable (the loaders do not depend on it). */
export function loadMediaManifest(): Promise<MediaManifest | null> {
  if (!cached) {
    cached = fetch("/data/media-manifest.json")
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<MediaManifest>; })
      .catch(() => { cached = null; return null; });
  }
  return cached;
}
