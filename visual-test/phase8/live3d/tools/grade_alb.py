"""Marble albedo grade: the baked marble (colour-only diffuse pass) is pale grey with faint veins; the stills show white marble with bold veins because of the AgX Medium-High-Contrast look.
Local-contrast boost of luminance (tint kept): L' = clip((blur(L) + (L - blur(L)) * K1) * GAIN) in sRGB space, blur radius R px. Reads bake/out/alb_4096_64.png, writes bake/out/alb_graded.png (original kept)."""
import numpy as np, sys
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
K1 = float(sys.argv[1]) if len(sys.argv) > 1 else 1.8; GAIN = float(sys.argv[2]) if len(sys.argv) > 2 else 1.12; R = float(sys.argv[3]) if len(sys.argv) > 3 else 20
from PIL import ImageFilter
im = Image.open("bake/out/alb_4096_64.png").convert("RGB"); a = np.asarray(im).astype(np.float32) / 255.0
W_ = np.array([0.2126, 0.7152, 0.0722], np.float32); L = (a * W_).sum(-1); nz = L > 0.02
def box(x, r, ax):
    c = np.cumsum(np.pad(x, [(r + 1, r) if i == ax else (0, 0) for i in range(2)], mode="edge"), axis=ax, dtype=np.float64)
    n = 2 * r + 1; return ((np.take(c, range(n, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - n), axis=ax)) / n).astype(np.float32)
Lb = L.copy(); r_ = max(1, int(R * 0.6))
for _ in range(3): Lb = box(box(Lb, r_, 0), r_, 1)             # three box passes ~ Gaussian
print("L stats (non-empty): p5 %.3f p50 %.3f p95 %.3f" % tuple(np.percentile(L[nz], [5, 50, 95])))
L2 = np.clip((Lb + (L - Lb) * K1) * GAIN, 0.04, 0.97); g = np.where(nz, L2 / np.maximum(L, 1e-4), 1.0)[..., None]
out = np.clip(a * g, 0, 1); out[~nz] = a[~nz]
print("after: p5 %.3f p50 %.3f p95 %.3f" % tuple(np.percentile((out * W_).sum(-1)[nz], [5, 50, 95])))
Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save("bake/out/alb_graded.png")
