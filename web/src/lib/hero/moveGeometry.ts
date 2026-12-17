"use client";

import type { Rect } from "@/lib/hero/types";
import { coverCrop, cropRect } from "@/lib/hero/idMask";

/** How long a move waits for its clip before it falls back to a crossfade. */
export const CLIP_WAIT_MS = 6000;
export const timeout = (ms: number) => new Promise<never>((_, rej) => window.setTimeout(() => rej(new Error("slow")), ms));
/** Screen rectangle of a whole frame shown as a centred cover (the pull-up's end frame, straight down at the site). */
export const skyRect = (W: number, H: number, vw: number, vh: number): Rect => cropRect(W, H, coverCrop(W, H, vw, vh, W / 2, H / 2));
export const rectOf = (r: Rect): Rect => ({ left: r.left, top: r.top, width: r.width, height: r.height });
