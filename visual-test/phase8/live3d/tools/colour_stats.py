"""Compare colour balance of the live capture vs the panorama crop at the same viewpoint (excluding window/sky-bright and very dark pixels).
Usage: python3 colour_stats.py LIVE_DIR  -> per-room median RGB, R/B ratio, mean luminance, and live/pano deltas."""
import sys, os, importlib.util, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
spec = importlib.util.spec_from_file_location("cmp", "tools/compare.py")
src = open("tools/compare.py").read().split("font = ImageFont")[0]; ns = {}; sys.argv = ["x"]; exec(src, ns)
crop, LOOK, PAN, SH = ns["crop"], ns["LOOK"], ns["PAN"], ns["SH"]
d = sys.argv[1] if len(sys.argv) > 1 else "v4"
live_dir = os.environ.get("LIVE", "v4")
rows = []
for nid, lon in LOOK.items():
    dd = f"{PAN}/{nid}"
    if not os.path.isdir(dd): continue
    f = sorted([x for x in os.listdir(dd) if x.endswith(".webp")], key=lambda x: -os.path.getsize(f"{dd}/{x}"))[0]
    pano = np.asarray(crop(f"{dd}/{f}", lon).resize((720, 450))).astype(np.float32) / 255
    live = np.asarray(Image.open(f"{SH}/{live_dir}/live_{nid}.png").convert("RGB").resize((720, 450))).astype(np.float32) / 255
    mask = np.ones((450, 720), bool); mask[:, :] = True; mask[330:, 130:600] = False   # drop the bottom nav pill of the live UI
    mask[:70, :] = False                                                                # and the top labels
    def stats(a):
        L = a @ np.array([0.2126, 0.7152, 0.0722], np.float32); m = mask & (L > 0.12) & (L < 0.85)
        med = np.median(a[m], axis=0); return med, float(L[mask].mean()), float(med[0] / med[2])
    pm, pl, pr = stats(pano); lm, ll, lr = stats(live)
    rows.append((nid, pm, lm, pr, lr, pl, ll)); print(f"{nid:4s} pano med {np.round(pm*255).astype(int)} R/B {pr:.2f} lum {pl:.2f} | live med {np.round(lm*255).astype(int)} R/B {lr:.2f} lum {ll:.2f} | dRB {lr-pr:+.2f} dLum {ll-pl:+.2f}")
print("mean dRB %+.3f  mean dLum %+.3f" % (np.mean([r[4]-r[3] for r in rows]), np.mean([r[6]-r[5] for r in rows])))
