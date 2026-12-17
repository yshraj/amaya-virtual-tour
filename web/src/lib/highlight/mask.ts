/*
 * P7-B3: the per-still data the highlight shader needs: the pick mask as RG8 slot bytes (already decoded by lib/hero/idMask.ts,
 * read-only here) and the offline distance field (visual-test/phase7/highlight/make_sdf.py, web/public/media/highlight_p7/sdf/).
 * A missing or mismatched field returns null, so the caller keeps the legacy canvas path for that still.
 */
import type { IdMask } from "@/lib/hero/idMask";
import { slotBytes } from "@/lib/highlight/tokens";
import type { HlMask } from "@/lib/highlight/gl";

/** `/renders/H1d_id.png` -> `/media/highlight_p7/sdf/H1d_id_sdf.png` (the sdf folder sits beside the masks' own name). */
export function sdfUrlOf(maskUrl: string): string {
  const base = maskUrl.split("/").pop() ?? "";
  const name = base.replace(/\.png$/, "");
  return `/media/highlight_p7/sdf/${name}_sdf.png`;
}

/** Decode an 8-bit grey PNG to its R channel. Rejects when the size is not the mask's. */
export async function loadSdf(url: string, w: number, h: number): Promise<Uint8Array> {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  if (img.naturalWidth !== w || img.naturalHeight !== h) throw new Error(`sdf size ${img.naturalWidth}x${img.naturalHeight} != mask ${w}x${h}`);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = d[p] ?? 0;
  return out;
}

const cache = new WeakMap<IdMask, Promise<HlMask | null>>();

/** Shader inputs for a loaded pick mask, cached per mask. Resolves null when the field is missing (legacy path). */
export function hlMaskFor(mask: IdMask, maskUrl: string): Promise<HlMask | null> {
  let p = cache.get(mask);
  if (!p) {
    p = loadSdf(sdfUrlOf(maskUrl), mask.width, mask.height)
      .then((sdf) => ({ width: mask.width, height: mask.height, slotRG: slotBytes(mask.slot), sdf, slots: mask.homes + 8 }))
      .catch(() => null);
    cache.set(mask, p);
  }
  return p;
}
