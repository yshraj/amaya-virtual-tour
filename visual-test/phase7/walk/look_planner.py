"""Composition planner for walk stop looks (pure python, reads geometry only).

For every stop node it scores candidate look headings against the room's composition targets (bed, sofa group, dining table,
kitchen run, lift door, open view) using the scene footprints (walls, sheer curtains, closed/open doors, furniture that reaches
above 1.0 m). A look is rejected when the frame is mostly wall or curtain (wall_fill), when anything stands within 1.0 m in the
frame (near_fill), or when the centre ray is blocked within 1.2 m (c0). Glass and rails are see-through and do not count.

Conventions (match web/public/data/tours/*.json): lon = -deg(atan2(dy, dx)); a look of -90 faces +y (north), +90 faces -y.
Heights: the eye is 1.5 m above the node's floor (node z_floor); obstacles are boxes whose top is above 1.0 m.

Inputs:
  --home simplex  --dump <scene dump JSON from tools/simplex_scene_dump.py> --tour web/public/data/tours/simplex2.json
  --home duplex   (imports tools/validate_duplex_paths.py, which runs rooms_duplex.py under stubs; no Blender)
Output: JSON (--out) with per-stop {tour_look, journey_look, chosen, target, metrics}. Writes nothing else.

Run:  nice -n 19 python3 look_planner.py --home simplex --dump SCRATCH/dump_simplex.json --out SCRATCH/looks_simplex.json
      nice -n 19 python3 look_planner.py --home duplex --out SCRATCH/looks_duplex.json
"""
import argparse, json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
TOOLS = os.path.join(ROOT, "visual-test", "phase7", "interiors_v2", "tools")
EYE = 1.5
FRAME_HALF = 40.0          # degrees either side of the look that the composition is judged on
STEP = 2.5
WALL_NAMES = ("lower_int", "lower_ext", "upper_int", "upper_ext", "door_header", "door_leaf", "door_leaf_open", "wall")
GLASS_NAMES = ("glass_pane", "mullion", "rail_glass", "rail_post", "pane", "mull", "kwin", "glaze", "slider_leaf")


def wrap(a):
    return (a + 180.0) % 360.0 - 180.0


def lon_to(px, py, tx, ty):
    return -math.degrees(math.atan2(ty - py, tx - px))


def dir_of(lon):
    t = math.radians(-lon)
    return math.cos(t), math.sin(t)


def ray_hit(px, py, dx, dy, poly):
    """Distance along the ray to the first edge of a convex polygon, or None."""
    best = None
    n = len(poly)
    for i in range(n):
        ax, ay = poly[i]; bx, by = poly[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        det = -dx * ey + ex * dy
        if abs(det) < 1e-12:
            continue
        rx, ry = ax - px, ay - py
        t = (rx * (-ey) - (-ex) * ry) / det
        s = (dx * ry - dy * rx) / det
        if t > 1e-6 and -1e-9 <= s <= 1 + 1e-9:
            best = t if best is None else min(best, t)
    return best


def kind_of(name):
    if name.startswith("b") and "sheer" in name or "sheer" in name:
        return "curtain"
    if any(name.startswith(w) for w in WALL_NAMES) or name == "wall":
        return "wall"
    if name.startswith("door"):
        return "wall"
    return "furniture"


class Geometry:
    def __init__(self, items, floor_of):
        # items: dicts name, poly, z0, z1, level
        self.obst = [it for it in items if it["z1"] >= 1.0 and it["z0"] <= 2.2 and not any(it["name"].startswith(g) for g in GLASS_NAMES)]
        self.glass = [it for it in items if any(it["name"].startswith(g) for g in GLASS_NAMES)]
        self.floor_of = floor_of

    def cast(self, px, py, lon, level):
        dx, dy = dir_of(lon)
        best = (8.0, "open")
        for it in self.obst:
            if it["level"] != level:
                continue
            t = ray_hit(px, py, dx, dy, it["poly"])
            if t is not None and t < best[0]:
                best = (t, kind_of(it["name"]) if it["name"] not in ("wall",) else "wall")
                best = (t, kind_of(it["name"]), it["name"])
        return best if len(best) == 3 else (best[0], best[1], "open")

    def metrics(self, px, py, lon, level):
        hits = []
        k = -FRAME_HALF
        while k <= FRAME_HALF + 1e-9:
            hits.append(self.cast(px, py, lon + k, level))
            k += STEP
        n = len(hits)
        wall_fill = sum(1 for d, kd, _ in hits if kd in ("wall", "curtain") and d < 2.6) / n
        near_fill = sum(1 for d, kd, _ in hits if d < 1.0) / n
        centre = [self.cast(px, py, lon + k, level) for k in (-5.0, 0.0, 5.0)]
        c0 = min(d for d, _, _ in centre)
        c0_kind = min(centre, key=lambda h: h[0])[1]
        openness = sum(min(d, 8.0) for d, _, _ in hits) / n
        return dict(wall_fill=round(wall_fill, 3), near_fill=round(near_fill, 3), c0=round(c0, 2), c0_kind=c0_kind, openness=round(openness, 2))

    def target_visible(self, px, py, tx, ty, level, box_name=None):
        lon = lon_to(px, py, tx, ty)
        dist = math.hypot(tx - px, ty - py)
        d, kd, nm = self.cast(px, py, lon, level)
        if box_name is not None:
            return nm == box_name or d >= dist - 0.25
        return d >= dist - 0.25


def score_stop(geo, px, py, level, targets, tour_look, journey_look):
    """targets: list of (label, x, y, box_name|None). Returns the best candidate with its metrics."""
    cands = []
    for label, tx, ty, box in targets:
        lt = lon_to(px, py, tx, ty)
        vis = geo.target_visible(px, py, tx, ty, level, box)
        m = geo.metrics(px, py, lt, level)
        ok = vis and m["wall_fill"] <= 0.35 and m["near_fill"] == 0.0 and m["c0"] >= 1.2
        score = (1 if ok else 0) * 100 - m["wall_fill"] * 40 - m["near_fill"] * 60 + min(m["c0"], 4.0) * 3 + (2 if vis else -50)
        cands.append(dict(label=label, lon=round(lt, 1), visible=vis, ok=ok, score=round(score, 2), **m))
    best = max(cands, key=lambda c: c["score"])
    tour_m = geo.metrics(px, py, tour_look, level) if tour_look is not None else None
    jour_m = geo.metrics(px, py, journey_look, level) if journey_look is not None else None
    return dict(chosen=best, candidates=cands, tour=tour_m, journey=jour_m)


def open_view(geo, px, py, level):
    """Best open view (no target): the look with the most free space that keeps the frame clear of walls and curtains."""
    best = None
    lon = -180.0
    while lon < 180.0:
        m = geo.metrics(px, py, lon, level)
        if m["wall_fill"] <= 0.2 and m["near_fill"] == 0.0 and m["c0"] >= 1.5:
            s = m["openness"]
            if best is None or s > best[0]:
                best = (s, round(lon, 1), m)
        lon += 1.0
    return best


def load_simplex(dump_path):
    d = json.load(open(dump_path))
    items = []
    for b in d["boxes"]:
        xs = [p[0] for p in b["poly"]]; ys = [p[1] for p in b["poly"]]
        if max(xs) - min(xs) < 0.02 or max(ys) - min(ys) < 0.02:
            continue
        items.append(dict(name=b["name"], poly=[tuple(p) for p in b["poly"]], z0=b["z0"], z1=b["z1"], level=0))
    return Geometry(items, lambda nid: 0.0)


def load_duplex():
    sys.path.insert(0, TOOLS)
    import validate_duplex_paths as V
    m = V.Model(V.SHELL, V.TOUR, "planner")
    items = []
    for b in m.blockers:
        lvl = 1 if b["level"] == "upper" else 0
        items.append(dict(name=b["name"], poly=[tuple(p) for p in b["poly"]], z0=b["z0"], z1=b["z1"], level=lvl))
    return Geometry(items, lambda nid: 0.0), m


# Composition targets per stop: (label, x, y, box_name or None). `open` = judge the best open view instead of a target.
# Centroids come from the scene footprints (simplex: scene dump; duplex: validator Model). Each entry says why.
SIMPLEX_TARGETS = {
    "S0": dict(why="private lift door dead ahead: the arrival", targets=[("lift door", -4.31, 10.10, "lift_door")]),
    "S1": dict(why="vestibule: the arch into the living room", targets=[("living interior", 2.0, 3.95, None)]),
    "S3": dict(why="living room: sofa group, TV wall and the south glazing", targets=[
        ("sofa a", 2.50, 3.05, "asset:sofaa"), ("coffee table", 2.00, 1.75, "asset:coffee"), ("TV wall", 0.07, 1.32, "tv"),
        ("south glazing", 2.14, 0.0, None)]),
    "S4": dict(why="dining: table with the living room behind", targets=[("dining table", 2.07, 5.44, "dtable"), ("lounge chair", 5.0, 4.0, "asset:lounge1")]),
    "S5": dict(why="kitchen: sink and window run", targets=[("sink", 4.62, 9.34, "sink"), ("cooktop", 4.60, 8.45, "hob"), ("kitchen window", 5.04, 9.35, None)]),
    "S6": dict(why="balcony: open view past the rail", open=True),
    "S7": dict(why="bedroom 2: bed with window", targets=[("bed 2", -5.10, 1.27, "asset:bed2")]),
    "S8": dict(why="toilet 2: WC and basin", targets=[("WC", -7.87, 4.14, "wc_bowl"), ("basin", -8.20, 5.55, "t2_basin")]),
    "S9": dict(why="bedroom 1: bed", targets=[("bed 1", -2.78, 0.50, "asset:bed1")]),
    "S10": dict(why="bedroom 3: bed", targets=[("bed 3", -1.50, 11.58, "asset:bed3")]),
}
DUPLEX_TARGETS = {
    "D0": dict(why="arrival court: private lift dead ahead", targets=[("lift", 4.82, 9.90, None)]),
    "D1": dict(why="vestibule: through the arch into the double-height living room", targets=[("living", 9.5, 2.4, None)]),
    "D2": dict(why="double-height living room: coffee table and sofas", targets=[("coffee table", 11.88, 1.71, "coffee"), ("sofa L", 12.0, 2.73, "sofa_L")]),
    "D4": dict(why="stair landing: up the flight to the upper landing", targets=[("upper landing", 8.7, 5.4, None)]),
    "D5": dict(why="dining: table", targets=[("dining table", 11.40, 8.36, "dtable")]),
    "D6": dict(why="kitchen: counter run", targets=[("counter run", 6.73, 11.12, "k_run"), ("back counter", 8.05, 12.98, "bk_counter")]),
    "D7": dict(why="double-height balcony: open view", open=True),
    "D8": dict(why="bedroom 1: bed", targets=[("bed 1", 3.50, 1.49, "bed_b1")]),
    "D9": dict(why="upper landing: open view over the gallery", open=True),
    "D10": dict(why="bedroom 2: bed", targets=[("bed 2", 3.50, 1.49, "bed_b2")]),
    "D11": dict(why="toilet 2: WC", targets=[("WC", 1.44, 5.25, "t2_wc")]),
    "D12": dict(why="bedroom 3: bed", targets=[("bed 3", 10.80, 8.88, "bed_b3")]),
    "D13": dict(why="bedroom 4: bed", targets=[("bed 4", 7.40, 11.28, "bed_b4")]),
    "D14": dict(why="upper balcony: open view", open=True),
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--home", choices=["simplex", "duplex"], required=True)
    ap.add_argument("--dump")
    ap.add_argument("--tour")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    if a.home == "simplex":
        geo = load_simplex(a.dump)
        tour = json.load(open(a.tour or os.path.join(ROOT, "web", "public", "data", "tours", "simplex2.json")))
        TARGETS = SIMPLEX_TARGETS
    else:
        geo, model = load_duplex()
        tour = model.tour
        TARGETS = DUPLEX_TARGETS
    nodes = {n["id"]: n for n in tour["nodes"]}
    level_of = {nid: (1 if n.get("level", 0) == 1 else 0) for nid, n in nodes.items()}
    out = {}
    for nid, spec in TARGETS.items():
        n = nodes[nid]
        px, py = n["xy"]
        lvl = level_of[nid]
        if spec.get("open"):
            ov = open_view(geo, px, py, lvl)
            res = dict(open_view=dict(lon=ov[1], metrics=ov[2]) if ov else None, tour=geo.metrics(px, py, n["look_lon"], lvl))
        else:
            res = score_stop(geo, px, py, lvl, spec["targets"], n["look_lon"], spec.get("journey_look"))
        res["node_room"] = n.get("room")
        res["tour_look"] = n["look_lon"]
        res["why"] = spec.get("why", "")
        out[nid] = res
        ch = res.get("chosen")
        if ch:
            print(f"{nid:4s} tour {n['look_lon']:8.1f} -> {ch['label']:22s} lon {ch['lon']:8.1f} ok={ch['ok']!s:5s} "
                  f"wall {ch['wall_fill']:.2f} near {ch['near_fill']:.2f} c0 {ch['c0']:.2f} ({ch['c0_kind']})")
        else:
            ov = res.get("open_view")
            print(f"{nid:4s} tour {n['look_lon']:8.1f} open-view -> {ov and ov['lon']}")
    json.dump(out, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
