#!/usr/bin/env python3
"""Build web tour data v2 for one home from the shell JSON + rendered masters (local only).

  python3 build_tour_data.py simplex [--masters out/simplex --tag _v1 --nodes S2,S3,S4 --web /Users/yashdarji/finley-re/web --no-tiles]

For each node with a master PNG (simplex_<id>_day<tag>.png): cuts tiles into web/public/media/tour2/<home>/<id>/ (tools/make_tiles.py) and writes
web/public/data/tours/<home>2.json: rooms, nodes (position, tiles path, links with distance and bearing), graph, aliases, dollhouse hit map if present.
Hotspot lon/lat are NOT stored: the viewer computes them from node positions (lon = atan2(-dy, dx), lat = -atan2(eye, min(dist, 2.4))).
"""
import sys, os, json, math, subprocess
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
home = sys.argv[1]
opt = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
masters = opt("--masters", os.path.join(HERE, "..", "out", home)); tag = opt("--tag", ""); web = opt("--web", os.path.join(ROOT, "web"))
only = [n for n in opt("--nodes", "").split(",") if n]
shell = json.load(open(os.path.join(ROOT, "docs", "amaya-interior-v2", "shell", f"{home}.json")))
nodes = {n["id"]: n for n in shell["nodes"]}
room_name = {r["id"]: r["name"] for r in shell["rooms"]}
out_nodes = []
for nid, n in nodes.items():
    if only and nid not in only: continue
    png = os.path.join(masters, f"{home}_{nid}_day{tag}.png")
    if not os.path.exists(png): print("skip (no master)", nid); continue
    rel = f"media/tour2/{home}/{nid}"; dst = os.path.join(web, "public", rel)
    if "--no-tiles" not in sys.argv: subprocess.run([sys.executable, os.path.join(HERE, "make_tiles.py"), png, dst], check=True)
    meta = json.load(open(os.path.join(dst, "meta.json"))) if os.path.exists(os.path.join(dst, "meta.json")) else {}
    x, y = n["xy"]; lk = []
    for a, b in shell["graph"]:
        if nid in (a, b):
            o = b if a == nid else a
            if only and o not in only: continue
            ox, oy = nodes[o]["xy"]; dx, dy = ox - x, oy - y
            via = shell.get("graph_via", {}).get(f"{a}-{b}")
            lk.append(dict(to=o, dist=round(math.hypot(dx, dy), 2), lon=round(math.degrees(math.atan2(-dy, dx)), 1), via=via))
    lx, ly = n["look_at"]; look = math.degrees(math.atan2(-(ly - y), lx - x))
    lvl = {"lower": 0, "upper": 1}.get(n.get("level"), 0) if isinstance(n.get("level"), str) else 0
    out_nodes.append(dict(id=nid, name=n.get("name") or room_name.get(n["room"], n["room"]), room=n["room"], level=lvl, z_floor=n.get("z_floor_m", 0.0), xy=[x, y], eye=(shell["heights"]["eye_m"]["v"] if isinstance(shell["heights"]["eye_m"], dict) else shell["heights"]["eye_m"]), look_lon=round(look, 1),
                          tiles=rel, w=meta.get("w"), h=meta.get("h"), tile=meta.get("tile", 512), links=lk, prov=n.get("prov", "P")))
doll = {}
dj = os.path.join(masters, f"{home}_DOLL_day{tag}_hit.json")
if os.path.exists(dj):
    doll = json.load(open(dj))
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    ddir = os.path.join(web, "public", "media", "tour2", home); os.makedirs(ddir, exist_ok=True)
    im = Image.open(os.path.join(masters, f"{home}_DOLL_day{tag}.png")).convert("RGB"); im.thumbnail((2560, 2560), Image.LANCZOS); im.save(os.path.join(ddir, "dollhouse.webp"), "WEBP", quality=86, method=5)
    doll["image"] = f"media/tour2/{home}/dollhouse.webp"; doll["size"] = list(im.size)
data = dict(version=2, tour=home, title=shell["title"], source=shell["source"], frame=dict(x="east", y="north", unit="m", heading=shell.get("heading_contract"), to_site=shell["to_site"]),
            heights=shell["heights"], rooms=[dict(id=r["id"], name=r["name"], printed=r.get("printed"), rect=r["rect"], prov=r["prov"]) for r in shell["rooms"]],
            nodes=out_nodes, aliases=shell.get("aliases", {}), dollhouse=doll, assumptions=shell["assumptions"],
            credits=["Modern Sofa by 3dimentionalben, CC BY 4.0", "Dining Chair by Heliona, CC BY 4.0", "Modern Bed by Ngngan, CC BY 4.0", "Modern bed by ArchVibe 3D, CC BY 4.0", "Modern Nightstand by Blaz Mraz, CC BY 4.0"])
p = os.path.join(web, "public", "data", "tours", f"{home}2.json")
# P8 (2026-12-01): the generator rebuilds links from the shell graph only. Walk keys (walk_waypoints, walk, walk_blocked) are
# carried over from the existing file for the same node and target, so a regeneration cannot drop them.
if os.path.exists(p):
    old_links = {(n["id"], l["to"]): l for n in json.load(open(p)).get("nodes", []) for l in n.get("links", [])}
    for n in data["nodes"]:
        for l in n["links"]:
            prev = old_links.get((n["id"], l["to"]), {})
            for k in [k for k in prev if k.startswith("walk")]:
                l[k] = prev[k]
json.dump(data, open(p, "w"), indent=1)
# P8: the proxy's shell copy is a byte copy of the shell source (docs/amaya-interior-v2/shell), so it cannot drift from it
import shutil
shutil.copyfile(os.path.join(ROOT, "docs", "amaya-interior-v2", "shell", f"{home}.json"), os.path.join(web, "public", "media", "tour2", home, "shell.json"))
print("TOUR_DATA", p, len(out_nodes), "nodes")
