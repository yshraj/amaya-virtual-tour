"""P7 INT: furnished arrival probe (Blender ray_cast on the FURNISHED simplex scene, the walk's own builder, --dry).
Read-only: builds the scene, casts rays from the eye, writes JSON. No render, no .blend saved.

  Blender -b --factory-startup --python probe_furnished.py -- --poses out/poses_S3-S9_p7.json --out ../../../../docs/amaya-exec-p7/INT/probe_furnished_S9.json

For the S9 position: yaw sweep 1 deg steps (pitch -8, eye 1.5 m). For each yaw: centre ray (distance and hit object, glazing flag)
and the minimum distance over the landscape view frustum (16:9, vfov 70, 16x9 grid of rays). For every frame of the pose file:
the same numbers at that frame's position and lon/lat. Hits on objects that are not rendered (hide_render) are skipped.
Glazing flag: material name contains glass / sheer, or object name starts with pane / kwin / sheer / glass / curtain.
"""
import bpy, sys, os, math, json
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
SCENE_DIR = os.path.abspath(os.path.join(HERE, "..", "interiors_v2")); sys.path.insert(0, SCENE_DIR)
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def opt(k, d=None): return argv[argv.index(k) + 1] if k in argv else d
POSES = os.path.abspath(opt("--poses", os.path.join(HERE, "out", "poses_S3-S9_p7.json")))
OUT = os.path.abspath(opt("--out", os.path.join(HERE, "probe_furnished.json")))
S9 = (-1.15, 0.95); EYE = 1.5; PITCH = -8.0; VFOV = 70.0
GLAZE_PREFIX = ("pane", "kwin", "sheer", "glass", "rail_glass", "shower_glass", "curtain")

home = os.path.join(SCENE_DIR, "home_simplex.py"); saved = sys.argv
sys.argv = [saved[0], "--", "--dry", "--size", "1920", "--spp", "20", "--thr", "0.02", "--exposure", "0.3"]
g = {"__file__": home, "__name__": "home_simplex_exec"}; code = 0
try:
    exec(compile(open(home).read(), home, "exec"), g)
except SystemExit as e:
    code = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
finally:
    sys.argv = saved
if code != 0:
    raise SystemExit(f"dry build failed {code}")
print("PROBE_SCENE_OK", flush=True)

def look_dir(lon, lat):
    cl = math.cos(math.radians(lat))
    return Vector((cl * math.cos(math.radians(lon)), -cl * math.sin(math.radians(lon)), math.sin(math.radians(lat))))

dg = bpy.context.evaluated_depsgraph_get()
def cast(o, d, maxd=30.0):
    """first rendered hit: skips objects with hide_render (their surfaces are not in the picture)."""
    src = Vector(o); travelled = 0.0
    for _ in range(12):
        hit, loc, nrm, idx, obj, mat = bpy.context.scene.ray_cast(dg, src, d, distance=maxd - travelled)
        if not hit:
            return dict(dist=maxd, name=None, glaze=False)
        travelled += (loc - src).length
        if obj is not None and not obj.hide_render and not obj.hide_get():
            name = obj.name
            mname = obj.active_material.name if obj.active_material else ""
            glaze = any(k in mname.lower() for k in ("glass", "sheer")) or name.startswith(GLAZE_PREFIX)
            return dict(dist=round(travelled, 3), name=name, glaze=bool(glaze))
        src = loc + d * 0.005
    return dict(dist=round(travelled, 3), name="(unresolved)", glaze=False)

def frustum_rays(lon, lat, nx=16, ny=9):
    W, H = 16.0, 9.0
    f = (H / 2) / math.tan(math.radians(VFOV / 2))
    fwd = look_dir(lon, lat)
    right = Vector((fwd.y, -fwd.x, 0.0)).normalized(); up = right.cross(fwd)
    out = []
    for j in range(ny):
        for i in range(nx):
            X = ((i + 0.5) / nx - 0.5) * W          # pixel units, same convention as encode/seam_check_hr.py
            Y = ((j + 0.5) / ny - 0.5) * H
            d = Vector((f, X, Y)).normalized()
            out.append((d.x * fwd + d.y * right + d.z * up).normalized())
    return out

def assess(lon, lat, ox=S9[0], oy=S9[1]):
    o = (ox, oy, EYE)
    c = cast(o, look_dir(lon, lat))
    rays = frustum_rays(lon, lat)
    hits = [cast(o, r) for r in rays]
    fmin = min(hits, key=lambda h: h["dist"])
    solid = [h["dist"] for h in hits if not h["glaze"]]
    return dict(lon=round(lon, 2), lat=round(lat, 2), centre=c, frustum_min=fmin["dist"], frustum_min_obj=fmin["name"],
                frustum_min_glaze=fmin["glaze"], frustum_solid_min=round(min(solid), 3) if solid else None)

sweep = [assess(float(l), PITCH) for l in range(-180, 180)]
poses = json.load(open(POSES))
frames = [dict(i=p["i"], x=p["x"], y=p["y"], speed=p["speed"], lon=p["lon"], **{k: v for k, v in assess(p["lon"], p["lat"], p["x"], p["y"]).items() if k in ("centre", "frustum_min", "frustum_min_obj", "frustum_min_glaze", "frustum_solid_min")}) for p in poses]
PASS = dict(centre_solid_min_m=2.0, frustum_solid_min_m=1.0,
            note="centre ray = first rendered hit at the look direction; a glazing or sheer hit counts toward distance but is flagged; "
                 "frustum_solid_min = nearest NON-glazing hit in the landscape frustum (must be >= 1.0 m); the final 1 s of frames must pass centre >= 2.0 m")
summary = dict(scene="simplex dry build (walk builder)", s9_xy=S9, eye_m=EYE, pitch=PITCH, pass_criteria=PASS, poses=os.path.basename(POSES),
               sweep=sweep, frames=frames)
json.dump(summary, open(OUT, "w"), indent=1, default=str)
print("PROBE_DONE", OUT, flush=True)
