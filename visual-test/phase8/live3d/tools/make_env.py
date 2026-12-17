"""Composite window-outlook equirect that reproduces the Blender world seen by camera rays (kit2.world_multi): east / west / north panoramas blended by direction.
Same conventions: Blender equirect (+x = image centre, u = 0.5 - atan2(y, x)/2pi), Mapping rotation about Z, E-then-W-then-N mix chain. Reads the existing images only."""
import numpy as np, sys
from PIL import Image
Image.MAX_IMAGE_PIX = None
ROOT = "/Users/yashdarji/finley-re"; OL = ROOT + "/web/public/media/outlook/"
src = {"E": ROOT + "/visual-test/phase7/interiors_v2/env/env_east_mid.png", "W": OL + "west_mid.webp", "N": OL + "north_mid.webp"}
ROT = {"E": 0.0, "W": 180.0, "N": 270.0}; AX = {"E": (0, 1.0), "W": (0, -1.0), "N": (1, 1.0)}
W, H = 4096, 2048
img = {k: np.asarray(Image.open(v).convert("RGB")).astype(np.float32) / 255.0 for k, v in src.items()}
for k, v in img.items(): print(k, v.shape, round(float(v.mean()), 3))
u = (np.arange(W) + 0.5) / W; v_ = (np.arange(H) + 0.5) / H
U, V = np.meshgrid(u, v_)
az = -(U - 0.5) * 2 * np.pi            # atan2(y, x)
lat = (0.5 - V) * np.pi
D = np.stack([np.cos(lat) * np.cos(az), np.cos(lat) * np.sin(az), np.sin(lat)], -1)
def sample(im, d):
    a = -np.arctan2(d[..., 1], d[..., 0]) / (2 * np.pi) + 0.5; l = np.arctan2(d[..., 2], np.hypot(d[..., 0], d[..., 1])) / np.pi + 0.5
    h, w, _ = im.shape; x = np.clip((a * w - 0.5), 0, w - 1.001); y = np.clip(((1 - l) * h - 0.5), 0, h - 1.001)
    x0 = x.astype(int); y0 = y.astype(int); fx = (x - x0)[..., None]; fy = (y - y0)[..., None]
    return (im[y0, x0] * (1 - fx) * (1 - fy) + im[y0, x0 + 1] * fx * (1 - fy) + im[y0 + 1, x0] * (1 - fx) * fy + im[y0 + 1, x0 + 1] * fx * fy)
col = None; acc = None
for k in ("E", "W", "N"):
    t = np.radians(ROT[k]); c, s = np.cos(t), np.sin(t)
    d2 = np.stack([D[..., 0] * c - D[..., 1] * s, D[..., 0] * s + D[..., 1] * c, D[..., 2]], -1)
    ax, sg = AX[k]; w = np.clip((D[..., ax] * sg - 0.3) * 2.0, 0, 1); c_ = sample(img[k], d2)
    if col is None: col, acc = c_, w
    else:
        tot = acc + w; tt = (w / (tot + 1e-5))[..., None]; col = col + (c_ - col) * tt; acc = tot
out = (np.clip(col, 0, 1) * 255 + 0.5).astype(np.uint8)
Image.fromarray(out).resize((2048, 1024), Image.LANCZOS).save("env_multi.jpg", quality=90); print("wrote env_multi.jpg")
