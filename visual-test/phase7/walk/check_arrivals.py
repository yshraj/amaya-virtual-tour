"""Arrival checker (Phase 7 D1). Plan-geometry dead-wall rule from docs/amaya-phase7-research/05 section 1.
Read-only: reads web/public/data/{plans,tours}. Ported from docs/amaya-phase7-research/_work/interior/{geom,analyse}.py.
Verdicts per cone (landscape ~102 deg, portrait ~43 deg horizontal):
  AT WALL : clearance < 0.3 m, or centre ray < 0.3 m
  DEAD    : centre ray < 2.0 m and no outgoing link inside the cone
  AWKWARD : centre ray < 3.0 m, or no link inside the cone, or any cone ray < 1.0 m
  GOOD    : otherwise
ASSUMPTION A: interior walls 0.15 m (inflated 0.075 m each side). Furniture not on plan.
Usage: python3 check_arrivals.py [--json out.json] [--head LON]  (--head checks segment heading_end too)
"""
import json, math, os, sys, argparse
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
WALL_HALF = 0.075
VFOV = 70.0
HFOV = {"landscape": 2 * math.degrees(math.atan(math.tan(math.radians(VFOV / 2)) * 16 / 9)),
        "portrait": 2 * math.degrees(math.atan(math.tan(math.radians(VFOV / 2)) * 9 / 16))}
SETS = {
    "simplex": dict(plan="web/public/data/plans/simplex.json", tour="web/public/data/tours/simplex2.json",
                    off=(9.0, -16.2), level=None),
    "duplex_lower": dict(plan="web/public/data/plans/duplex_lower.json", tour="web/public/data/tours/duplex2.json",
                         off=(-0.3, -16.3), level=0),
    "duplex_upper": dict(plan="web/public/data/plans/duplex_upper.json", tour="web/public/data/tours/duplex2.json",
                         off=(-0.2, -16.45), level=1),
}

def load(rel):
    return json.load(open(os.path.join(ROOT, rel)))

def walls(plan, off):
    out = []
    for x, y, w, h in plan["shapes"]["wall"]:
        x0, y0, x1, y1 = x - off[0], y - off[1], x + w - off[0], y + h - off[1]
        out.append((x0 - WALL_HALF, y0 - WALL_HALF, x1 + WALL_HALF, y1 + WALL_HALF))
    return out

def ray_hit(ox, oy, lon_deg, obstacles, max_d=40.0):
    a = math.radians(lon_deg)
    dx, dy = math.cos(a), -math.sin(a)          # lon = atan2(-dy, dx)
    best = max_d
    for x0, y0, x1, y1 in obstacles:
        tmin, tmax, ok = -1e18, 1e18, True
        for o, d, lo, hi in ((ox, dx, x0, x1), (oy, dy, y0, y1)):
            if abs(d) < 1e-12:
                if o < lo or o > hi:
                    ok = False; break
            else:
                t1, t2 = (lo - o) / d, (hi - o) / d
                if t1 > t2: t1, t2 = t2, t1
                tmin, tmax = max(tmin, t1), min(tmax, t2)
                if tmin > tmax:
                    ok = False; break
        if ok and tmax >= 0:
            t = tmin if tmin >= 0 else tmax
            if 0 <= t < best:
                best = t
    return best

def clearance(ox, oy, obs):
    return min(math.hypot(max(x0 - ox, 0, ox - x1), max(y0 - oy, 0, oy - y1)) for x0, y0, x1, y1 in obs)

def angdiff(a, b):
    return (a - b + 180) % 360 - 180

def cone_rays(lon, half):
    return [ray_hit(0, 0, 0, [])]  # placeholder (not used)

def cone_min(ox, oy, lon, obs, half):
    return min(ray_hit(ox, oy, lon + a, obs) for a in np.arange(-half, half + 0.1, 2.0))

def verdict(clear, centre, link_in, cmin):
    if clear < 0.3 or centre < 0.3:
        return "AT WALL"
    if centre < 2.0 and not link_in:
        return "DEAD"
    if centre < 3.0 or not link_in or cmin < 1.0:
        return "AWKWARD"
    return "GOOD"

def check_node(n, nodes, obs, lon=None):
    ox, oy = n["xy"]
    lon = n["look_lon"] if lon is None else lon
    clear = clearance(ox, oy, obs)
    centre = ray_hit(ox, oy, lon, obs)
    res = dict(id=n["id"], name=n["name"], xy=n["xy"], look_lon=lon, clearance=round(clear, 2),
               centre=round(centre, 2))
    for key, cone in (("L", HFOV["landscape"]), ("P", HFOV["portrait"])):
        half = cone / 2
        link_in = [l["to"] for l in n.get("links", []) if abs(angdiff(l["lon"], lon)) <= half and l["to"] in nodes]
        cmin = cone_min(ox, oy, lon, obs, half)
        res[f"cone_min_{key}"] = round(cmin, 2)
        res[f"links_in_{key}"] = link_in
        res[f"verdict_{key}"] = verdict(clear, centre, bool(link_in), cmin)
    return res

def run(name, cfg, head=False):
    tour = load(cfg["tour"])
    obs = walls(load(cfg["plan"]), cfg["off"])
    sel = [n for n in tour["nodes"] if cfg["level"] is None or n.get("level") == cfg["level"]]
    nodes = {n["id"] for n in tour["nodes"]}
    rows = [check_node(n, nodes, obs) for n in sel]
    if head:
        for r in rows:
            n = next(x for x in sel if x["id"] == r["id"])
            if n.get("heading_end") is not None:
                h = check_node(n, nodes, obs, lon=n["heading_end"])
                r["heading_end"] = n["heading_end"]
                r["heading_end_verdict_L"] = h["verdict_L"]; r["heading_end_verdict_P"] = h["verdict_P"]
    return rows

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", default=None)
    ap.add_argument("--head", action="store_true")
    ap.add_argument("--tour-file", default=None, help="check an alternative tour file (for D1 before/after)")
    a = ap.parse_args()
    res = {}
    for k, cfg in SETS.items():
        if a.tour_file and k == "simplex":
            cfg = dict(cfg, tour=a.tour_file)
        res[k] = run(k, cfg, a.head)
        print(f"== {k}")
        print(f"{'id':5s}{'clr':>6s}{'ctr':>7s}{'minL':>7s}{'minP':>7s}  {'L verdict':9s}{'P verdict':9s} links L / P")
        for r in res[k]:
            print(f"{r['id']:5s}{r['clearance']:6.2f}{r['centre']:7.2f}{r['cone_min_L']:7.2f}{r['cone_min_P']:7.2f}  "
                  f"{r['verdict_L']:9s}{r['verdict_P']:9s} {','.join(r['links_in_L'])} / {','.join(r['links_in_P'])}")
    if a.json:
        json.dump(res, open(a.json, "w"), indent=1)

if __name__ == "__main__":
    main()


def suggest(name, cfg, ids=None):
    """For each node, sweep look_lon in 1-degree steps; report the headings that are GOOD in both cones."""
    tour = load(cfg["tour"]); obs = walls(load(cfg["plan"]), cfg["off"])
    nodes = {n["id"] for n in tour["nodes"]}
    out = {}
    for n in tour["nodes"]:
        if cfg["level"] is not None and n.get("level") != cfg["level"]:
            continue
        if ids and n["id"] not in ids:
            continue
        good = []
        for lon in range(-180, 180):
            r = check_node(n, nodes, obs, lon=float(lon))
            if r["verdict_L"] == "GOOD" and r["verdict_P"] == "GOOD":
                good.append(lon)
        out[n["id"]] = dict(current=n["look_lon"], good_both=good)
    return out
