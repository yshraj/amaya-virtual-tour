/*
 * Pick mask for a pre-rendered hero still: the exact-colour Blender ID pass (data/cameras/<CAM>.json -> image.id).
 * Pixel encoding (see data/id_index.json): home index i -> RGB (i & 255, i >> 8, 0); tower architecture -> (0, 0, k).
 * Picking reads this image directly, so what the buyer clicks is exactly what Blender rendered (no WebGL needed).
 */
export interface IdIndex { ids: string[]; towerCodes: Record<string, number> }

export interface IdMask {
  width: number;
  height: number;
  /** Per pixel: slot 0 = nothing, 1..N = home index, N+k = tower architecture k. */
  slot: Uint16Array;
  homes: number;
  /** slot -> home id (undefined for nothing / architecture) */
  homeOf: (slot: number) => string | undefined;
  /** slot -> tower id (homes and architecture) */
  towerOf: (slot: number) => string | undefined;
  /** Bounding box of everything clickable, in mask pixels. */
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export async function loadIdMask(url: string, idx: IdIndex, towerOfHome: (id: string) => string | undefined): Promise<IdMask> {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const N = idx.ids.length;
  const slot = new Uint16Array(c.width * c.height);
  let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
  for (let i = 0, p = 0; i < slot.length; i++, p += 4) {
    const b = d[p + 2] ?? 0;
    const s = b ? N + b : (d[p] ?? 0) + 256 * (d[p + 1] ?? 0);
    slot[i] = s;
    if (s) {
      const x = i % c.width, y = (i / c.width) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  const towerByCode = new Map(Object.entries(idx.towerCodes).map(([t, k]) => [k, t]));
  return {
    width: c.width, height: c.height, slot, homes: N,
    homeOf: (s) => (s >= 1 && s <= N ? idx.ids[s - 1] : undefined),
    towerOf: (s) => (s >= 1 && s <= N ? towerOfHome(idx.ids[s - 1] ?? "") : s > N ? towerByCode.get(s - N) : undefined),
    bbox: { x0, y0, x1, y1 },
  };
}

/** Cover crop that keeps a focus point in view (centred cover when the focus is the image centre). Mask-pixel units. */
export function coverCrop(W: number, H: number, vw: number, vh: number, fx: number, fy: number) {
  const s = Math.max(vw / W, vh / H);
  const w = vw / s, h = vh / s;
  const x = Math.min(Math.max(fx - w / 2, 0), W - w);
  const y = Math.min(Math.max(fy - h / 2, 0), H - h);
  return { x, y, w, h, s };
}

/** Where a still sits on screen: focus on everything clickable (the towers), plus the side-panel / bottom-sheet insets and a touch pan.
 *  Used by the still itself and by the rotation clips, so a clip starts and ends exactly on its stills. */
export function focusCrop(W: number, H: number, vw: number, vh: number, bbox: IdMask["bbox"] | undefined, pan = 0, insetRight = 0, insetBottom = 0) {
  const sc = Math.max(vw / W, vh / H);
  const fx = (bbox ? (bbox.x0 + bbox.x1) / 2 : W / 2) + pan + insetRight / 2 / sc;
  const fy = (bbox ? (bbox.y0 + bbox.y1) / 2 : H / 2) + insetBottom / 2 / sc;
  return coverCrop(W, H, vw, vh, fx, fy);
}
/** Screen rectangle (CSS px, relative to the view box) of the whole image for a crop. */
export const cropRect = (W: number, H: number, c: ReturnType<typeof coverCrop>) => ({ left: -c.x * c.s, top: -c.y * c.s, width: W * c.s, height: H * c.s });

export type Crop = ReturnType<typeof coverCrop>;
export type Box = IdMask["bbox"];
/** A lens push: the box to frame and the zoom factor (1 = the still's normal framing). */
export interface Focus { box: Box; k: number }

/**
 * The crop after a lens push of factor k towards a box, kept inside the normal crop (the push goes into what is already framed).
 * For a fixed camera, a narrower crop of the still is exactly a longer lens: the same picture, nothing re-projected; the pick mask
 * and the highlight use the same crop, so selection stays pixel-exact.
 */
export function zoomCrop(c: Crop, f: Focus | null | undefined): Crop {
  if (!f || !(f.k > 1.001)) return c;
  const w = c.w / f.k, h = c.h / f.k;
  const fx = (f.box.x0 + f.box.x1) / 2, fy = (f.box.y0 + f.box.y1) / 2;
  const x = Math.min(Math.max(fx - w / 2, c.x), c.x + c.w - w), y = Math.min(Math.max(fy - h / 2, c.y), c.y + c.h - h);
  return { x, y, w, h, s: c.s * f.k };
}
export const lerpCrop = (a: Crop, b: Crop, t: number): Crop => {
  const w = a.w + (b.w - a.w) * t;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w, h: a.h + (b.h - a.h) * t, s: (a.s * a.w) / w };
};

const boxes = new WeakMap<IdMask, Map<string, Box | null>>();
/** Bounding box (mask pixels) of the slots a predicate accepts; cached per mask and key. Sampled every 2nd pixel. */
export function slotBox(mask: IdMask, key: string, keep: (slot: number) => boolean): Box | null {
  let m = boxes.get(mask);
  if (!m) { m = new Map(); boxes.set(mask, m); }
  if (m.has(key)) return m.get(key)!;
  const { width: w, height: h, slot } = mask;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const s = slot[y * w + x]!;
    if (s && keep(s)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const b = x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
  m.set(key, b);
  return b;
}

/** Push limits (the 2560 px / 1080 px stills stay sharp): tower, then floor. */
export const PUSH = { desktop: { tower: 1.3, floor: 1.5 }, phone: { tower: 1.15, floor: 1.25 } };
/**
 * Lens push for a selection on a view: a chosen tower is framed to about 85 % of the picture (never wider than the normal framing,
 * never past the limit); a chosen floor (or home) pushes further, centred on that floor of the tower. Nothing chosen: no push.
 */
export function selectionFocus(mask: IdMask, base: Crop, tower: string | null, floorHomes: Set<string> | null, phone: boolean): Focus | null {
  if (!tower) return null;
  const lim = phone ? PUSH.phone : PUSH.desktop;
  const tb = slotBox(mask, `t:${tower}`, (s) => mask.towerOf(s) === tower);
  if (!tb) return null;
  const kt = Math.min(lim.tower, Math.max(1, Math.min((0.85 * base.h) / (tb.y1 - tb.y0), (0.85 * base.w) / (tb.x1 - tb.x0))));
  if (!floorHomes || !floorHomes.size) return { box: tb, k: kt };
  const key = `f:${tower}:${[...floorHomes].sort().join(",")}`;
  const fb = slotBox(mask, key, (s) => { const h = mask.homeOf(s); return !!h && floorHomes.has(h); });
  if (!fb) return { box: tb, k: kt };
  // centre on the floor band, horizontally on the tower
  return { box: { x0: tb.x0, x1: tb.x1, y0: fb.y0, y1: fb.y1 }, k: Math.max(kt, lim.floor) };
}
