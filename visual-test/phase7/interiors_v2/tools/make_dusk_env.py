#!/usr/bin/env python3
"""Evening window view: a GRADED version of the approved N4 east_mid day panorama (not a re-render; no city lights are invented beyond a few warm window dots).
Assumption logged in docs/amaya-interior-v2/logs/EXECUTION_LOG.md. python3 make_dusk_env.py in.png out.png
Sky pixels (blue-dominant, above the horizon) are replaced by a dusk gradient (warm horizon -> indigo zenith); the rest is darkened and cooled."""
import sys, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
src, dst = sys.argv[1], sys.argv[2]
a = np.asarray(Image.open(src).convert("RGB")).astype(np.float32) / 255.0
lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
H, W, _ = lin.shape
v = (np.arange(H) + 0.5) / H; lat = (0.5 - v) * np.pi            # +pi/2 up
lum = 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]
blue = lin[..., 2] / (lin[..., 0] + 1e-4)
sky = np.clip((blue - 1.04) / 0.25, 0, 1) * np.clip((lat[:, None] + 0.02) / 0.06, 0, 1) * np.clip((lum - 0.25) / 0.2, 0, 1)
t = np.clip(lat / (np.pi / 2), 0, 1)[:, None, None] ** 0.55
hor = np.array([0.95, 0.42, 0.20], np.float32); mid = np.array([0.22, 0.20, 0.45], np.float32); top = np.array([0.020, 0.035, 0.12], np.float32)
g = np.where(t < 0.35, hor * (1 - t / 0.35) + mid * (t / 0.35), mid * (1 - (t - 0.35) / 0.65) + top * ((t - 0.35) / 0.65)) * 0.9
g = np.broadcast_to(g, lin.shape)
ground = lin * np.array([0.065, 0.078, 0.115], np.float32)          # cooler, much darker city and park
out = ground * (1 - sky[..., None]) + g * sky[..., None]
# a few warm lit windows on the tall facades (deterministic sparse dots on mid-luminance, non-sky pixels) so the city does not read dead
rng = np.random.default_rng(7); m = (sky < 0.2) & (lum > 0.12) & (lat[:, None] > -0.35)
dots = (rng.random((H, W)) > 0.9965) & m
out[dots] += np.array([0.9, 0.55, 0.22], np.float32) * 0.6
out = np.clip(out, 0, 1)
enc = np.where(out <= 0.0031308, out * 12.92, 1.055 * out ** (1 / 2.4) - 0.055)
Image.fromarray((enc * 255 + 0.5).astype(np.uint8)).save(dst)
print("DUSK_ENV", dst, "sky fraction", round(float(sky.mean()), 3))
