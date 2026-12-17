#!/usr/bin/env python3
"""Validate simplex tour links (both directions share one path), the journey walks, the journey itself and every node.

  python3 validate_simplex_paths.py --state before|after [--json OUT] [--nodes-see]

Geometry: tools/simplex_geometry.py (footprints from the real scene code via tools/simplex_scene_dump.py).
Paths: before = straight tour glide; after = visual-test/phase7/walk/simplex_v2/poses_<A>-<B>.json (clip mode).
Journey: web/public/data/walk-simplex.v2 journey in visual-test/phase7/walk/simplex_v2/walk-simplex.v2.proposed.json.
Checks: X intersection (FAIL); C clearance: furniture FAIL<0.10 WARN<0.25, walls/glass/doors/leaves FAIL<0.12 WARN<0.25
(exempt 0.6 m around doorways for walls only); V via the named opening (shell door span; sliding glazing bays after only);
N ends on the nodes (2 cm); Y yaw rate <= 45 deg/s; S speed 0 at ends; H node clearance (WARN<0.35, FAIL<0.15);
J journey: beat chain consistent, required rooms present, bedroom stops show the bed (R: 0.6-3.5 m, look within 40 deg).
"""
import argparse, json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import simplex_geometry as G

ROOT = "/Users/yashdarji/finley-re"
TOUR = os.path.join(ROOT, "web/public/data/tours/simplex2.json")
WALK = os.path.join(ROOT, "visual-test/phase7/walk/simplex_v2")
JOURNEY = os.path.join(WALK, "walk-simplex.v2.proposed.json")
OUTDIR = os.path.join(ROOT, "docs/amaya-p8/interior/simplex")
BED = {"bedroom-2": (-5.10, 1.27), "bedroom-3": (-1.55, 11.55), "bedroom-1": (-2.78, 0.50)}
ROOMS = {"bedroom-2": [(-9.36, -0.30, -4.00, 3.63), (-4.00, 2.69, -2.78, 3.63)], "bedroom-3": [(-2.55, 7.95, 0.90, 14.30)],
         "bedroom-1": [(-3.84, -0.86, -0.35, 2.53)]}
STEP = 0.01


def wrap(a): return (a + 180.0) % 360.0 - 180.0
def bearing(x0, y0, x1, y1): return math.degrees(math.atan2(-(y1 - y0), x1 - x0))


def dense(points):
    xs, ys, out = [points[0][0]], [points[0][1]], []
    for (x0, y0), (x1, y1) in zip(points[:-1], points[1:]):
        L = math.hypot(x1 - x0, y1 - y0); n = max(1, int(math.ceil(L / STEP)))
        for i in range(1, n + 1):
            f = i / n; xs.append(x0 + (x1 - x0) * f); ys.append(y0 + (y1 - y0) * f)
    return list(zip(xs, ys))


class Geo:
    def __init__(self, state):
        g = G.load(state); self.state = state; self.shell = g["shell"]; self.approx = len(g["approx"])
        self.els = []
        for e in g["els"]:
            xs = [p[0] for p in e["poly"]]; ys = [p[1] for p in e["poly"]]
            e["bbox"] = (min(xs), min(ys), max(xs), max(ys))
            n = e["name"]
            e["wall"] = e["kind"] in ("glass", "leaf", "closed") or any(s in n for s in ("wall", "column", "lift", "court_clad", "flute", "bed1_ext"))
            self.els.append(e)
        self.doors = [(d["id"], d["axis"], d["at"], d["span"][0], d["span"][1]) for d in self.shell["doors"]]

    def openings(self, via):
        if via is None: return []
        if via == "sliding glazing (A)":
            return [("x", 4.29, 0.0, 3.065)] if self.state == "after" else []
        return [(ax, at, a0, a1) for (i, ax, at, a0, a1) in self.doors if i == via]

    def near_doorway(self, x, y):
        for (i, ax, at, a0, a1) in self.doors:
            cx, cy = ((a0 + a1) / 2, at) if ax == "y" else (at, (a0 + a1) / 2)
            if math.hypot(x - cx, y - cy) < 0.6: return True
        return False

    def scan(self, pts):
        """Per point: (hits set, min furniture clearance, min wall clearance, where)."""
        hits = set(); mf = (9.0, None); mw = (9.0, None)
        for (x, y) in pts:
            near_door = self.near_doorway(x, y)
            for e in self.els:
                x0, y0, x1, y1 = e["bbox"]
                if x < x0 - 0.3 or x > x1 + 0.3 or y < y0 - 0.3 or y > y1 + 0.3: continue
                d = G.dist_point_poly(x, y, e["poly"])
                if d == 0.0:
                    hits.add(e["name"]); continue
                if e["wall"]:
                    if near_door and not e["kind"] in ("glass", "leaf", "closed"): continue
                    if d < mw[0]: mw = (d, (round(x, 3), round(y, 3), e["name"]))
                else:
                    if d < mf[0]: mf = (d, (round(x, 3), round(y, 3), e["name"]))
        return hits, mf, mw


def cross_opening(pts, openings):
    """openings: (axis, at, a0, a1) from the shell. axis 'x': the wall is the line x = at and the span runs along y;
    axis 'y': the wall is the line y = at and the span runs along x (the shell convention)."""
    for (ax, fixed, a0, a1) in openings:
        for k in range(len(pts) - 1):
            (x0, y0), (x1, y1) = pts[k], pts[k + 1]
            a, b = (x0, x1) if ax == "x" else (y0, y1)
            if (a - fixed) * (b - fixed) <= 0 and a != b:
                t = (fixed - a) / (b - a)
                pos = (y0 + (y1 - y0) * t) if ax == "x" else (x0 + (x1 - x0) * t)
                if a0 - 0.02 <= pos <= a1 + 0.02: return True
    return False


def check(geo, name, pts, yaw, via, A_xy, B_xy, speed=None, clip=True):
    r = dict(name=name, fail=[], warn=[], info={})
    hits, mf, mw = geo.scan(pts)
    if hits: r["fail"].append("X intersects " + ", ".join(sorted(hits))[:160])
    if mf[0] < 0.10: r["fail"].append(f"C furniture {mf[0]:.3f} < 0.10 at {mf[1]}")
    elif mf[0] < 0.25: r["warn"].append(f"C furniture {mf[0]:.3f} < 0.25 at {mf[1]}")
    if mw[0] < 0.12: r["fail"].append(f"C wall/glass/door {mw[0]:.3f} < 0.12 at {mw[1]}")
    elif mw[0] < 0.25: r["warn"].append(f"C wall/glass/door {mw[0]:.3f} < 0.25 at {mw[1]}")
    r["info"].update(min_furniture_m=round(mf[0], 3), min_furniture_at=mf[1], min_wall_m=round(mw[0], 3), min_wall_at=mw[1])
    if via:
        ops = geo.openings(via)
        ok = cross_opening(pts, ops) if ops else False
        r["info"]["via"] = via; r["info"]["via_open_crossed"] = ok
        if not ok: r["fail"].append(f"V path does not pass the open '{via}'")
    e0 = math.hypot(pts[0][0] - A_xy[0], pts[0][1] - A_xy[1]); e1 = math.hypot(pts[-1][0] - B_xy[0], pts[-1][1] - B_xy[1])
    if max(e0, e1) > 0.02: r["fail"].append(f"N ends off nodes {e0:.3f}/{e1:.3f}")
    if yaw is not None:
        rate = max(abs(wrap(yaw[k + 1] - yaw[k])) for k in range(len(yaw) - 1)) * 24
        r["info"]["yaw_rate_max"] = round(rate, 2)
        if rate > 45.5: r["fail"].append(f"Y yaw rate {rate:.1f} > 45")
    if speed is not None:
        if speed[0] > 0.01 or speed[-1] > 0.01: r["fail"].append("S speed not zero at a node")
    return r


def node_checks(geo, nodes, out):
    for nid, nd in nodes.items():
        x, y = nd["xy"]; best = (9.0, None)
        for e in geo.els:
            if e["kind"] == "closed" and False: continue
            d = G.dist_point_poly(x, y, e["poly"])
            if d < best[0]: best = (d, e["name"])
        r = dict(name=f"NODE {nid}", fail=[], warn=[], info=dict(clearance_m=round(best[0], 3), nearest=best[1]))
        if best[0] < 0.15: r["fail"].append(f"H {best[0]:.3f} m from {best[1]} (<0.15)")
        elif best[0] < 0.35: r["warn"].append(f"H {best[0]:.3f} m from {best[1]} (<0.35)")
        out.append(r)


def leaf_check(geo):
    out = []
    for lf in [e for e in geo.els if e["kind"] == "leaf"]:
        poly = lf["poly"]
        px, py = (poly[0][0] + poly[1][0]) / 2, (poly[0][1] + poly[1][1]) / 2   # hinge edge midpoint (first edge)
        xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
        worst = {}
        for i in range(0, 60):
            for j in range(0, 6):
                fx = i / 59; fy = j / 5
                ax, ay = poly[0]; bx, by = poly[1]; cx, cy = poly[3]
                x = ax + (bx - ax) * fx + (cx - ax) * fy; y = ay + (by - ay) * fx + (cy - ay) * fy
                if math.hypot(x - px, y - py) < 0.06: continue
                for e in geo.els:
                    if e is lf or e["kind"] not in ("solid", "glass", "closed", "leaf"): continue
                    x0, y0, x1, y1 = e["bbox"]
                    if x < x0 or x > x1 or y < y0 or y > y1: continue
                    d = G.depth_in_poly(x, y, e["poly"])
                    if d > 0.0025 and d > worst.get(e["name"], 0.0): worst[e["name"]] = d
        bad = {k: round(v, 4) for k, v in worst.items() if v > 0.035}   # 3.5 cm knuckle tolerance at the hinge
        out.append((lf["name"], round(math.hypot(poly[0][0] - poly[1][0], poly[0][1] - poly[1][1]), 3), bad))
    return out


def journey_checks(journey, nodes, geo):
    res = []
    req = ["arrival-court", "bedroom-2", "vestibule", "bedroom-1", "living-dining", "balcony-east", "dining", "kitchen", "bedroom-3"]
    rooms_seen = [c["room"] for c in journey["chapters"]]
    r = dict(name="JOURNEY rooms", fail=[], warn=[], info=dict(chapters=len(journey["chapters"])))
    for need in ["arrival-court", "bedroom-2", "vestibule", "bedroom-1", "living-dining", "balcony-east", "kitchen", "bedroom-3"]:
        if need not in rooms_seen: r["fail"].append(f"missing chapter {need}")
    res.append(r)
    # chain: current node after each beat must match the next beat's start
    cur = None; visited = []; r = dict(name="JOURNEY chain", fail=[], warn=[], info={})
    for c in journey["chapters"]:
        for b in c["beats"]:
            if b.get("optional"): continue
            if b["kind"] == "walk":
                seg = b["segment"]
                if cur is not None and cur != seg.split("-")[0]:
                    # a dissolve to the walk's start node (a hub) is allowed only if that node was visited
                    if seg.split("-")[0] not in visited: r["fail"].append(f"walk {seg} starts at a node never visited")
                cur = seg.split("-")[1]
            else:
                if cur is not None and cur != b["node"] and b["node"] not in visited:
                    r["fail"].append(f"stop {b['node']} not visited before")
                cur = b["node"]; visited.append(cur)
                n = nodes[cur]
                if c["room"] in BED and cur in ("S7", "S9", "S10"):
                    bx, by = BED[c["room"]]; dd = math.hypot(bx - n["xy"][0], by - n["xy"][1])
                    brg = bearing(n["xy"][0], n["xy"][1], bx, by); dl = abs(wrap(brg - b["look_lon"]))
                    if not (0.6 <= dd <= 3.5): r["fail"].append(f"R {cur} {dd:.2f} m from bed (room read 0.6-3.5)")
                    if dl > 40: r["fail"].append(f"R {cur} look {b['look_lon']} is {dl:.0f} deg off the bed")
                    r["info"][f"R_{cur}"] = dict(bed_m=round(dd, 2), off_bed_deg=round(dl, 1))
    res.append(r)
    return res


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--state", choices=["before", "after"], required=True)
    ap.add_argument("--json"); ap.add_argument("--nodes-see", action="store_true"); a = ap.parse_args()
    tour = json.load(open(TOUR)); geo = Geo(a.state)
    nodes = {n["id"]: dict(xy=tuple(n["xy"]), look_lon=n["look_lon"]) for n in tour["nodes"]}
    res = []; seen = set()
    for n in tour["nodes"]:
        for l in n["links"]:
            key = tuple(sorted([n["id"], l["to"]], key=lambda k: int(k[1:])))
            if key in seen: continue
            seen.add(key)
            A, B = key; via = l.get("via")
            if a.state == "before":
                pts = dense([nodes[A]["xy"], nodes[B]["xy"]]); yaw = None; speed = None
                r = check(geo, f"GLIDE {A}-{B} ({via or 'open'}) straight", pts, None, via, nodes[A]["xy"], nodes[B]["xy"])
                res.append(r)
            else:
                f = os.path.join(WALK, f"poses_{A}-{B}.json"); rev = False
                if not os.path.exists(f): f = os.path.join(WALK, f"poses_{B}-{A}.json"); rev = True
                fr = json.load(open(f))["frames"]
                if rev: fr = list(reversed(fr))
                pts = dense([(q["x"], q["y"]) for q in fr])
                ptsf = [(q["x"], q["y"]) for q in fr]
                yaw = [q["lon"] for q in fr]; speed = [q["speed"] for q in fr]
                r = check(geo, f"GLIDE/WALK {A}-{B} ({via or 'open'})", pts, yaw, via, nodes[A]["xy"], nodes[B]["xy"], speed)
                r["info"]["frames"] = len(fr); r["info"]["source"] = os.path.basename(f)
                res.append(r)
    if a.state == "after":
        jr = json.load(open(JOURNEY))["journey"]
        for seg in sorted({b["segment"] for c in jr["chapters"] for b in c["beats"] if b["kind"] == "walk"}):
            A, B = seg.split("-")
            f = os.path.join(WALK, f"poses_{seg}.json")
            fr = json.load(open(f))["frames"]
            pts = dense([(q["x"], q["y"]) for q in fr]); yaw = [q["lon"] for q in fr]; speed = [q["speed"] for q in fr]
            via = {"S0-S7": "court-bed2", "S7-S8": "bed2-toilet2", "S0-S1": "entry", "S1-S9": "vest-bed1", "S4-S10": "corridor-bed3"}.get(seg)
            r = check(geo, f"JOURNEY WALK {seg} ({len(fr)} fr)", pts, yaw, via, nodes[A]["xy"], nodes[B]["xy"], speed)
            r["info"]["frames"] = len(fr)
            r["info"]["turn_in_at_stop_deg"] = [round(wrap(nodes[A]["look_lon"] - fr[0]["lon"]), 1), round(wrap(nodes[B]["look_lon"] - fr[-1]["lon"]), 1)]
            res.append(r)
        res += journey_checks(jr, nodes, geo)
    node_checks(geo, nodes, res)
    leaves = leaf_check(geo)
    for name, L, bad in leaves:
        res.append(dict(name=f"LEAF {name}", fail=(["overlap " + str(bad)] if bad else []), warn=[], info=dict(length_m=L)))
    print(f"{'verdict':8} {'check':58} {'min_furn':>8} {'min_wall':>8}  detail")
    cnt = dict(PASS=0, WARN=0, FAIL=0)
    for r in res:
        v = "FAIL" if r["fail"] else ("WARN" if r["warn"] else "PASS"); cnt[v] += 1
        print(f"{v:8} {r['name'][:58]:58} {str(r['info'].get('min_furniture_m', r['info'].get('clearance_m', ''))):>8} "
              f"{str(r['info'].get('min_wall_m', '')):>8}  {'; '.join(r['fail'] + r['warn'])[:170]}")
    print(f"TOTAL state={a.state} rows={len(res)} PASS={cnt['PASS']} WARN={cnt['WARN']} FAIL={cnt['FAIL']} approx_assets={geo.approx}")
    if a.nodes_see:
        before = G.load("before")["els"]; after = G.load("after")["els"]
        sig = lambda e: (e["name"], tuple(round(c, 3) for p in e["poly"] for c in p))
        sb = {sig(e) for e in before}; sa = {sig(e) for e in after}
        changed = {}
        for e in before + after:
            if sig(e) not in (sb & sa) and e["name"] not in ("",):
                cx = sum(p[0] for p in e["poly"]) / len(e["poly"]); cy = sum(p[1] for p in e["poly"]) / len(e["poly"])
                changed.setdefault(e["name"], (cx, cy))
        occl = [e for e in geo.els if e["wall"] and e["kind"] in ("solid", "closed")]
        print("NODES_SEEING_CHANGED (LOS blocked only by walls/doors; over-inclusive):")
        seen_nodes = {}
        for nid in sorted(nodes, key=lambda s: int(s[1:])):
            vis = []
            for name, (cx, cy) in changed.items():
                blocked = False
                for e in occl:
                    if e["name"] == name: continue
                    if G.seg_hits_poly(nodes[nid]["xy"], (cx, cy), e["poly"]): blocked = True; break
                if not blocked: vis.append(name)
            seen_nodes[nid] = vis
            print(f"  {nid}: {', '.join(vis[:14]) if vis else '-'}{' ...' if len(vis) > 14 else ''}")
    if a.json:
        json.dump(dict(state=a.state, counts=cnt, rows=res), open(a.json, "w"), indent=1, default=str)


if __name__ == "__main__":
    main()
