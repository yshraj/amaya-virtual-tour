"""G1: for door_bed1 and door_toilet2, which objects does the leaf cross at each opening angle (leaf sampled on a 2 cm grid, plan footprints with z overlap), and what are those objects' bboxes."""
import bpy, math, json, sys
from mathutils import Vector
OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else None
def bb(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return [min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts), max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)]
objs = [(o.name, bb(o)) for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("door_")]
D = {"door_bed1": dict(hinge=(-0.3725, 2.455), L=0.857, dir0=(-1, 0), sgn=+1, open=90), "door_toilet2": dict(hinge=(-6.6, 3.705), L=0.85, dir0=(-1, 0), sgn=-1, open=90)}
res = {}
for nm, d in D.items():
    hx, hy = d["hinge"]; res[nm] = {}
    for ang in range(0, 91, 5):
        a = math.radians(ang * d["sgn"])   # closed leaf points -x; rotate so that it swings toward the room side (checked below by the baked pose)
        hits = {}
        n = int(d["L"] / 0.02)
        for i in range(1, n + 1):
            s = i * 0.02; dx, dy = d["dir0"]
            # rotate (dx,dy) by a
            rx, ry = dx * math.cos(a) - dy * math.sin(a), dx * math.sin(a) + dy * math.cos(a)
            px, py = hx + rx * s, hy + ry * s
            for (on, b) in objs:
                if b[0] + 0.005 < px < b[3] - 0.005 and b[1] + 0.005 < py < b[4] - 0.005 and b[2] < 2.3 and b[5] > 0.05 and (b[5] - b[2]) < 3.0:
                    hits[on] = hits.get(on, 0) + 1
        res[nm][ang] = hits
    # baked leaf bbox
    for o in bpy.data.objects:
        if o.name.split(".")[0] == nm: res[nm]["baked_bbox"] = [round(v, 3) for v in bb(o)]
for on in ("wd_carcass", "wd_door.004", "wd_pull.004", "t2_wc_shelf", "wc_panel"):
    for (n, b) in objs:
        if n == on: res[on] = [round(v, 3) for v in b]
print("G1SWEEP", json.dumps(res))
