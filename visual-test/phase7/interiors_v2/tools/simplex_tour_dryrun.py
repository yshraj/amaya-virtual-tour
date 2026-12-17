#!/usr/bin/env python3
"""Dry-run of build_tour_data.py's NODE and LINK derivation for simplex (no tiles, no duplex, no writes unless --write).
Inputs (the source of truth): docs/amaya-interior-v2/shell/simplex.json (nodes xy, look_at, graph, graph_via).
Compares xy, look_lon (round 1 dp), links (to, dist 2 dp, lon 1 dp, via) with web/public/data/tours/simplex2.json.
  python3 simplex_tour_dryrun.py            # report only
  python3 simplex_tour_dryrun.py --write    # set those fields in the tour JSON (tiles, names, eye etc. untouched)
"""
import json, math, sys
SHELL = "/Users/yashdarji/finley-re/docs/amaya-interior-v2/shell/simplex.json"
TOUR = "/Users/yashdarji/finley-re/web/public/data/tours/simplex2.json"
shell = json.load(open(SHELL)); tour = json.load(open(TOUR))
nodes = {n["id"]: n for n in shell["nodes"]}
expect = {}
for nid, n in nodes.items():
    x, y = n["xy"]
    lk = []
    for a, b in shell["graph"]:
        if nid in (a, b):
            o = b if a == nid else a
            ox, oy = nodes[o]["xy"]; dx, dy = ox - x, oy - y
            via = shell.get("graph_via", {}).get(f"{a}-{b}")
            lk.append(dict(to=o, dist=round(math.hypot(dx, dy), 2), lon=round(math.degrees(math.atan2(-dy, dx)), 1), via=via))
    lx, ly = n["look_at"]
    look = round(math.degrees(math.atan2(-(ly - y), lx - x)), 1)
    expect[nid] = dict(xy=[x, y], look_lon=look, links=lk)
diffs = []
tn = {n["id"]: n for n in tour["nodes"]}
for nid, e in expect.items():
    t = tn[nid]
    for k in ("xy", "look_lon", "links"):
        tv = t.get(k)
        if k == "links" and isinstance(tv, str):
            continue                      # some nodes carry the links as a repr string (display artefact of an older build)
        if k == "links" and isinstance(tv, list):
            tv = [{kk: vv for kk, vv in l.items() if kk != "walk_waypoints"} for l in tv]
        if tv != e[k]:
            diffs.append((nid, k, tv, e[k]))
            if "--write" in sys.argv:
                if k == "links":      # keep the tour-side walk_waypoints (add_simplex_waypoints.py owns them)
                    old = {l["to"]: l.get("walk_waypoints") for l in (tv or []) if isinstance(l, dict)}
                    new = []
                    for l in e[k]:
                        l = dict(l)
                        if old.get(l["to"]) is not None: l["walk_waypoints"] = old[l["to"]]
                        new.append(l)
                    t[k] = new
                else:
                    t[k] = e[k]
for d in diffs: print("DIFF", d[0], d[1], "tour:", str(d[2])[:110], "| shell-derived:", str(d[3])[:110])
print("nodes", len(expect), "fields differing", len(diffs))
if "--write" in sys.argv and diffs:
    json.dump(tour, open(TOUR, "w"), indent=1); print("tour JSON written (node xy, look_lon, links only; walk_waypoints kept)")
