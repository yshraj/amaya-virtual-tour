"""Duplex sheet grid: crop the official duplex lower/upper sheet by LOCAL metres and overlay a labelled grid.

Usage: python3 sheet_grid_duplex.py lower|upper x0 y0 x1 y1 out.jpg [scale_px_per_m=110]
Also importable: disp_to_m(level, dx, dy) converts a point read from the 2296-px-wide display view to local metres.

Frame (shared by both levels, see docs/amaya-interior-v2/shell/DUPLEX_NOTES.md):
  full-resolution sheet 4752 x 3328 px; display view 2296 px wide, so disp * 4752/2296 = full px.
  scale 194.1 full px per metre (fitted on the printed lift interior 8'6" and bedroom 17'6" x 12'3").
  origin O = lower sheet full px (1014, 2908) = south-west interior corner of Bedroom-1.
  local x = (px_common - 1014) / 194.1 (east), local y = (2908 - py_common) / 194.1 (north).
  The upper sheet is drawn 58.5 full px further west than the lower one (lift walls and stair line up after this shift):
  px_common = px_sheet + (58.5, 0) for the upper sheet; 0 for the lower.
"""
import sys, math
from PIL import Image, ImageDraw

K = 4752 / 2296.0
PPM = 194.1
OX, OY = 1014.0, 2908.0
SHIFT = {"lower": (0.0, 0.0), "upper": (58.5, 0.0)}
SRC = {
    "lower": "/Users/yashdarji/finley-re/amaya-research/screenshots/04-floor-plans/duplex-lower-5369sqft.png",
    "upper": "/Users/yashdarji/finley-re/amaya-research/screenshots/04-floor-plans/duplex-upper-5369sqft.png",
}


def m_to_sheet_px(level, x, y):
    sx, sy = SHIFT[level]
    return ((OX + x * PPM) - sx, (OY - y * PPM) - sy)


def disp_to_m(level, dx, dy):
    """Point read from the 2296-wide display view -> local metres (x east, y north)."""
    fx, fy = dx * K, dy * K
    sx, sy = SHIFT[level]
    return ((fx + sx - OX) / PPM, (OY - (fy + sy)) / PPM)


def main():
    level = sys.argv[1]
    x0, y0, x1, y1 = (float(v) for v in sys.argv[2:6])
    out = sys.argv[6]
    S = float(sys.argv[7]) if len(sys.argv) > 7 else 110.0
    im = Image.open(SRC[level]).convert("RGB")
    a = m_to_sheet_px(level, x0, y1)
    b = m_to_sheet_px(level, x1, y0)
    crop = im.crop((int(a[0]), int(a[1]), int(b[0]), int(b[1])))
    W, H = int((x1 - x0) * S), int((y1 - y0) * S)
    crop = crop.resize((W, H), Image.LANCZOS)
    d = ImageDraw.Draw(crop)
    X = lambda x: (x - x0) * S
    Y = lambda y: (y1 - y) * S
    for k in range(math.ceil(x0 * 2), math.floor(x1 * 2) + 1):
        x = k / 2
        whole = k % 2 == 0
        d.line([(X(x), 0), (X(x), H)], fill=(255, 0, 0) if whole else (255, 150, 150), width=1)
        if whole:
            d.text((X(x) + 2, 2), f"{x:g}", fill=(200, 0, 0))
    for k in range(math.ceil(y0 * 2), math.floor(y1 * 2) + 1):
        y = k / 2
        whole = k % 2 == 0
        d.line([(0, Y(y)), (W, Y(y))], fill=(0, 0, 255) if whole else (150, 150, 255), width=1)
        if whole:
            d.text((2, Y(y) + 2), f"{y:g}", fill=(0, 0, 200))
    crop.save(out, quality=90)
    print("saved", out, crop.size)


if __name__ == "__main__":
    main()
