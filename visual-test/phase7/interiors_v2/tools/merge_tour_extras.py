#!/usr/bin/env python3
"""Carry the hand-wired parts of a tour JSON across a build_tour_data.py regeneration (local only, idempotent).

  python3 merge_tour_extras.py <simplex|duplex> <backup/<home>2.json> [--web /path/to/web]

build_tour_data.py rebuilds web/public/data/tours/<home>2.json from the shell and keeps only the `walk*` keys of each link. It drops the
parts that were added by hand or by other tools. This copies them back from the pre-integration backup:
  - top level: dollhouse (when the generator wrote an empty one), variant_notes and any other key the new file lacks
  - nodes (matched by id): variants (the Evening tiles), look_lon (the live default look: the generator takes the shell's look_at,
    and changing a default look is a visual decision, so the live value is kept; the journey uses its own looks anyway)
  - links (matched by `to`): clip, clip_m, poster and any other key the new link lacks (the stair clips)
NOT copied: needs_replacement. Those notes described the old panoramas (nodes too close to a wall); the Night 1 re-placement replaced them.
"""
import json, os, sys
home, old_path = sys.argv[1], sys.argv[2]
web = sys.argv[sys.argv.index("--web") + 1] if "--web" in sys.argv else os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "..", "web"))
p = os.path.join(web, "public", "data", "tours", f"{home}2.json")
old, new = json.load(open(old_path)), json.load(open(p))
DROP = {"needs_replacement"}
report = []
for k, v in old.items():
    if k in ("nodes",): continue
    if k not in new or (k == "dollhouse" and not new.get(k)):
        new[k] = v; report.append(f"top:{k}")
onode = {n["id"]: n for n in old["nodes"]}
for n in new["nodes"]:
    o = onode.get(n["id"])
    if not o: continue
    for k, v in o.items():
        if k in DROP or k == "links": continue
        if k not in n: n[k] = v; report.append(f"{n['id']}:{k}")
    if "look_lon" in o and n.get("look_lon") != o["look_lon"]:
        report.append(f"{n['id']}:look_lon {n.get('look_lon')} -> {o['look_lon']}"); n["look_lon"] = o["look_lon"]
    olink = {l["to"]: l for l in o.get("links", [])}
    for l in n.get("links", []):
        for k, v in olink.get(l["to"], {}).items():
            if k not in l: l[k] = v; report.append(f"{n['id']}->{l['to']}:{k}")
json.dump(new, open(p, "w"), indent=1)
print(f"MERGED {home}: {len(report)} restores")
for r in report: print("  ", r)
