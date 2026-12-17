"""G1 (2026-12-10) step 2 (system python3 with numpy + PIL): lightmap UV overlap / padding check on the .npz from g1_uv_dump.py (final 4096 atlas layout).
Every island is rasterised (pixel centres, PIL polygon) into an ID image and a coverage count.
  overlap_px : pixels hit by two or more different islands (a texel shared by unrelated surfaces).
  touch_px   : pixels with a 4-neighbour owned by a different island (padding < 1 texel). Planar fields (slats, false ceiling) are meant to touch.
Islands too small to hit any pixel centre are marked at their centroid pixel and counted (tiny_islands).
Usage: python3 g1_uv_overlap.py in.npz out.json out.png [ATLAS=4096]"""
import sys, json, math, numpy as np
from PIL import Image, ImageDraw
src, OUT, PNG = sys.argv[1:4]; ATLAS = int(sys.argv[4]) if len(sys.argv) > 4 else 4096
z = np.load(src); pts = z["pts"] * ATLAS; ps = z["pstart"]; pisl = z["pisl"]; names = z["names"]; grp = z["grp"]
ID = np.zeros((ATLAS, ATLAS), np.int32); CNT = np.zeros((ATLAS, ATLAS), np.uint8)
order = np.argsort(pisl, kind="stable"); tiny = 0; nisl = len(names)
bounds = np.searchsorted(pisl[order], np.arange(1, nisl + 2))
for k in range(1, nisl + 1):
    pl = order[bounds[k - 1]:bounds[k]]
    P = [pts[ps[i]:ps[i + 1]] for i in pl]; allp = np.concatenate(P)
    x0, y0 = int(max(0, math.floor(allp[:, 0].min()) - 1)), int(max(0, math.floor(allp[:, 1].min()) - 1)); x1, y1 = int(min(ATLAS, math.ceil(allp[:, 0].max()) + 2)), int(min(ATLAS, math.ceil(allp[:, 1].max()) + 2))
    if x1 <= x0 or y1 <= y0: continue
    im = Image.new("L", (x1 - x0, y1 - y0), 0); d = ImageDraw.Draw(im)
    for p in P: d.polygon([(float(u - x0 - 0.5), float(v - y0 - 0.5)) for u, v in p], fill=1)     # -0.5: pixel centres at integer + 0.5
    m = np.array(im, bool)
    if not m.any():
        tiny += 1; cx, cy = int(allp[:, 0].mean()), int(allp[:, 1].mean())
        if x0 <= cx < x1 and y0 <= cy < y1: m[cy - y0, cx - x0] = True
        else: continue
    c = CNT[y0:y1, x0:x1]; c[m] += 1; ID[y0:y1, x0:x1][m] = k
cov = CNT > 0; ov = CNT >= 2
nb = np.zeros(ID.shape, bool)
for (dy, dx) in ((1, 0), (-1, 0), (0, 1), (0, -1)):
    sh = np.roll(np.roll(ID, dy, 0), dx, 1); nb |= (sh != 0) & (ID != 0) & (sh != ID)
touch = nb & cov
gcode = np.array([0] + [0 if g == "other" else 1 if g == "flute" else 2 for g in grp], np.int8)
def by_group(mask): ids = ID[mask]; return {n: int((gcode[ids] == i).sum()) for i, n in enumerate(("other", "flute", "ceiling"))}
res = dict(atlas=ATLAS, islands=int(nisl), tiny_islands=tiny, covered_px=int(cov.sum()), covered_frac=round(float(cov.sum()) / ATLAS ** 2, 4),
           overlap_px=int(ov.sum()), overlap_by_group_of_last_writer=by_group(ov), touch_px=int(touch.sum()), touch_by_group=by_group(touch))
def top(mask, n):
    if not mask.any(): return []
    ids, c = np.unique(ID[mask], return_counts=True); o = np.argsort(-c)[:n]
    agg = {}
    for i in o: agg[str(names[int(ids[i]) - 1])] = agg.get(str(names[int(ids[i]) - 1]), 0) + int(c[i])
    return sorted(agg.items(), key=lambda t: -t[1])
res["overlap_top_objects"] = top(ov, 60); res["touch_top_objects"] = top(touch & (gcode[ID] == 0), 40)

# second pass: who overlaps whom (island k vs the last writer of the same pixels), aggregated by object pair, only islands that touch an overlapped pixel
pairs = {}
ovp = ov
for k in range(1, nisl + 1):
    pl = order[bounds[k - 1]:bounds[k]]
    P = [pts[ps[i]:ps[i + 1]] for i in pl]; allp = np.concatenate(P)
    x0, y0 = int(max(0, math.floor(allp[:, 0].min()) - 1)), int(max(0, math.floor(allp[:, 1].min()) - 1)); x1, y1 = int(min(ATLAS, math.ceil(allp[:, 0].max()) + 2)), int(min(ATLAS, math.ceil(allp[:, 1].max()) + 2))
    if x1 <= x0 or y1 <= y0 or not ovp[y0:y1, x0:x1].any(): continue
    im = Image.new("L", (x1 - x0, y1 - y0), 0); d = ImageDraw.Draw(im)
    for p in P: d.polygon([(float(u - x0 - 0.5), float(v - y0 - 0.5)) for u, v in p], fill=1)
    m = np.array(im, bool) & ovp[y0:y1, x0:x1]
    if not m.any(): continue
    other = ID[y0:y1, x0:x1][m]; other = other[other != k]
    if not len(other): continue
    ids, c = np.unique(other, return_counts=True)
    for i, n in zip(ids, c):
        a_, b_ = str(names[k - 1]), str(names[int(i) - 1]); key = tuple(sorted((a_, b_))); pairs[key] = pairs.get(key, 0) + int(n)
res["overlap_pairs_top"] = [[a_, b_, n] for (a_, b_), n in sorted(pairs.items(), key=lambda t: -t[1])[:300]]
res["overlap_same_object_px"] = int(sum(n for (a_, b_), n in pairs.items() if a_ == b_))
json.dump(res, open(OUT, "w"), indent=1)
S = ATLAS // 1024
def pool(m): return m.reshape(1024, S, 1024, S).any(axis=(1, 3))
img = np.zeros((1024, 1024, 3), np.uint8); img[pool(cov)] = (80, 80, 80); img[pool(touch & ~ov)] = (230, 200, 40); img[pool(ov)] = (240, 30, 30)
Image.fromarray(img).save(PNG)
print(json.dumps({k: v for k, v in res.items() if not k.endswith("objects")}))
