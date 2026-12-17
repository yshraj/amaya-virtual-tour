"""footprints.json (from the source scene) + the official-plan shell file -> web/public/live3d/nav.json (collision + rooms + route nodes).
Local metres: +x east, +y north (the Blender frame). Walls, door leaves and furniture come from the scene's own objects; door gaps are real gaps
between wall boxes. Rules are explicit so the test can show what blocks and why."""
import json, math, sys, os, re
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
# B2 (2026-12-10): optional  --fp footprints.json  --out nav.json  (defaults as before: ../glb/footprints.json -> web/public/live3d/nav.json). Use --out for a PROPOSED nav; never overwrite the shipped file by accident.
_arg = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
fp = json.load(open(_arg("--fp", os.path.join(HERE, "..", "glb", "footprints.json"))))
shell = json.load(open(os.path.join(ROOT, "docs", "amaya-interior-v2", "shell", "simplex.json")))
SKIP_PREFIX = ("floor", "rug", "deck", "sill", "skirt", "track", "dl", "fceil", "cove", "upstand", "slab", "wire", "ring", "pocket", "slot", "sheer", "art", "sconce", "glaze", "head", "ens3_ceiling", "t2_ceiling", "t2_cove", "bal_soffit", "kwin")
def area(h):
    return abs(sum(h[i][0]*h[(i+1) % len(h)][1] - h[(i+1) % len(h)][0]*h[i][1] for i in range(len(h)))) / 2
obs = []; skipped = {}
for o in fp:
    n = o["name"]; h = o["hull"]; z0, z1 = o["z0"], o["z1"]
    why = None
    if len(h) < 3 or area(h) < 1e-5 and (max(p[0] for p in h) - min(p[0] for p in h)) < 0.004 and (max(p[1] for p in h) - min(p[1] for p in h)) < 0.004: why = "degenerate"
    elif re.sub(r"^(b\d_|t2_|k_|bal_)", "", n).startswith(SKIP_PREFIX): why = "ceiling/floor/overhead/soft"
    elif z0 > 1.6: why = "above body height"
    elif z1 < 0.12: why = "flat on the floor"
    else:
        ext = max(max(p[0] for p in h) - min(p[0] for p in h), max(p[1] for p in h) - min(p[1] for p in h))
        if z0 > 0.45 and ext < 0.6: why = "small item on a surface"
    if why: skipped.setdefault(why, []).append(n); continue
    obs.append(dict(n=n, z0=z0, z1=z1, hull=h))
rooms = [dict(id=r["id"], rect=r["rect"]) for r in shell["rooms"]] + [dict(id=r["id"], rect=e) for r in shell["rooms"] for e in r.get("rects_extra", [])]   # B2: extra rectangles of L-shaped rooms (same id)
nodes = [dict(id=n["id"], xy=n["xy"]) for n in shell["nodes"]]
big = sorted(((round(area(o["hull"]), 2), o["n"]) for o in obs), reverse=True)[:8]
out = dict(frame=shell["frame"], eye_m=shell["heights"]["eye_m"], rooms=rooms, nodes=nodes, aliases=shell["aliases"], graph=shell["graph"], obstacles=obs)
dst = _arg("--out", os.path.join(ROOT, "web", "public", "live3d", "nav.json")); os.makedirs(os.path.dirname(dst), exist_ok=True)
json.dump(out, open(dst, "w"), separators=(",", ":"))
print("NAV_DONE obstacles", len(obs), "skipped", {k: len(v) for k, v in skipped.items()}, "largest", big)
