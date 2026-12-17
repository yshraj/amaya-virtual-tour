"""P7 INT fix (black run 172-188): whole-path geometry probe on the FURNISHED simplex scene (Blender ray_cast, read-only).
For every frame of a pose file (default poses_S3-S9_p7.json):
  - inside: the rendered mesh object that contains the camera point (bbox test, then closest_point_on_mesh sign test), if any
  - fwd: forward ray at the frame lon/lat (the render view centre); sides: left, right (lon +/-30 deg), up, down (lat +/-15 deg)
  - each ray's nearest RENDERED hit distance (hits on hide_render objects are skipped) and its object name
  - near: frames with inside != None or min ray distance < 0.25 m
Output JSON (docs/amaya-exec-p7/INT/probe_path_S3-S9_p7.json). Read-only; no render.
  Blender -b --factory-startup --python probe_path.py -- --poses out/poses_S3-S9_p7.json --out <json>
"""
import bpy, sys, os, math, json
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
SCENE_DIR = os.path.abspath(os.path.join(HERE, "..", "interiors_v2")); sys.path.insert(0, SCENE_DIR)
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
POSES = os.path.abspath(opt("--poses", os.path.join(HERE, "out", "poses_S3-S9_p7.json")))
OUT = os.path.abspath(opt("--out", os.path.join(HERE, "probe_path.json")))
EYE_Z = 1.5
home = os.path.join(SCENE_DIR, "home_simplex.py"); saved = sys.argv
sys.argv = [saved[0], "--", "--dry", "--size", "1920", "--spp", "20", "--thr", "0.02", "--exposure", "0.3"]
g = {"__file__": home, "__name__": "home_simplex_exec"}; code = 0
try:
    exec(compile(open(home).read(), home, "exec"), g)
except SystemExit as e:
    code = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
finally:
    sys.argv = saved
if code != 0: raise SystemExit(f"dry build failed {code}")
print("PATH_PROBE_SCENE_OK", flush=True)
dg = bpy.context.evaluated_depsgraph_get()
rendered = [o for o in bpy.data.objects if o.type == "MESH" and not o.hide_render]
bbs = {}
for o in rendered:
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    bbs[o.name] = (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
                   Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))
def look_dir(lon, lat):
    cl = math.cos(math.radians(lat))
    return Vector((cl * math.cos(math.radians(lon)), -cl * math.sin(math.radians(lon)), math.sin(math.radians(lat))))
def cast(o, d, maxd=30.0):
    src = Vector(o); tr = 0.0
    for _ in range(12):
        hit, loc, nrm, idx, obj, mat = bpy.context.scene.ray_cast(dg, src, d, distance=maxd - tr)
        if not hit: return dict(dist=maxd, name=None)
        tr += (loc - src).length
        if obj is not None and not obj.hide_render and not obj.hide_get():
            return dict(dist=round(tr, 3), name=obj.name)
        src = loc + d * 0.005
    return dict(dist=round(tr, 3), name="(unresolved)")
def inside(p):
    hits = []
    for name, (lo, hi) in bbs.items():
        if not (lo.x - 0.01 <= p.x <= hi.x + 0.01 and lo.y - 0.01 <= p.y <= hi.y + 0.01 and lo.z - 0.01 <= p.z <= hi.z + 0.01): continue
        ok, loc, nrm, idx = bpy.data.objects[name].closest_point_on_mesh(bpy.data.objects[name].matrix_world.inverted() @ p)
        if not ok: continue
        loc_w = bpy.data.objects[name].matrix_world @ loc
        nrm_w = (bpy.data.objects[name].matrix_world.to_3x3() @ nrm).normalized()
        if (p - loc_w).dot(nrm_w) < 0 and (p - loc_w).length < 0.5: hits.append(name)
    return hits
poses = json.load(open(POSES))
rows = []
for p in poses:
    o = (p["x"], p["y"], EYE_Z)
    lon, lat = p["lon"], p["lat"]
    rays = dict(fwd=cast(o, look_dir(lon, lat)), left=cast(o, look_dir(lon + 30, lat)), right=cast(o, look_dir(lon - 30, lat)),
                up=cast(o, look_dir(lon, lat + 15)), down=cast(o, look_dir(lon, lat - 15)))
    ins = inside(Vector(o))
    mind = min(r["dist"] for r in rays.values())
    rows.append(dict(i=p["i"], x=p["x"], y=p["y"], lon=lon, speed=p["speed"], inside=ins, min_ray=round(mind, 3),
                     rays={k: v for k, v in rays.items()}, near=bool(ins) or mind < 0.25))
near = [r["i"] for r in rows if r["near"]]
summary = dict(poses=os.path.basename(POSES), frames=len(rows), near_frames=near, n_near=len(near),
               pass_criteria="no frame with inside != [] and no frame with min_ray < 0.25 m (forward or side rays; rendered hits only)")
json.dump(dict(summary=summary, frames=rows), open(OUT, "w"), indent=1, default=str)
print("PATH_PROBE_DONE", len(near), near[:40], flush=True)
