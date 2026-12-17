#!/usr/bin/env python3
"""Add a lighting variant (e.g. evening) to existing tour data v2 without touching the day tiles.

  python3 add_variant.py simplex evening out/simplex_eve --tag _v2 --nodes S2,S3,S4 [--web /abs/web]

Cuts tiles into web/public/media/tour2/<home>/<node>/<variant>/ and writes node["variants"][variant] = {tiles, w, h, tile} into web/public/data/tours/<home>2.json
(version stays 2; viewers that do not know variants ignore the key). Local only."""
import sys, os, json, subprocess
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
home, variant, masters = sys.argv[1:4]
opt = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
tag = opt("--tag", ""); web = opt("--web", os.path.join(ROOT, "web")); only = [n for n in opt("--nodes", "").split(",") if n]
mode = {"evening": "evening", "day": "day"}.get(variant, variant)
p = os.path.join(web, "public", "data", "tours", f"{home}2.json"); data = json.load(open(p))
for n in data["nodes"]:
    if only and n["id"] not in only: continue
    png = os.path.join(masters, f"{home}_{n['id']}_{mode}{tag}.png")
    if not os.path.exists(png): print("skip (no master)", n["id"]); continue
    rel = f"{n['tiles']}/{variant}"; dst = os.path.join(web, "public", rel)
    subprocess.run([sys.executable, os.path.join(HERE, "make_tiles.py"), png, dst], check=True)
    meta = json.load(open(os.path.join(dst, "meta.json")))
    n.setdefault("variants", {})[variant] = dict(tiles=rel, w=meta["w"], h=meta["h"], tile=meta["tile"])
data.setdefault("variant_notes", {})[variant] = "Evening is a dusk re-render (dusk environment panorama, sun below the horizon; interior lamps and coves raised), not a grade of the day panorama." if variant == "evening" else ""
json.dump(data, open(p, "w"), indent=1); print("VARIANT", variant, [n["id"] for n in data["nodes"] if variant in n.get("variants", {})])
