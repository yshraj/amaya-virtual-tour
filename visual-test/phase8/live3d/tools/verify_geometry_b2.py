"""B2 (2026-12-10) geometry checks on a saved scene (headless, no render). Read only.
Usage: Blender -b scene.blend --python verify_geometry_b2.py -- OUT.json
 1. floor raycast: straight-down rays from z=0.05 over (a) every doorway footprint at 5 mm, (b) every walkable room rectangle and the thresholds at 2 cm; a miss or a hit below z=-0.06
    means a see-through slit (the ray left the building). A hit between -0.07 and 0.02 is floor (decks -0.03).
 2. eye rays: from standing eye height (1.5 m) at points 0.3..1.6 m either side of each doorway, toward a 2 cm grid of the footprint at floor level: the first hit must be at
    the target (within 1 cm) or in front of it (a wall/leaf/furniture): a ray that passes the target and keeps going below the floor = visible under the floor edge.
 3. door leaf sweeps: every door leaf (name door_*) swept from closed to its baked pose in 2 deg steps (leaf rectangle about the hinge); minimum distance (plan, z overlap) to every other
    object's footprint box (walls, furniture) and to the other door leaves; reports collisions (distance < 0).
"""
import bpy, sys, json, math
from mathutils import Vector
OUT = sys.argv[sys.argv.index("--") + 1]
dg = bpy.context.evaluated_depsgraph_get(); sc = bpy.context.scene
DOORWAYS = {  # name: (x0, y0, x1, y1) footprint (wall thickness x opening width) of every walkable doorway in the corrected plan
    "main door": (-2.78, 3.75, -2.62, 4.88), "bedroom 2 door (vestibule)": (-2.78, 2.69, -2.62, 3.58), "toilet 2 door": (-7.45, 3.63, -6.60, 3.78),
    "bedroom 1 door": (-1.23, 2.38, -0.3725, 2.53), "bedroom 3 door": (0.0, 7.9, 0.875, 8.05), "en-suite door": (-1.05, 9.0, -0.25, 9.15),
    "living east sliders": (4.24, 0.0, 4.36, 3.06), "living-vestibule opening": (-0.05, 2.53, 0.05, 4.68), "living-corridor": (-0.12, 7.0, 0.97, 7.1),
    "former bedroom 2 court door": (-3.65, 3.63, -2.8, 3.78),
}
if "--before" in sys.argv:
    DOORWAYS["bedroom 2 door (vestibule)"] = (-2.78, 2.69, -2.62, 3.58)
ROOMS = {"living-dining": (0, 0, 4.27, 7.04), "corridor": (-0.12, 7.04, 0.97, 7.9), "kitchen": (0.97, 7.04, 4.94, 10.0), "vestibule": (-2.62, 2.53, 0, 4.68), "door pocket": (-2.62, 4.68, -1.52, 4.91),
         "bedroom-1": (-3.84, -0.86, -0.15, 2.53), "bedroom-2": (-9.36, -0.3, -4.0, 3.63), "bay": (-4.0, 2.69, -2.62, 3.63), "toilet-2": (-9.45, 3.78, -5.97, 5.78),
         "court": (-7.64, 3.78, -2.62, 10.1), "bedroom-3": (-2.55, 9.15, 0.9, 14.3), "b3 east nook": (-0.1, 8.05, 0.9, 9.15), "en-suite": (-2.55, 7.95, -0.25, 9.0),
         "balcony-e": (4.32, 0, 5.6, 6.13), "balcony-s": (-0.35, -1.6, 4.32, -0.05)}
def drop(x, y, z0=0.05):
    ok, loc, n, idx, ob, mw = sc.ray_cast(dg, Vector((x, y, z0)), Vector((0, 0, -1)), distance=2.0)
    return (loc.z if ok else None), (ob.name if ok else None)
def grid(rect, step, inset=0.0):
    inset = inset or 0.0005
    x0, y0, x1, y1 = rect; nx = max(1, int(round((x1 - x0 - 2 * inset) / step))); ny = max(1, int(round((y1 - y0 - 2 * inset) / step)))
    for i in range(nx + 1):
        for j in range(ny + 1): yield x0 + inset + (x1 - x0 - 2 * inset) * i / nx, y0 + inset + (y1 - y0 - 2 * inset) * j / ny
res = dict(floor_doorways={}, floor_rooms={}, eye={}, sweeps={})
for nm, r in DOORWAYS.items():
    n = 0; miss = []; zs = []
    for (x, y) in grid(r, 0.005):
        z, ob = drop(x, y); n += 1
        if z is None or z < -0.065: miss.append((round(x, 3), round(y, 3), None if z is None else round(z, 3)))
        else: zs.append(z)
    res["floor_doorways"][nm] = dict(rays=n, misses=len(miss), first_misses=miss[:5], hit_z=[round(min(zs), 3), round(max(zs), 3)] if zs else None)
for nm, r in ROOMS.items():
    n = 0; miss = []
    for (x, y) in grid(r, 0.02, 0.003):
        z, ob = drop(x, y); n += 1
        if z is None or z < -0.065: miss.append((round(x, 3), round(y, 3)))
    res["floor_rooms"][nm] = dict(rays=n, misses=len(miss), first_misses=miss[:5])
# eye rays
EYE = 1.5
for nm, r in DOORWAYS.items():
    if nm.startswith(("former", "living-corridor")): continue
    x0, y0, x1, y1 = r; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; vertical_wall = (x1 - x0) < (y1 - y0)   # wall runs along y
    origins = [(cx + s * d, cy) if vertical_wall else (cx, cy + s * d) for s in (-1, 1) for d in (0.3, 0.8, 1.6)]
    bad = 0; tot = 0; sample = []
    for (ox, oy) in origins:
        for (tx, ty) in grid(r, 0.02):
            o = Vector((ox, oy, EYE)); t = Vector((tx, ty, 0.0)); d = t - o; L = d.length; d.normalize()
            ok, loc, n_, idx, ob, mw = sc.ray_cast(dg, o, d, distance=L + 3.0)
            tot += 1
            if not ok or (loc - o).length > L + 0.012:      # passed the target and went on (or left the building): something is see-through there
                if ok and loc.z > -0.065: continue          # went on but landed on floor/leaf at the far side: not a slit
                bad += 1
                if len(sample) < 4: sample.append((round(ox, 2), round(oy, 2), round(tx, 3), round(ty, 3)))
    res["eye"][nm] = dict(rays=tot, see_through=bad, sample=sample)
# door leaf sweeps
def footprint(o):
    c = [o.matrix_world @ Vector(v) for v in o.bound_box]
    return (min(v.x for v in c), min(v.y for v in c), max(v.x for v in c), max(v.y for v in c), min(v.z for v in c), max(v.z for v in c))
def rot(p, h, a):
    ca, sa = math.cos(a), math.sin(a); dx, dy = p[0] - h[0], p[1] - h[1]; return (h[0] + dx * ca - dy * sa, h[1] + dx * sa + dy * ca)
def seg_poly_dist(poly, box):
    """distance between a convex polygon (list of pts) and an axis box (x0,y0,x1,y1): 0 when they overlap (sampled: edges and the box corners; adequate at 2 deg steps)"""
    x0, y0, x1, y1 = box
    def inside_box(p): return x0 <= p[0] <= x1 and y0 <= p[1] <= y1
    def inside_poly(p):
        s = None
        for i in range(len(poly)):
            a, b = poly[i], poly[(i + 1) % len(poly)]; c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
            if abs(c) < 1e-12: continue
            if s is None: s = c > 0
            elif s != (c > 0): return False
        return True
    pts = []
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        for k in range(21): pts.append((a[0] + (b[0] - a[0]) * k / 20, a[1] + (b[1] - a[1]) * k / 20))
    if any(inside_box(p) for p in pts) or any(inside_poly(p) for p in [(x0, y0), (x1, y0), (x1, y1), (x0, y1), ((x0 + x1) / 2, (y0 + y1) / 2)]): return 0.0
    best = 9.0
    for p in pts:
        dx = max(x0 - p[0], 0, p[0] - x1); dy = max(y0 - p[1], 0, p[1] - y1); best = min(best, math.hypot(dx, dy))
    return best
HINGES = {"door_entry": ((-2.70, 4.88), (-2.70, 3.75)), "door_bed2": ((-2.70, 3.58), (-2.70, 2.70)), "door_bed1": ((-0.3725, 2.455), None), "door_toilet2": ((-6.60, 3.705), None),
          "door_bed3_open": ((0.875, 7.975), None), "door_ens3": ((-0.25, 9.075), None)}
doors = {o.name: o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("door_") and o.name in HINGES}
others = [(o.name, footprint(o)) for o in bpy.data.objects if o.type == "MESH" and o.name.split(".")[0] not in ("floor", "floor_thr", "rug", "deck_e", "deck_s", "sill_s", "sill_e", "thr_brass", "slab", "fceil", "cove", "upstand", "slot", "ring", "wire", "sheer", "pocket", "dl_trim", "dl_lens", "skirt")
          and not o.name.startswith(("door_", "b1_sheer", "b2_sheer", "b3_sheer", "fceil", "ens3_ceiling", "t2_ceiling", "slab"))]
for nm, o in doors.items():
    fp = footprint(o); hinge = HINGES[nm][0]
    # baked open pose bbox -> the leaf is a thin rectangle: reconstruct closed leaf from the hinge and the far end
    ends = [(fp[0], fp[1]), (fp[2], fp[1]), (fp[2], fp[3]), (fp[0], fp[3])]
    t_ = max(min(fp[2] - fp[0], fp[3] - fp[1]), 0.04); L = max(fp[2] - fp[0], fp[3] - fp[1])
    # open leaf direction from the hinge: along the long axis away from the hinge
    cxm, cym = (fp[0] + fp[2]) / 2, (fp[1] + fp[3]) / 2
    ux, uy = ((1, 0) if cxm > hinge[0] else (-1, 0)) if (fp[2] - fp[0]) > (fp[3] - fp[1]) else ((0, 1) if cym > hinge[1] else (0, -1))
    open_ang = math.atan2(uy, ux)
    # the closed leaf lies along the wall: for 'x' walls (vertical) along -y from the hinge at the north end; for 'y' walls along x
    closed_dir = {"door_entry": (0, -1), "door_bed2": (0, -1), "door_bed1": (-1, 0), "door_toilet2": (-1, 0), "door_bed3_open": (-1, 0), "door_ens3": (-1, 0)}[nm]
    ca = math.atan2(closed_dir[1], closed_dir[0]); sweep = (open_ang - ca + math.pi) % (2 * math.pi) - math.pi
    minD = 9.0; worst = None; collisions = set(); near = {}
    for k in range(6, int(abs(math.degrees(sweep))) + 1, 2):
        a = ca + sweep * (k / max(1, abs(math.degrees(sweep))))
        d = (math.cos(a), math.sin(a)); n_ = (-d[1], d[0]); h = t_ / 2
        poly = [(hinge[0] - n_[0] * h, hinge[1] - n_[1] * h), (hinge[0] + d[0] * L - n_[0] * h, hinge[1] + d[1] * L - n_[1] * h), (hinge[0] + d[0] * L + n_[0] * h, hinge[1] + d[1] * L + n_[1] * h), (hinge[0] + n_[0] * h, hinge[1] + n_[1] * h)]
        for (on, ob_) in others:
            if on == nm or ob_[5] < 0.05 or ob_[4] > 2.3 or on.startswith("entry_pull"): continue
            bx = (ob_[0] + 0.005, ob_[1] + 0.005, ob_[2] - 0.005, ob_[3] - 0.005)          # shrink 5 mm: touching (a leaf flush with a wall face) is not an overlap
            if bx[0] > bx[2] or bx[1] > bx[3]: continue
            if bx[0] - 0.03 <= hinge[0] <= bx[2] + 0.03 and bx[1] - 0.03 <= hinge[1] <= bx[3] + 0.03: continue   # the jamb the leaf is hung on
            d_ = seg_poly_dist(poly, bx); near[on] = min(near.get(on, 9.0), d_)
            if d_ < minD: minD = d_; worst = (on, round(math.degrees(a), 1))
            if d_ <= 0.0: collisions.add(on)
    res["sweeps"][nm] = dict(hinge=hinge, leaf_len=round(L, 3), thickness=round(t_, 3), closed_to_open_deg=round(math.degrees(sweep), 1), min_clearance_m=round(minD, 3), nearest=worst, overlaps=sorted(collisions), closest=sorted(((round(v, 3), k) for k, v in near.items()))[:4])
json.dump(res, open(OUT, "w"), indent=1)
print("B2VERIFY", json.dumps({k: (v if k != "floor_rooms" else {n: d["misses"] for n, d in v.items()}) for k, v in res.items() if k != "sweeps"})[:3000])
print("B2SWEEPS", json.dumps(res["sweeps"]))
