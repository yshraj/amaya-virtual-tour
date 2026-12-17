"""Simplex obstacle geometry, derived from the REAL scene code.

Source: tools/simplex_scene_dump.py runs home_simplex.py (+ rooms2.py) under stub bpy/kit2 and records every box()/cyl()
footprint. This module loads that dump for a state and classifies the records:
  solid  : walls, furniture, fixtures (z0 < 1.9 m, not floor/ceiling/wall-mounted decoration)
  glass  : panes, mullions, balustrades, open-bay sliders (see-through, block walking)
  leaf   : open door leaves (rotated door_* boxes, the rule of door_open() in rooms2.py)
  closed : closed door slabs (door_* with rot 0)
Asset placements (place()/gltf()) are not loaded: they are approximated in the dump (approx=True, listed in
`approx`). Those approximations are the only hand-made geometry left.
"""
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH = "/private/tmp/claude-501/-Users-yashdarji-finley-re/a1fabea8-d1ea-40ac-a219-8b5b60899a1a/scratchpad"
DUMP = {"before": os.path.join(SCRATCH, "dump_before.json"), "after": os.path.join(SCRATCH, "dump_after.json")}
SHELL = {"before": "/Users/yashdarji/finley-re/visual-test/phase7/interiors_v2/backups-2026-12-01/shell/simplex.json",
         "after": "/Users/yashdarji/finley-re/docs/amaya-interior-v2/shell/simplex.json"}
SKIP = ("floor", "deck", "rug", "skirt", "cove", "ceil", "slab", "slot", "dl_", "pocket", "sheer", "upstand", "lens", "trim",
        "ring", "wire", "soffit", "glaze_top", "track", "head", "handle", "cutter", "pull", "sill_", "bronze", "lift_frame",
        "entry_pull", "shade", "lamp", "bulb", "sconce", "mirror", "art", "tap", "spout", "hood", "k_upper", "k_shelf", "k_pot",
        "curtain", "wd_pull", "cbook", "sculpt", "fruit", "book", "jar", "vase", "bowl", "candle", "tlamp", "board", "sb_",
        "flute_", "k_splash", "kwin_f", "rail_e_top", "rail_s_top", "pachira_soil", "soil", "planter_soil", "cushion", "stool_ring")
GLASS = ("pane", "glass", "kwin", "rail_e", "rail_s", "mull", "shower_glass", "slider_leaf", "glz")


def _classify(b):
    n = b["name"]
    # floor-level obstacles only: a 1.5 m eye passes over anything whose underside is at or above 1.0 m (shelves, headers)
    if b.get("z1", 0) <= 0.25 or b.get("z0", 0) >= 1.0:
        return None
    if n.startswith("door_"):
        return "leaf" if abs(b.get("rot_deg", 0.0)) > 0.01 else "closed"
    if any(s in n for s in GLASS) and not n.startswith("asset"):
        return "glass"
    if any(s in n for s in SKIP) and not n.startswith("asset"):
        return None
    xs = [p[0] for p in b["poly"]]; ys = [p[1] for p in b["poly"]]
    if min(max(xs) - min(xs), max(ys) - min(ys)) < 0.05 and b["z0"] > 0.5:
        return None                       # wall-mounted thin items (mirrors, art, rails)
    return "solid"


def load(state):
    d = json.load(open(DUMP[state]))
    els = []
    for b in d["boxes"]:
        k = _classify(b)
        if k:
            els.append(dict(kind=k, name=b["name"], poly=[tuple(p) for p in b["poly"]], z0=b["z0"], z1=b["z1"],
                            rot=b.get("rot_deg", 0.0), approx=bool(b.get("approx", False))))
    return dict(state=state, els=els, approx=d.get("approx", []), shell=json.load(open(SHELL[state])),
                dump_status=d.get("status"))


def dist_point_poly(px, py, poly):
    """0 if inside a convex polygon (or on it), else distance to its nearest edge."""
    n = len(poly); inside = True; best = 1e9
    for i in range(n):
        ax, ay = poly[i]; bx, by = poly[(i + 1) % n]
        cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
        if cross < 0: inside = False
        ex, ey = bx - ax, by - ay; L2 = ex * ex + ey * ey or 1e-12
        t = max(0.0, min(1.0, ((px - ax) * ex + (py - ay) * ey) / L2))
        best = min(best, math.hypot(px - ax - t * ex, py - ay - t * ey))
    return 0.0 if inside else best


def inside_poly(px, py, poly):
    n = len(poly); sgn = None
    for i in range(n):
        ax, ay = poly[i]; bx, by = poly[(i + 1) % n]
        cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
        if abs(cross) < 1e-12: continue
        s = cross > 0
        if sgn is None: sgn = s
        elif s != sgn: return False
    return True


def depth_in_poly(px, py, poly):
    """Penetration depth of a point inside a convex polygon: distance to the nearest edge line (0 outside)."""
    if not inside_poly(px, py, poly): return 0.0
    n = len(poly); best = 1e9
    for i in range(n):
        ax, ay = poly[i]; bx, by = poly[(i + 1) % n]
        ex, ey = bx - ax, by - ay; L = math.hypot(ex, ey) or 1e-12
        best = min(best, abs((px - ax) * ey - (py - ay) * ex) / L)
    return best


def seg_hits_poly(p0, p1, poly):
    """True if the segment p0-p1 crosses a convex polygon (sampled at 1 cm: adequate for >= 3 cm objects)."""
    L = math.hypot(p1[0] - p0[0], p1[1] - p0[1]); n = max(2, int(L / 0.01))
    for k in range(n + 1):
        t = k / n
        if inside_poly(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, poly): return True
    return False
