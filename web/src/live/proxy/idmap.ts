/*
 * ID buffer encoding and registration maths (pure). Mirrors P2 (docs/amaya-rethink-2026-11-30/prototypes/p2-registered-proxy):
 *   home index i (1-based, as in data/id_index.json) -> RGB (i & 255, (i >> 8) & 255, 0)
 *   tower architecture -> RGB (0, 0, k), k from id_index.towerCodes
 * P2 measured IoU 1.000 per home with this encoding. Readback rows from WebGL are bottom-up and must be flipped.
 */

/** Label space: 0 = none, 1..999 = home index, 1000 + k = tower architecture k. */
export const TOWER_LABEL_BASE = 1000;

export function encodeHome(index: number): [number, number, number] {
  return [index & 255, (index >> 8) & 255, 0];
}

export function encodeTower(code: number): [number, number, number] {
  return [0, 0, code];
}

/** Decode an RGBA buffer (rows top-down when flipRows is false, bottom-up when true) into labels. */
export function labelsFromRGBA(data: ArrayLike<number>, W: number, H: number, flipRows: boolean): Int32Array {
  const out = new Int32Array(W * H);
  for (let y = 0; y < H; y++) {
    const sy = flipRows ? H - 1 - y : y;
    for (let x = 0; x < W; x++) {
      const s = (sy * W + x) * 4;
      const r = data[s]!, g = data[s + 1]!, b = data[s + 2]!;
      out[y * W + x] = b > 0 ? TOWER_LABEL_BASE + b : r | g ? r + 256 * g : 0;
    }
  }
  return out;
}

/**
 * Cover fit of an image (imgW x imgH) into a viewport (vw x vh), the same maths as web/src/lib/rendering/registeredCamera.ts
 * visibleRect(). Returns the visible rectangle in image pixels and the scale (viewport px per image px).
 */
export interface VisibleRect { x: number; y: number; w: number; h: number; scale: number }

export function coverRect(imgW: number, imgH: number, vw: number, vh: number): VisibleRect {
  const s = Math.max(vw / imgW, vh / imgH);
  const w = vw / s;
  const h = vh / s;
  return { x: (imgW - w) / 2, y: (imgH - h) / 2, w, h, scale: s };
}

/** Viewport pixel (top-left origin) to normalised image coordinates in [0,1] for a cover fit. */
export function viewportToImageUv(px: number, py: number, imgW: number, imgH: number, vw: number, vh: number): { u: number; v: number } {
  const r = coverRect(imgW, imgH, vw, vh);
  const ix = r.x + px / r.scale;
  const iy = r.y + py / r.scale;
  return { u: ix / imgW, v: iy / imgH };
}

/** Label at a normalised image position (top-down rows). Returns 0 outside the buffer. */
export function labelAtUv(labels: Int32Array, W: number, H: number, u: number, v: number): number {
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return 0;
  const x = Math.min(W - 1, Math.floor(u * W));
  const y = Math.min(H - 1, Math.floor(v * H));
  return labels[y * W + x] ?? 0;
}

/**
 * Per-slot texture coordinates for a cover fit: tex = off + viewportUv * scl. Used by the FrameEngine shader so that
 * every texture (ring frame or still) lines up with the proxy frustum.
 */
export function coverTexTransform(texW: number, texH: number, vw: number, vh: number): { off: [number, number]; scl: [number, number] } {
  const r = coverRect(texW, texH, vw, vh);
  return { off: [r.x / texW, r.y / texH], scl: [r.w / texW, r.h / texH] };
}
