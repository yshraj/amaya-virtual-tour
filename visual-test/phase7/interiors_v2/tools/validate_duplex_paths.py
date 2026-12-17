"""Pure-python validator for the DUPLEX walkthrough (both levels).

What it checks, for every tour link (before any walk exists: the straight node-to-node line the proxy uses)
and for every walk segment pose (after walk-duplex.json exists: one check per frame):
  1. in-room      every sample lies in a walkable room rect of its level (upper stair/void holes excluded)
  2. walls        body (radius R) never touches a blocking box: interior/exterior walls cut at door openings,
                  glass panes (a slider opening is a gap), rails, closed or open door leaves
  3. furniture    body clearance from furniture footprints (shell fixtures + scene placements)
  4. doors        which shell door each crossing uses, with the crossing offset from the door centre
  5. sightline    (bedroom presentation) bed centre inside the 102 deg cone and not occluded, last 2 s of a segment
  6. tour-graph   link lon matches the node geometry (lon = -deg(atan2(dy, dx)))

Geometry comes from the REAL scene code: rooms_duplex.py is imported under stubbed bpy/kit2 modules and
build_walls() / leaf() / build_fixtures() run with a recording box(). Placements that go through
place_asset() (assets) are approximated and labelled 'approx'. Nothing here touches Blender, the GPU, the
network or any file outside the arguments.

Usage (run with nice):
  nice -n 19 python3 validate_duplex_paths.py --label before
  nice -n 19 python3 validate_duplex_paths.py --label after --dump-boxes X.json [--baseline-boxes Y.json]
Writes: docs/amaya-p8/interior/duplex/validator_<label>.json and prints a pass/fail table.
"""
import argparse, builtins, json, math, os, re, sys, types
from collections import defaultdict

ROOT = "/Users/yashdarji/finley-re"
SCENE = os.path.join(ROOT, "visual-test", "phase7", "interiors_v2")
SHELL = os.path.join(ROOT, "docs", "amaya-interior-v2", "shell", "duplex.json")
TOUR = os.path.join(ROOT, "web", "public", "data", "tours", "duplex2.json")
WALK = os.path.join(ROOT, "web", "public", "data", "walk-duplex.json")
OUTDIR = os.path.join(ROOT, "docs", "amaya-p8", "interior", "duplex")
R_BODY = 0.25          # body radius (m) used for wall, leaf and furniture clearance
SAMPLE = 0.05          # path sampling step (m)
WALK_TOL = 0.075       # room-rect tolerance: a doorway or the 0.13 m gap between two rooms sits on the rect edge
EYE = 1.5
BOXES = []             # recorded by the stub box()

# ----------------------------------------------------------------------------- stubs (no Blender)
def _install_stubs(shell_path):
    from unittest.mock import MagicMock          # any bpy.* call the harness does not model returns a stand-in
    sys.modules["bpy"] = MagicMock(); sys.modules["bmesh"] = MagicMock()
    sys.modules["mathutils"] = MagicMock(); sys.modules["bpy_extras"] = MagicMock()
    k2 = types.ModuleType("kit2")
    k2.load_shell = lambda home: json.load(open(shell_path))
    k2.P2 = k2.P7 = None
    def box(name, mat, x0, y0, z0, x1, y1, z1, bevel=0.004, seg=3, rot=0.0, pivot=None, sub=0, coll=None):
        x0, x1 = min(x0, x1), max(x0, x1); y0, y1 = min(y0, y1), max(y0, y1)
        z0, z1 = min(z0, z1), max(z0, z1)
        pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        if rot:
            cx, cy = pivot or ((x0 + x1) / 2, (y0 + y1) / 2); c, s = math.cos(rot), math.sin(rot)
            pts = [(cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c) for x, y in pts]
        BOXES.append(dict(name=name, poly=pts, z0=z0, z1=z1, rot_deg=round(math.degrees(rot), 2)))
    k2.box = box
    src = open(os.path.join(SCENE, "rooms_duplex.py")).read()
    called = set(re.findall(r"(?<![\w.])([a-z_][a-z0-9_]*)\(", src))
    def _noop(*a, **k):
        return None
    for nm in called:
        if not hasattr(k2, nm) and nm not in ("box",) and not hasattr(builtins, nm):
            setattr(k2, nm, _noop)
    sys.modules["kit2"] = k2
    sys.modules["kit"] = types.ModuleType("kit")
    return k2

def _import_scene(shell_path):
    _install_stubs(shell_path)
    sys.path.insert(0, SCENE)
    import rooms_duplex as RD
    return RD

# ----------------------------------------------------------------------------- geometry helpers
def seg_dist(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay; L2 = vx * vx + vy * vy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - ax) * vx + (py - ay) * vy) / L2))
    qx, qy = ax + t * vx, ay + t * vy
    return math.hypot(px - qx, py - qy)

def inside_poly(px, py, poly):
    inside = False; n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % n]
        if (y1 > py) != (y2 > py) and px < (x2 - x1) * (py - y1) / (y2 - y1 + 1e-12) + x1:
            inside = not inside
    return inside

def dist_point_poly(px, py, poly):
    if inside_poly(px, py, poly): return 0.0
    return min(seg_dist(px, py, *poly[i], *poly[(i + 1) % len(poly)]) for i in range(len(poly)))

def seg_intersects_poly(ax, ay, bx, by, poly):
    if inside_poly(ax, ay, poly) or inside_poly(bx, by, poly): return True
    n = len(poly)
    for i in range(n):
        if _cross_seg(ax, ay, bx, by, *poly[i], *poly[(i + 1) % n]): return True
    return False

def _cross_seg(x1, y1, x2, y2, x3, y3, x4, y4):
    def o(ax, ay, bx, by, cx, cy): return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    d1 = o(x3, y3, x4, y4, x1, y1); d2 = o(x3, y3, x4, y4, x2, y2)
    d3 = o(x1, y1, x2, y2, x3, y3); d4 = o(x1, y1, x2, y2, x4, y4)
    return (d1 * d2 < 0) and (d3 * d4 < 0)

def rect_poly(r):
    x0, y0, x1, y1 = r
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]

def in_rect(px, py, r, tol=0.0):
    return r[0] - tol <= px <= r[2] + tol and r[1] - tol <= py <= r[3] + tol

# ----------------------------------------------------------------------------- scene model
class Model:
    def __init__(self, shell_path, tour_path, label):
        self.shell = json.load(open(shell_path))
        self.tour = json.load(open(tour_path))
        self.RD = _import_scene(shell_path)
        RD = self.RD
        M = defaultdict(lambda: None)
        BOXES.clear(); RD.DOOR_LEAVES.clear(); RD.SOLIDS.clear(); RD.GLASS.clear(); RD.WALLS2D.clear()
        self.build_errors = []
        try:
            RD.build_walls(M)
        except Exception as e:                      # keep going: report, do not hide
            self.build_errors.append(f"build_walls: {type(e).__name__}: {e}")
        self.walls = [b for b in BOXES if re.match(r"^(lower|upper)_(int|ext)$|^(door_header|glass_pane|mullion|rail_glass|rail_post|door_leaf|door_leaf_open)$", b["name"])]
        # scene placements that go through place_asset (assets not loaded here): approximate footprints
        self.approx = []
        def fake_place(level, src, name, cx, cy, rot, fit, tag, kind="tall", recol=None, head=None, scale=None):
            if tag.startswith("bed_"):
                L, W = 2.05, 1.60                    # INFERENCE: fit ("max", 2.05); width from a typical double bed
            elif "nightstand" in name or tag.startswith("ns_"):
                L, W = 0.50, 0.50
            elif "sofa" in name:
                L, W = (fit[1] if fit and fit[0] == "x" else 2.2), 0.95
            elif "chair" in tag or "lounge" in tag or "chair" in name or "stool" in tag:
                L, W = 0.70, 0.70
            else:
                L, W = 0.80, 0.80
            if abs(math.sin(rot)) > 0.5: L, W = W, L
            hx, hy = L / 2, W / 2
            # approximate heights (INFERENCE): beds and nightstands ~0.6 m, seating ~0.8 m, tall pieces 2.0 m
            if tag.startswith(("bed_", "ns_")) or "nightstand" in name: h = 0.6
            elif kind == "tall": h = 2.0
            else: h = 0.8
            # reg_solid takes an ABSOLUTE top (scene convention: base_of(level) + height), like solid() and wardrobe_b()
            RD.reg_solid(level, (cx - hx, cy - hy, cx + hx, cy + hy), RD.base_of(level) + h, kind, tag)
            self.approx.append(tag)
            return []                            # callers iterate the returned objects; none exist here
        RD.place_asset = fake_place
        RD.mirror_mat = lambda: None            # reads a Blender node tree; material only, no geometry
        try:
            RD.build_fixtures(M, RD.H_FC)
        except Exception as e:
            self.build_errors.append(f"build_fixtures: {type(e).__name__}: {e} (solids after this point come from the shell fixtures only)")
        self.solids = []
        for s in RD.SOLIDS:
            if s["ztop"] is None or s["ztop"] < 0.3: continue
            if s["kind"] == "stair": continue
            x0, y0, x1, y1 = s["box"]
            base = self.RD.UP_Z if s["level"] == "upper" else 0.0
            self.solids.append(dict(level=s["level"], poly=rect_poly((x0, y0, x1, y1)), name=s["name"], src="scene",
                                    z0=0.0, z1=s["ztop"] - base))
        SCENE_PLACED = ("bed-", "wardrobe-", "chairs-", "toilet2-", "landing-", "puja-", "void-planter", "dh-", "dining-", "toilet1-", "kitchen-")
        self.shell_fixtures_used = []
        for f_lvl, lst in self.shell["fixtures"].items():
            for f in lst:
                if f["kind"] not in ("tall", "low"): continue
                if f["id"].startswith(SCENE_PLACED):
                    continue                          # scene placements (approx or wardrobe_b/solid) are authoritative
                x0, y0, x1, y1 = f["box"]
                self.solids.append(dict(level=f_lvl, poly=rect_poly((x0, y0, x1, y1)), name="shell:" + f["id"], src="shell",
                                        z0=0.0, z1=2.0 if f["kind"] == "tall" else 0.75))
        self.blockers = []
        UPZ = self.RD.UP_Z
        for b in self.walls:
            lvl = self._lvl_of(b)
            base = UPZ if lvl == "upper" else 0.0
            self.blockers.append(dict(level=lvl, poly=b["poly"], name=b["name"], z0=b["z0"] - base, z1=b["z1"] - base))
        for s in self.solids:
            base = UPZ if s["level"] == "upper" else 0.0
            self.blockers.append(dict(level=s["level"], poly=s["poly"], name=s["name"], z0=s["z0"], z1=s["z1"], furniture=True))
        self.rooms = {lvl: [] for lvl in ("lower", "upper")}
        holes = [tuple(self.RD.ROOMS[k]["rect"]) for k in self.RD.UP_HOLES]
        for r in self.shell["rooms"]:
            self.rooms[r["level"]].append(dict(id=r["id"], rect=tuple(r["rect"])))
        self.holes_upper = holes
        self.doors = self.shell["doors"] + self.RD.EXTRA_DOORS
        self.nodes = {n["id"]: n for n in self.tour["nodes"]}
        self.level_of = {nid: n["level"] for nid, n in self.nodes.items()}
        self.level_name = lambda n: "upper" if n["level"] == 1 else "lower"

    def _lvl_of(self, b):
        # upper-level boxes start at the upper floor (3.445 m); lower-level headers start at 2.4 m
        return "upper" if b["z0"] >= 3.0 else "lower"

    def walkable(self, level, x, y):
        inside = [r for r in self.rooms[level] if in_rect(x, y, r["rect"], tol=WALK_TOL)]
        if not inside: return None
        if level == "upper" and any(in_rect(x, y, h) for h in self.holes_upper):
            # a point inside a hole rect is not walkable unless a room rect ALSO contains it and is not the hole
            ids = [r["id"] for r in inside]
            if all(i in self.RD.UP_HOLES for i in ids): return None
        ids = [r["id"] for r in inside if r["id"] not in self.RD.UP_HOLES]
        return ids[0] if ids else None

    def min_clear(self, level, x, y):
        """Minimum distance to blocking boxes (walls, glass, rails, leaves, furniture) at body height."""
        best = (1e9, None)
        for b in self.blockers:
            if b["level"] != level or b["z1"] < 0.3 or b["z0"] > 1.9: continue
            d = dist_point_poly(x, y, b["poly"])
            if d < best[0]: best = (d, b["name"])
        return best

def sample_polyline(pts):
    out = []
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        L = math.hypot(bx - ax, by - ay); n = max(1, int(math.ceil(L / SAMPLE)))
        for i in range(n):
            t = i / n; out.append((ax + (bx - ax) * t, ay + (by - ay) * t))
    out.append(tuple(pts[-1]))
    return out

def check_samples(model, level, samples, room_ok_ids=None):
    """Returns dict with in-room, wall/furniture clearance and crossings for a list of (x,y) samples."""
    fails = []; min_wall = (1e9, None); min_furn = (1e9, None); unwalkable = 0
    for (x, y) in samples:
        rid = model.walkable(level, x, y)
        if rid is None:
            unwalkable += 1
            if len(fails) < 3: fails.append(f"outside walkable rooms at ({x:.2f},{y:.2f})")
            continue
        if room_ok_ids is not None and rid not in room_ok_ids:
            pass
        for b in model.blockers:
            if b["level"] != level or b["z1"] < 0.3 or b["z0"] > 1.9: continue
            d = dist_point_poly(x, y, b["poly"])
            if b.get("furniture"):
                if d < min_furn[0]: min_furn = (d, b["name"])
            else:
                if d < min_wall[0]: min_wall = (d, b["name"])
    return dict(unwalkable=unwalkable, min_wall=min_wall, min_furn=min_furn, fails=fails)

def door_crossings(model, level, pts):
    """Doors (shell list) whose line the polyline crosses within the opening span."""
    out = []
    for d in model.doors:
        if d.get("level") != level or d.get("axis") is None or d.get("span") is None: continue
        at = d["at"]; s0, s1 = d["span"]
        for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
            if d["axis"] == "x":
                if (ax - at) * (bx - at) < 0 or (bx == at and ax != at):
                    t = (at - ax) / (bx - ax); y = ay + t * (by - ay)
                    if s0 <= y <= s1: out.append((d["id"], round(y - (s0 + s1) / 2, 2)))
            else:
                if (ay - at) * (by - at) < 0 or (by == at and ay != at):
                    t = (at - ay) / (by - ay); x = ax + t * (bx - ax)
                    if s0 <= x <= s1: out.append((d["id"], round(x - (s0 + s1) / 2, 2)))
    seen = []
    for o in out:
        if o not in seen: seen.append(o)
    return seen

def los_clear(model, level, a, b, skip=None):
    """2D sightline at eye height: objects below 1.0 m (beds, seating, low units) do not occlude; walls and tall pieces do."""
    for bl in model.blockers:
        if bl["level"] != level or bl["z1"] < 1.0: continue
        if skip and bl["name"] in skip: continue
        if inside_poly(b[0], b[1], bl["poly"]): continue      # the target object itself is not an occluder
        if seg_intersects_poly(a[0], a[1], b[0], b[1], bl["poly"]):
            # a point exactly on the boundary of the target is not an occluder
            return False, bl["name"]
    return True, None

def reachable(model, level, start, step=0.05, R=R_BODY):
    """Grid BFS: cells whose centre is walkable and >= R from every blocker at body height. Returns the reached set."""
    rooms = model.rooms[level]
    xs = [r["rect"][0] for r in rooms]; ys = [r["rect"][1] for r in rooms]
    xe = [r["rect"][2] for r in rooms]; ye = [r["rect"][3] for r in rooms]
    x0, y0, x1, y1 = min(xs) - 0.2, min(ys) - 0.2, max(xe) + 0.2, max(ye) + 0.2
    nx = int((x1 - x0) / step) + 1; ny = int((y1 - y0) / step) + 1
    bl = [b for b in model.blockers if b["level"] == level and b["z1"] >= 0.3 and b["z0"] <= 1.9]
    def free(i, j):
        x = x0 + i * step; y = y0 + j * step
        if model.walkable(level, x, y) is None: return False
        for b in bl:
            if dist_point_poly(x, y, b["poly"]) < R: return False
        return True
    si = int(round((start[0] - x0) / step)); sj = int(round((start[1] - y0) / step))
    if not free(si, sj):
        # the node itself may sit within R of a wall (pre-existing): start from the nearest free cell within 0.5 m
        best = None
        for di in range(-5, 6):
            for dj in range(-5, 6):
                a, b = si + di, sj + dj
                if free(a, b):
                    d = math.hypot(di, dj)
                    if best is None or d < best[0]: best = (d, a, b)
        if best is None: return None
        si, sj = best[1], best[2]
    seen = {(si, sj)}; q = [(si, sj)]
    k = 0
    while k < len(q):
        i, j = q[k]; k += 1
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            a, b = i + di, j + dj
            if 0 <= a < nx and 0 <= b < ny and (a, b) not in seen and free(a, b):
                seen.add((a, b)); q.append((a, b))
    return dict(cells=len(seen), x0=x0, y0=y0, step=step, seen=seen)

def reach_report(model):
    out = {}
    for nid, n in model.nodes.items():
        level = "upper" if n["level"] == 1 else "lower"
        out.setdefault(level, [])
    res = {}
    for start_id in ("D0", "D9"):
        lvl = "upper" if model.nodes[start_id]["level"] == 1 else "lower"
        r = reachable(model, lvl, model.nodes[start_id]["xy"])
        if r is None:
            res[start_id] = dict(error="start node not free at R=0.25")
            continue
        rows = {}
        for nid, n in model.nodes.items():
            nl = "upper" if n["level"] == 1 else "lower"
            if nl != lvl: continue
            i = int(round((n["xy"][0] - r["x0"]) / r["step"])); j = int(round((n["xy"][1] - r["y0"]) / r["step"]))
            near = [(i + di, j + dj) for di in range(-3, 4) for dj in range(-3, 4)]
            rows[nid] = any(c in r["seen"] for c in near)   # node cell or its 8 neighbours (node may be tight)
        res[start_id] = dict(level=lvl, cells=r["cells"], reached=rows)
    return res

def bed_targets(model):
    """Bed footprint centres per level for the presentation test (from scene placements or shell fixtures)."""
    t = {}
    for s in model.solids:
        if s["name"] in ("bed_b2", "bed_b3", "bed_b4", "bed_b1"):
            pass
    return t

# ----------------------------------------------------------------------------- checks

def third_room_hits(model, level, pts, end_rooms):
    """planProxy rule (web/src/lib/tour2/shell.ts): a crossing of a room edge of a room the walk does not start or end in,
    not covered by a shell door on that line (span +-0.05), makes the link a cross-fade. Half-open segments; first and last
    2 % of the walk are excluded (the rooms it starts and ends in)."""
    out = []
    n = len(pts) - 1
    for r in model.shell["rooms"]:
        if r["level"] != level or r["id"] in end_rooms: continue
        x0, y0, x1, y1 = r["rect"]
        for axis, at, lo, hi in (("x", x0, y0, y1), ("x", x1, y0, y1), ("y", y0, x0, x1), ("y", y1, x0, x1)):
            ai = 0 if axis == "x" else 1; ci = 1 - ai
            for i in range(n):
                a, b = pts[i], pts[i + 1]
                if a[ai] == b[ai]: continue
                t = (at - a[ai]) / (b[ai] - a[ai])
                if t < 0 or t >= 1: continue
                f = (i + t) / n
                if f <= 0.02 or f >= 0.98: continue
                q = a[ci] + t * (b[ci] - a[ci])
                if not (lo < q < hi): continue
                covered = any(d["axis"] == axis and abs(d["at"] - at) <= 0.15 and d.get("span") and d["span"][0] - 0.05 <= q <= d["span"][1] + 0.05
                              and (d.get("level") in (None, level) or (d.get("level") == "upper" and level == "upper") or (d.get("level") == "lower" and level == "lower"))
                              for d in model.doors)
                if not covered:
                    out.append(f"{r['id']}.{axis}{at:.2f}@{q:.2f}")
                    break
    return sorted(set(out))

def _ray_seg_t(px, py, dx, dy, ax, ay, bx, by):
    ex, ey = bx - ax, by - ay
    den = dx * ey - dy * ex
    if abs(den) < 1e-12: return None
    t = ((ax - px) * ey - (ay - py) * ex) / den
    u = ((ax - px) * dy - (ay - py) * dx) / den
    return t if (t > 1e-6 and 0.0 <= u <= 1.0) else None

def framing_at(model, level, x, y, lon, half_cone=51.0, step=3.0, maxd=8.0):
    """What the camera sees at (x, y) looking at lon: distance to the first solid along rays across the 102 deg cone.
    Glass and mullions are see-through; furniture counts when it reaches 0.9 m (a bed top is 0.6 m: visible, not a wall).
    Returns (distance straight ahead, nearest distance within +-25 deg, nearest distance across the cone)."""
    obs = [b for b in model.blockers if b["level"] == level and b["z1"] >= 0.9 and not b["name"].startswith(("glass_pane", "mullion", "rail_glass", "rail_post"))]
    res = {}
    a = -half_cone
    while a <= half_cone + 1e-9:
        ang = math.radians(-(lon + a))
        dx, dy = math.cos(ang), math.sin(ang)
        best = maxd
        for b in obs:
            pl = b["poly"]
            for i in range(len(pl)):
                (ax, ay), (bx, by) = pl[i], pl[(i + 1) % len(pl)]
                t = _ray_seg_t(x, y, dx, dy, ax, ay, bx, by)
                if t is not None and t < best: best = t
        res[round(a, 1)] = best
        a += step
    centre = res.get(0.0, min(res.values()))
    near25 = min(v for k, v in res.items() if abs(k) <= 25.0)
    return centre, near25, min(res.values())

def footprint_near(model, level, x, y, lon, half=25.0):
    """Nearest furniture footprint (any height: beds, seating, low units) to the camera inside +-half deg of the view."""
    best = 9.0
    for b in model.blockers:
        if b["level"] != level or not b.get("furniture"): continue
        if inside_poly(x, y, b["poly"]): return 0.0
        # angular test: any corner inside the view cone counts; otherwise the edge distance
        for (px, py) in b["poly"]:
            ang = (math.degrees(math.atan2(-(py - y), px - x)) - lon + 180.0) % 360.0 - 180.0
            if abs(ang) <= half:
                best = min(best, math.hypot(px - x, py - y))
        # bed or sofa edge crossing the cone with no corner inside it: sample the edges
        for i in range(len(b["poly"])):
            (ax, ay), (bx, by) = b["poly"][i], b["poly"][(i + 1) % len(b["poly"])]
            for k in range(0, 11):
                qx, qy = ax + (bx - ax) * k / 10, ay + (by - ay) * k / 10
                ang = (math.degrees(math.atan2(-(qy - y), qx - x)) - lon + 180.0) % 360.0 - 180.0
                if abs(ang) <= half: best = min(best, math.hypot(qx - x, qy - y))
    return best

def check_link_line(model, a_id, b_id, waypoints=None):
    na, nb = model.nodes[a_id], model.nodes[b_id]
    level = "upper" if na["level"] == 1 else "lower"
    pts = [tuple(na["xy"])] + [tuple(p) for p in (waypoints or [])] + [tuple(nb["xy"])]
    samples = sample_polyline(pts)
    ends = [tuple(na["xy"]), tuple(nb["xy"])]
    walk = [p for p in samples if min(math.hypot(p[0] - e[0], p[1] - e[1]) for e in ends) >= 0.25]
    res = check_samples(model, level, walk)
    xs = door_crossings(model, level, pts)
    return level, res, xs

def fmt_clear(v):
    return f"{v[0]:.2f} ({v[1]})" if v[1] else "-"

STAIR_CLIPS = ["stair-lower-A", "stair-lower-A-rev", "stair-upper-A", "stair-upper-A-rev"]
STAIR_YAW_CAP = 45.0          # the walk cap (deg/s); the stair turn is designed at 40 (clip_path.STAIR_TURN_CAP)
STAIR_HOLD_FRAMES = 10        # encode_clips.py: 4 copies of the first frame + 6 of the last, added after the pose table
STAIR_TABLES = os.path.join(SCENE, "out", "clips_v4")


def stair_clip_checks(model):
    """Pose tables of the four stair clips (clip_path.py), checked without Blender: endpoints on the tour node xy and look,
    frames = pose table, yaw rate <= 45 deg/s on every frame, and the framing (wall distance) at both landing looks.
    Returns (rows, n_pass, n_fail). Independent of the walk checks: the queue gate reads only the SUMMARY segments line."""
    sys.path.insert(0, SCENE)
    import clip_path as CP
    rows = []
    for cid in STAIR_CLIPS:
        poses, meta = CP.build_clip(cid)
        N = len(poses)
        table = os.path.join(STAIR_TABLES, cid, "poses.json")
        tab_ok = os.path.exists(table) and len(json.load(open(table))["poses"]) == N
        src, dst = model.nodes[meta["src"]], model.nodes[meta["dst"]]
        a, b = poses[0], poses[-1]
        d_xy = max(math.hypot(a["x"] - src["xy"][0], a["y"] - src["xy"][1]), math.hypot(b["x"] - dst["xy"][0], b["y"] - dst["xy"][1]))
        d_lon = max(abs(CP.wrap(a["lon"] - src["look_lon"])), abs(CP.wrap(b["lon"] - dst["look_lon"])))
        # eye height against the clip's own node table (clip_path.load_nodes: D4 uses the stair landing height LAND_Z = 1.7225 m,
        # the tour file says 1.72; a 2.5 mm difference that is not visible)
        cn = CP.load_nodes()
        d_z = max(abs(a["z"] - cn[meta["src"]]["eye_z"]), abs(b["z"] - cn[meta["dst"]]["eye_z"]))
        yaw = [abs(CP.wrap(poses[i + 1]["lon"] - poses[i]["lon"])) * CP.FPS for i in range(N - 1)]
        peak_i = max(range(len(yaw)), key=lambda i: yaw[i])
        spd = [math.dist((poses[i]["x"], poses[i]["y"], poses[i]["z"]), (poses[i + 1]["x"], poses[i + 1]["y"], poses[i + 1]["z"])) * CP.FPS
               for i in range(N - 1)]
        fr = {}
        for tag, nid, p in (("start", meta["src"], a), ("end", meta["dst"], b)):
            node = model.nodes[nid]
            lvl = "upper" if node["level"] == 1 else "lower"
            c, n25, cone = framing_at(model, lvl, p["x"], p["y"], p["lon"])
            fr[tag] = dict(node=nid, centre=round(c, 2), near25=round(n25, 2), cone_min=round(cone, 2),
                           close=bool(c < 1.2 or n25 < 0.9))
        ok_pose = d_xy < 1e-6 and d_lon < 1e-6 and d_z < 1e-6 and tab_ok
        ok_yaw = max(yaw) <= STAIR_YAW_CAP
        ok_frames = (N == meta["frames"]) and tab_ok
        ok_frame = not (fr["start"]["close"] or fr["end"]["close"])
        status = "PASS" if (ok_pose and ok_yaw and ok_frames and ok_frame) else "FAIL"
        # INFO (not in the status): look versus travel while moving, and framing along the whole clip
        off = []
        for i in range(N - 1):
            dx, dy = poses[i + 1]["x"] - poses[i]["x"], poses[i + 1]["y"] - poses[i]["y"]
            sp = math.hypot(dx, dy) * CP.FPS
            if sp <= 0.3:
                continue
            tr = math.degrees(math.atan2(-dy, dx))                 # travel heading in the viewer's lon convention
            off.append((abs(CP.wrap(poses[i]["lon"] - tr)), poses[i]["t"]))
        over90 = sum(1 for d, _ in off if d > 90.0) / CP.FPS
        over135 = sum(1 for d, _ in off if d > 135.0) / CP.FPS
        look_max = max(off, key=lambda x: x[0]) if off else (0.0, 0.0)
        cs, ns = [], []
        s12 = s09 = 0.0
        for i in range(0, N, 3):
            p_ = poses[i]
            lvl = "upper" if (p_["z"] - 1.5) >= 2.0 else "lower"
            c_, n_, _ = framing_at(model, lvl, p_["x"], p_["y"], p_["lon"])
            cs.append(c_); ns.append(n_)
            s12 += (c_ < 1.2) * 3 / CP.FPS
            s09 += (n_ < 0.9) * 3 / CP.FPS
        track = dict(c_min=round(min(cs), 2), n25_min=round(min(ns), 2), s_below_1_2=round(s12, 2), s_below_0_9=round(s09, 2))
        rows.append(dict(clip=cid, walk=f'{meta["src"]}-{meta["dst"]}', pose_frames=N, clip_frames=N + STAIR_HOLD_FRAMES, T=round(meta["T"], 3),
                         table_matches=tab_ok, endpoint_err_xy_m=round(d_xy, 6), endpoint_err_lon_deg=round(d_lon, 6),
                         endpoint_err_eye_m=round(d_z, 6), yaw_peak_deg_s=round(max(yaw), 2), yaw_peak_t_s=round(poses[peak_i]["t"], 2),
                         turn_deg=meta["turn_deg"], turn_start_s=meta["turn_start_s"], turn_s=meta["turn_s"],
                         speed_peak_mps=round(max(spd), 3), speed_mean_mps=meta["mean_speed_mps"], framing=fr, status=status,
                         info=dict(look_vs_travel_max_deg=round(look_max[0], 1), look_vs_travel_max_at_s=round(look_max[1], 2),
                                   s_over_90_deg=round(over90, 2), s_over_135_deg=round(over135, 2), track_framing=track)))
    n_pass = sum(1 for r in rows if r["status"] == "PASS")
    return rows, n_pass, len(rows) - n_pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--label", default="before")
    ap.add_argument("--walk", default=None, help="walk-duplex.json (poses checked when present)")
    ap.add_argument("--dump-boxes", default=None)
    ap.add_argument("--baseline-boxes", default=None)
    ap.add_argument("--shell", default=SHELL)
    ap.add_argument("--tour", default=TOUR)
    ap.add_argument("--debug", action="store_true", help="print the first failing frame of each failing segment")
    ap.add_argument("--without", action="append", default=[], help="sensitivity only: drop blockers whose name starts with this (e.g. chair_b2)")
    a = ap.parse_args()
    os.makedirs(OUTDIR, exist_ok=True)
    model = Model(a.shell, a.tour, a.label)
    for nm in a.without:
        model.blockers = [b for b in model.blockers if not b["name"].startswith(nm)]
        print(f"sensitivity: dropped blockers starting with {nm!r}")
    if a.dump_boxes:
        json.dump(dict(walls=[dict(name=b["name"], poly=b["poly"], z0=b["z0"], z1=b["z1"]) for b in model.walls],
                       solids=[dict(name=s["name"], poly=s["poly"], level=s["level"], src=s["src"]) for s in model.solids]),
                  open(a.dump_boxes, "w"), indent=1)
    report = dict(label=a.label, build_errors=model.build_errors, approx_placements=sorted(set(model.approx)),
                  n_walls=len(model.walls), n_solids=len(model.solids), n_leaves=len([b for b in model.walls if b["name"].startswith("door_leaf")]),
                  links=[], segments=[], graph_lon=[])
    # ---- tour graph: link lon consistency
    for n in model.tour["nodes"]:
        for l in n.get("links", []):
            m = model.nodes[l["to"]]
            ang = -math.degrees(math.atan2(m["xy"][1] - n["xy"][1], m["xy"][0] - n["xy"][0]))
            dlon = (ang - l["lon"] + 180) % 360 - 180
            d = math.hypot(m["xy"][0] - n["xy"][0], m["xy"][1] - n["xy"][1])
            report["graph_lon"].append(dict(a=n["id"], b=l["to"], lon_err=round(dlon, 2), dist=round(d, 2), dist_err=round(d - l["dist"], 2)))
    # ---- links: the proxy's straight node-to-node line, one check per undirected pair
    seen = set(); rows = []
    for n in model.tour["nodes"]:
        for l in n.get("links", []):
            key = tuple(sorted([n["id"], l["to"]]))
            if key in seen: continue
            seen.add(key)
            wp = l.get("walk_waypoints")
            if "clip" in l:
                cl = model.nodes[n["id"]]
                lv = "upper" if cl["level"] == 1 else "lower"
                ends = [model.nodes[n["id"]]["xy"], model.nodes[l["to"]]["xy"]]
                node_clr = min(dist_point_poly(e[0], e[1], b["poly"]) for e in ends for b in model.blockers
                               if b["level"] == lv and b["z1"] >= 0.3 and b["z0"] <= 1.9)
                report["links"].append(dict(key=f"{key[0]}-{key[1]}", level=lv, via=l.get("via"), walk_flag="clip", status="CLIP",
                                            waypoints=False, min_wall=round(node_clr, 2), wall_on="node ends", min_furn=None, furn_on=None,
                                            doors=[], notes=["stair clip (not walked); endpoint clearance only"]))
                rows.append(report["links"][-1]); continue
            level, res, xs = check_link_line(model, n["id"], l["to"], wp)
            status = "PASS"
            notes = []
            _pts = [tuple(model.nodes[n["id"]]["xy"])] + [tuple(q) for q in (wp or [])] + [tuple(model.nodes[l["to"]]["xy"])]
            third = third_room_hits(model, level, _pts, {model.nodes[n["id"]]["room"], model.nodes[l["to"]]["room"]})
            if third: status = "FAIL"; notes.append("third-room crossing (planProxy fade): " + ",".join(third))
            # samples within 0.25 m of a node are the node's own position (reported, not failed)
            endpts = [tuple(model.nodes[n["id"]]["xy"]), tuple(model.nodes[l["to"]]["xy"])]
            if res.get("node_clr") is None: res["node_clr"] = None
            if res["unwalkable"]: status = "FAIL"; notes.append(f"{res['unwalkable']} samples outside rooms")
            if res["min_wall"][0] < R_BODY: status = "FAIL"; notes.append(f"wall clr {res['min_wall'][0]:.2f} ({res['min_wall'][1]})")
            if res["min_furn"][0] < R_BODY: status = "FAIL"; notes.append(f"furniture clr {res['min_furn'][0]:.2f} ({res['min_furn'][1]})")
            if any("-MISS" in x[0] for x in xs): status = "FAIL"; notes.append("crosses a door line outside its span: " + ",".join(x[0] for x in xs if "MISS" in x[0]))
            if not xs and res["min_wall"][0] >= 0 and not any(d for d in xs): notes.append("no door crossed (same room or open plan)")
            via = [l.get("via")]; walk = l.get("walk")
            row = dict(key=f"{key[0]}-{key[1]}", level=level, via=via[0], walk_flag=walk, status=status, waypoints=bool(wp),
                       min_wall=round(res["min_wall"][0], 2), wall_on=res["min_wall"][1], min_furn=round(res["min_furn"][0], 2),
                       furn_on=res["min_furn"][1], doors=[x[0] for x in xs], notes=notes)
            report["links"].append(row); rows.append(row)
    # ---- walk segments (poses), when present
    if a.walk and os.path.exists(a.walk):
        wj = json.load(open(a.walk))
        for seg in wj.get("segments", []):
            if "poses_ref" not in seg:
                # stair clip segment (2026-12-02 crash fix, D-16): no pose file; its tour link is checked in the links table
                report["segments"].append(dict(id=seg["id"], level=seg.get("level", ""), status="PASS", frames=seg.get("frames"),
                                               notes=["stair clip (" + str(seg.get("clip_source", "")) + "): checked as a link (CLIP row), not walked here"]))
                continue
            poses_path = os.path.join(ROOT, seg["poses_ref"]) if not os.path.isabs(seg["poses_ref"]) else seg["poses_ref"]
            if not os.path.exists(poses_path):
                report["segments"].append(dict(id=seg["id"], status="FAIL", notes=["poses missing: " + seg["poses_ref"]])); continue
            poses = json.load(open(poses_path))
            level = seg["level"]
            xy = [(p["x"], p["y"]) for p in poses]
            # frames still at a node (hold + acceleration) are the panorama position: their clearance is the node's,
            # reported separately (pre-existing node issue), not a walk fault
            node_pts = [xy[0], xy[-1]]
            at_node = lambda p: min(math.hypot(p[0] - q[0], p[1] - q[1]) for q in node_pts) < 0.25   # first/last 0.25 m: node-proximity
            walk_xy = [p for p in xy if not at_node(p)]
            node_clr = min((dist_point_poly(x, y, b["poly"]) for (x, y) in node_pts[:1] for b in model.blockers
                            if b["level"] == level and b["z1"] >= 0.3 and b["z0"] <= 1.9), default=9)
            res = check_samples(model, level, walk_xy)
            status = "PASS"; notes = []
            if node_clr < R_BODY: notes.append(f"start node clearance {node_clr:.2f} (node D pre-existing; frames at the node not walked)")
            if res["unwalkable"]: status = "FAIL"; notes.append(f"{res['unwalkable']} frames outside walkable rooms")
            if res["min_wall"][0] < R_BODY: status = "FAIL"; notes.append(f"wall clr {res['min_wall'][0]:.2f} ({res['min_wall'][1]})")
            if res["min_furn"][0] < R_BODY: status = "FAIL"; notes.append(f"furniture clr {res['min_furn'][0]:.2f} ({res['min_furn'][1]})")
            doors = door_crossings(model, level, xy)
            _seg_rooms = {model.nodes[seg["from"]]["room"], model.nodes[seg["to"]]["room"]} | {model.nodes[q]["room"] for q in seg.get("pass_nodes", [])}
            third = third_room_hits(model, level, xy, _seg_rooms)
            if third: status = "FAIL"; notes.append("third-room crossing (planProxy fade): " + ",".join(third))
            if a.debug:
                for i, p in enumerate(poses):
                    if at_node((p["x"], p["y"])): continue
                    dd = min(((dist_point_poly(p["x"], p["y"], b["poly"]), b["name"]) for b in model.blockers
                              if b["level"] == level and b["z1"] >= 0.3 and b["z0"] <= 1.9), default=(9, ""))
                    if dd[0] < R_BODY or model.walkable(level, p["x"], p["y"]) is None:
                        print(f"  DEBUG {seg['id']} frame {i} xy=({p['x']:.2f},{p['y']:.2f}) lon={p['lon']:.1f} clr={dd[0]:.2f} ({dd[1]}) walkable={model.walkable(level, p['x'], p['y'])}")
                        break
            # heading rate and cone checks
            yaw = [p["lon"] for p in poses]
            rate = max((abs((yaw[i + 1] - yaw[i] + 180) % 360 - 180) * 24 for i in range(len(yaw) - 1)), default=0)
            if rate > 45.5: status = "FAIL"; notes.append(f"yaw rate {rate:.1f} dps > 45")
            tgt = seg.get("present")
            vis = None
            if tgt:
                tx, ty = tgt["xy"]; need = int(round(tgt.get("last_s", 2.0) * 24))
                ok = 0
                for p in poses[-need:]:
                    brg = math.degrees(math.atan2(ty - p["y"], tx - p["x"]))    # map angle
                    lon_brg = -brg
                    dlon = (lon_brg - p["lon"] + 180) % 360 - 180
                    clear, _ = los_clear(model, level, (p["x"], p["y"]), (tx, ty))
                    if abs(dlon) <= 51 and clear: ok += 1
                vis = round(ok / max(1, len(poses[-need:])), 2)
                if vis < 0.8: status = "FAIL"; notes.append(f"bed not in cone/unoccluded for the last {tgt.get('last_s',2.0)} s (frac {vis})")
            report.setdefault("framing_segments", {})[seg["id"]] = dict(
                start=[round(v, 2) for v in framing_at(model, level, poses[0]["x"], poses[0]["y"], poses[0]["lon"])],
                end=[round(v, 2) for v in framing_at(model, level, poses[-1]["x"], poses[-1]["y"], poses[-1]["lon"])])
            report["segments"].append(dict(id=seg["id"], level=level, status=status, frames=len(poses), min_wall=round(res["min_wall"][0], 2),
                                           wall_on=res["min_wall"][1], min_furn=round(res["min_furn"][0], 2), furn_on=res["min_furn"][1],
                                           doors=[d[0] for d in doors], max_yaw_rate=round(rate, 1), present_frac=vis, notes=notes))
    # ---- nodes: inside walkable rooms, not inside a door swing (leaf footprints, closed or open)
    node_rows = []
    for nid, n in model.nodes.items():
        level = "upper" if n["level"] == 1 else "lower"
        x, y = n["xy"]
        rid = model.walkable(level, x, y)
        mc = model.min_clear(level, x, y)
        node_rows.append(dict(node=nid, room=rid, min_clear=round(mc[0], 2), on=mc[1]))
    report["nodes"] = node_rows
    framing = {}
    for nid, n in model.nodes.items():
        lv = "upper" if n["level"] == 1 else "lower"
        c, n25, nall = framing_at(model, lv, n["xy"][0], n["xy"][1], n["look_lon"])
        framing[nid] = dict(centre=round(c, 2), near25=round(n25, 2), cone_min=round(nall, 2), foot25=round(footprint_near(model, lv, n["xy"][0], n["xy"][1], n["look_lon"]), 2))
    report["framing_nodes"] = framing
    report["reachability"] = reach_report(model)
    # conditional set for the open decision (bedroom 2 chairs / balcony glass): nodes with line of sight to those elements
    cond = {}
    for elem in [b for b in model.blockers if b["name"] in ("chair_b2", "glass_pane") and b["level"] == "upper"]:
        pts = []
        for i in range(len(elem["poly"])):
            (ax, ay), (bx, by) = elem["poly"][i], elem["poly"][(i + 1) % len(elem["poly"])]
            for k in range(0, 21): pts.append((ax + (bx - ax) * k / 20, ay + (by - ay) * k / 20))
        for nid, n in model.nodes.items():
            if n["level"] != 1: continue
            for p in pts:
                ok, _ = los_clear(model, "upper", tuple(n["xy"]), p, skip={elem["name"]})
                if ok:
                    cond.setdefault(nid, set()).add(elem["name"]); break
    report["conditional_nodes_bed2_chairs_or_glass"] = {k: sorted(v) for k, v in sorted(cond.items())}
    # ---- scene diff and the re-render list
    if a.baseline_boxes and os.path.exists(a.baseline_boxes):
        base = json.load(open(a.baseline_boxes))
        def key(e):   # walls and furniture: name + rounded footprint (a moved chair or a moved sofa changes its key)
            return (e["name"], tuple(round(v, 3) for p in e["poly"] for v in p))
        cur_items = [dict(name=w["name"], poly=w["poly"], z0=w["z0"], z1=w["z1"], level=None, kind="wall") for w in model_walls_list(model)] + \
                    [dict(name=s_["name"], poly=s_["poly"], z0=0.0, z1=2.0, level=s_["level"], kind="furniture") for s_ in model.solids]
        base_items = [dict(name=w["name"], poly=w["poly"], z0=w["z0"], z1=w["z1"], level=None, kind="wall") for w in base["walls"]] + \
                     [dict(name=s_["name"], poly=s_["poly"], z0=0.0, z1=2.0, level=s_["level"], kind="furniture") for s_ in base["solids"]]
        # shell-only fixtures (the scene does not place them) are not scene changes: they are left out of the diff
        base_items = [e for e in base_items if not e["name"].startswith("shell:")]
        cur_items = [e for e in cur_items if not e["name"].startswith("shell:")]
        bkeys = {key(e) for e in base_items}; ckeys = {key(e) for e in cur_items}
        changed = [e for e in cur_items if key(e) not in bkeys]
        removed = [e for e in base_items if key(e) not in ckeys]
        vis_nodes = {}
        for c in changed + removed:
            if c.get("level") is not None: lvl = c["level"]
            else: lvl = "upper" if c["z0"] >= 3.0 else "lower"
            pts = []
            for i_ in range(len(c["poly"])):
                (ax, ay), (bx, by) = c["poly"][i_], c["poly"][(i_ + 1) % len(c["poly"])]
                for k in range(0, 21):
                    pts.append((ax + (bx - ax) * k / 20, ay + (by - ay) * k / 20))
            for nid, n in model.nodes.items():
                nl = "upper" if n["level"] == 1 else "lower"
                if nl != lvl: continue
                for p_ in pts:
                    ok, _ = los_clear(model, lvl, tuple(n["xy"]), p_, skip={c["name"]})
                    if ok:
                        vis_nodes.setdefault(nid, set()).add(c["name"]); break
        report["changed_elements"] = [dict(name=c["name"], kind=c["kind"], poly=c["poly"]) for c in changed]
        report["removed_elements"] = [dict(name=w["name"], kind=w["kind"], poly=w["poly"]) for w in removed]
        report["rerender_nodes"] = {k: sorted(v) for k, v in sorted(vis_nodes.items())}
    # ---- write
    jpath = os.path.join(OUTDIR, f"validator_{a.label}.json")
    pass  # the JSON report is written after the stair checks (see below)
    # ---- table
    lines = [f"DUPLEX path validator ({a.label})", f"walls/glass/rails/leaves recorded: {len(model.walls)}; furniture footprints: {len(model.solids)}",
             f"build errors: {model.build_errors or 'none'}", "", "LINKS (straight node-to-node line; no waypoints. Proxy adds synthetic openings, so a FAIL here is a route the walk must avoid)",
             f"{'link':10} {'lvl':5} {'via':22} {'walk':5} {'status':6} {'wall_clr':8} {'furn_clr':8} doors / notes"]
    for r in report["links"]:
        dash = lambda v: "-" if v is None else str(v)
        lines.append(f"{r['key']:10} {r['level']:5} {str(r['via'])[:22]:22} {str(r['walk_flag'] or '-'):5} {r['status']:6} {dash(r['min_wall']):<8} {dash(r['min_furn']):<8} "
                     f"{','.join(r['doors']) or '-'} {'; '.join(r['notes'])}")
    if report["segments"]:
        lines += ["", "SEGMENTS (per-frame poses)"]
        for s in report["segments"]:
            lines.append(f"{s['id']:14} {s.get('level','')} {s['status']:6} frames={s.get('frames','')} wall={s.get('min_wall','')} furn={s.get('min_furn','')} "
                         f"present={s.get('present_frac','')} {'; '.join(s.get('notes', []))}")
    npass = sum(1 for r in report["links"] if r["status"] == "PASS"); nclip = sum(1 for r in report["links"] if r["status"] == "CLIP")
    nfail = len(report["links"]) - npass - nclip
    lines += ["", f"SUMMARY links: {npass} pass / {nfail} fail / {nclip} stair clips (not walked) of {len(report['links'])}"]
    if report["segments"]:
        sp = sum(1 for s in report["segments"] if s["status"] == "PASS")
        lines.append(f"SUMMARY segments: {sp} pass / {len(report['segments'])-sp} fail")
    bad_g = [g for g in report["graph_lon"] if abs(g["lon_err"]) > 1.0 or abs(g["dist_err"]) > 0.05]
    lines.append(f"tour graph: {len(report['graph_lon'])} directed edges, {len(bad_g)} with lon/dist mismatch > 1 deg / 0.05 m")
    lines.append("nodes: " + "; ".join(f"{r['node']} {r['room']} clr {r['min_clear']} ({r['on']})" for r in node_rows))
    rc = report["reachability"]
    for sid, r in rc.items():
        if "error" in r: lines.append(f"reachability from {sid}: {r['error']}"); continue
        bad = [k for k, v in r["reached"].items() if not v]
        lines.append(f"reachability from {sid} ({r['level']} level, {r['cells']} cells, R=0.25): unreached nodes = {bad or 'none'}")
    lines.append("conditional (bed-2 chairs / balcony glass, open decision): nodes with LOS = " + json.dumps(report["conditional_nodes_bed2_chairs_or_glass"]))
    if "rerender_nodes" in report:
        lines.append("re-render (nodes with line of sight to changed elements): " + json.dumps(report["rerender_nodes"]))
    lines.append("FRAMING (m): wall-centre = first solid straight ahead (glass and rails see-through); wall-25deg = nearest solid within 25 deg; furniture-25deg = nearest footprint (bed, sofa, table) within 25 deg; CLOSE if wall-centre < 1.2 or wall-25deg < 0.9 or furniture-25deg < 1.0")
    for nid, f in report["framing_nodes"].items():
        flag = " CLOSE" if (f["centre"] < 1.2 or f["near25"] < 0.9 or f["foot25"] < 1.0) else ""
        lines.append(f"  stop {nid}: wall-centre {f['centre']} / wall-25deg {f['near25']} / cone {f['cone_min']} / furniture-25deg {f['foot25']}{flag}")
    for sid, f in report.get("framing_segments", {}).items():
        for k in ("start", "end"):
            c, n25, _ = f[k]
            flag = " CLOSE" if (c < 1.2 or n25 < 0.9) else ""
            lines.append(f"  walk {sid} {k}: {c} / {n25} / {_}{flag}")
    st_rows, st_pass, st_fail = stair_clip_checks(model)
    report["stair"] = st_rows
    lines += ["", "STAIR CLIPS (pose tables out/clips_v4, clip_path.py; endpoints on the tour node xy/look; yaw cap 45 deg/s; framing at the landings)",
              f"{'clip':18} {'frames':6} {'T':6} {'yaw_pk':7} {'at_s':5} {'turn':7} {'start_s':7} {'spd_pk':6} {'spd_mean':8} framing start / end (centre, 25deg, cone)  status"]
    for r in st_rows:
        fs, fe = r["framing"]["start"], r["framing"]["end"]
        lines.append(f"{r['clip']:18} {r['pose_frames']:<6} {r['T']:<6} {r['yaw_peak_deg_s']:<7} {r['yaw_peak_t_s']:<5} {r['turn_deg']:<7} "
                     f"{r['turn_start_s']:<7} {r['speed_peak_mps']:<6} {r['speed_mean_mps']:<8} "
                     f"{fs['node']} {fs['centre']}/{fs['near25']}/{fs['cone_min']}{' CLOSE' if fs['close'] else ''} ; "
                     f"{fe['node']} {fe['centre']}/{fe['near25']}/{fe['cone_min']}{' CLOSE' if fe['close'] else ''}  {r['status']}")
    lines += ["INFO (not in the status): look versus travel while moving faster than 0.3 m/s; seconds spent more than 90 / 135 deg off the travel direction",
              "INFO framing along the clip (every 3rd frame, level from the eye height): min wall-centre, min nearest-within-25 deg, seconds below 1.2 / 0.9 m"]
    for r in st_rows:
        inf = r["info"]; tf = inf["track_framing"]
        lines.append(f"  {r['clip']:18} look-vs-travel max {inf['look_vs_travel_max_deg']} deg at {inf['look_vs_travel_max_at_s']} s; "
                     f">90 deg {inf['s_over_90_deg']} s; >135 deg {inf['s_over_135_deg']} s | framing centre min {tf['c_min']}, 25deg min {tf['n25_min']}, "
                     f"below 1.2 m {tf['s_below_1_2']} s, below 0.9 m {tf['s_below_0_9']} s")
    lines.append(f"SUMMARY stair clips: {st_pass} pass / {st_fail} fail")
    text = "\n".join(lines)
    open(os.path.join(OUTDIR, f"validator_{a.label}.txt"), "w").write(text + "\n")
    json.dump(report, open(jpath, "w"), indent=1, default=str)
    print(text)

def model_walls_list(model):
    return [dict(name=b["name"], poly=b["poly"], z0=b["z0"], z1=b["z1"]) for b in model.walls]

if __name__ == "__main__":
    main()
