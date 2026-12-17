"""Crop the official simplex sheet by LOCAL metres and overlay a labelled grid (1 m lines, 0.5 m ticks), so furniture and door positions can be read in the shell frame.
Usage: python3 sheet_grid.py x0 y0 x1 y1 out.jpg [scale_px_per_m=110]
Frame: displayed sheet 2296 px wide at 89.1 px/m: local x = (px-1332)/89.1, local y = (1378-py)/89.1 (px on the 2296-wide image); the file on disk is 4752 wide (x2.0697)."""
import sys
from PIL import Image, ImageDraw
SRC = "/Users/yashdarji/finley-re/amaya-research/screenshots/04-floor-plans/3bhk-simplex-2627sqft.png"
K = 4752 / 2296.0; PPM = 89.1
def to_px(x, y): return ((x * PPM + 1332) * K, (1378 - y * PPM) * K)
x0, y0, x1, y1 = (float(v) for v in sys.argv[1:5]); out = sys.argv[5]; S = float(sys.argv[6]) if len(sys.argv) > 6 else 110.0
im = Image.open(SRC).convert("RGB")
a = to_px(x0, y1); b = to_px(x1, y0)
crop = im.crop((int(a[0]), int(a[1]), int(b[0]), int(b[1])))
W = int((x1 - x0) * S); H = int((y1 - y0) * S); crop = crop.resize((W, H), Image.LANCZOS)
d = ImageDraw.Draw(crop)
import math
def X(x): return (x - x0) * S
def Y(y): return (y1 - y) * S
for k in range(math.ceil(x0 * 2), math.floor(x1 * 2) + 1):
    x = k / 2; whole = (k % 2 == 0)
    d.line([(X(x), 0), (X(x), H)], fill=(255, 0, 0) if whole else (255, 150, 150), width=1)
    if whole: d.text((X(x) + 2, 2), f"{x:g}", fill=(200, 0, 0))
for k in range(math.ceil(y0 * 2), math.floor(y1 * 2) + 1):
    y = k / 2; whole = (k % 2 == 0)
    d.line([(0, Y(y)), (W, Y(y))], fill=(0, 0, 255) if whole else (150, 150, 255), width=1)
    if whole: d.text((2, Y(y) + 2), f"{y:g}", fill=(0, 0, 200))
crop.save(out, quality=90); print("saved", out, crop.size)
