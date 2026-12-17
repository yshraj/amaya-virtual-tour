#!/usr/bin/env python3
"""Cut an equirect master (8192x4096 PNG from Blender) into the web tile pyramid.

  python3 make_tiles.py master.png OUT_DIR [--tile 512] [--q-tile 80] [--q-prev 82]

Writes OUT_DIR/p2k.webp (2048x1024), p4k.webp (4096x2048), t_<row>_<col>.webp (tile x tile, row 0 = top), meta.json.
The master is an 8-bit PNG that Blender already dithered when it converted from float (render.dither_intensity = 1.0): that stops the banding smooth
ceilings and walls show in 8-bit WebP. The dither is below one display level and is not film grain. Local only.
"""
import sys, os, json, subprocess
import numpy as np
from PIL import Image

args = [a for a in sys.argv[1:] if not a.startswith("--")]
src, out = args[0], args[1]
opt = lambda k, d: type(d)(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
T = opt("--tile", 512); QT = opt("--q-tile", 80); QP = opt("--q-prev", 82)
os.makedirs(out, exist_ok=True)

Image.MAX_IMAGE_PIXELS = None
im = Image.open(src); W, H = im.size
if im.mode != "RGB": im = im.convert("RGB")      # masters are 8-bit PNGs rendered with Blender's own dither (render.dither_intensity=1); a 16-bit master is read as its high byte
full8 = np.asarray(im).copy(); del im

def save(arr, path, q):
    Image.fromarray(arr, "RGB").save(path, "WEBP", quality=q, method=5)

save(np.asarray(Image.fromarray(full8).resize((2048, 1024), Image.LANCZOS)), os.path.join(out, "p2k.webp"), QP)
if W >= 4096: save(np.asarray(Image.fromarray(full8).resize((4096, 2048), Image.LANCZOS)), os.path.join(out, "p4k.webp"), QP)
rows, cols = H // T, W // T
tot = 0
for r in range(rows):
    for c in range(cols):
        p = os.path.join(out, f"t_{r}_{c}.webp"); save(full8[r * T:(r + 1) * T, c * T:(c + 1) * T], p, QT); tot += os.path.getsize(p)
json.dump(dict(w=W, h=H, tile=T, rows=rows, cols=cols, p2k="p2k.webp", p4k="p4k.webp" if W >= 4096 else None, tiles="t_{r}_{c}.webp",
               bytes_tiles=tot, source=os.path.basename(src)), open(os.path.join(out, "meta.json"), "w"))
print("TILES", out, W, H, f"{rows}x{cols}", "tiles", round(tot / 1e6, 2), "MB")
